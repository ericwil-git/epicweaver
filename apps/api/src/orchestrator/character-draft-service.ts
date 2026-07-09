/**
 * Character-creation draft service — drives the guided/manual step-by-step
 * build (§22) and finalizes it into a persisted {@link Character}.
 *
 * "Build deep, reveal shallow": the deep building blocks (roll/assign/ancestry/
 * ability picks) come from the rules-engine; this service holds the content
 * catalogs (archetypes, ancestries, roll methods), persists the in-progress
 * draft, honors the RulesProfile characterBuild dial (guided auto-resolves the
 * fiddly steps; manual asks for everything), and on finalize assembles the
 * character — replacing the instant `selectCharacter` clone.
 */

import {
  ATTRIBUTE_NAMES,
  CryptoRng,
  DEFAULT_ROLL_METHOD,
  ROLL_METHODS,
  SeededRng,
  applyAncestry,
  assignAttributes,
  assignByPriority,
  draftRemainingSteps,
  grantedAbilities,
  isDraftComplete,
  nextDraftStep,
  resolveAbilityChoices,
  rollAttributePool,
} from "@epicweaver/rules-engine";
import type {
  AttributeName,
  Character,
  CharacterDraft,
  CharacterDraftData,
  CharacterDraftStatus,
  CharacterOptionsResponse,
  DraftStep,
} from "@epicweaver/shared-types";
import { ashesAncestries, ashesArchetypes } from "@epicweaver/seed-content";
import { withTransaction } from "../persistence/db.js";
import { appendEvent } from "../persistence/event-log.js";
import { getSession, insertCharacter, listParticipants } from "../persistence/sessions.js";
import { ensureCharacterInstance } from "../persistence/combat.js";
import {
  deleteDraft,
  getDraft,
  upsertDraft,
} from "../persistence/character-draft.js";
import { resolveRulesProfile } from "./rules-profile.js";
import { resolveCampaignId, SessionError } from "./session-service.js";

/** The catalogs a creation flow picks from (archetypes, ancestries, methods). */
export function listCharacterOptions(): CharacterOptionsResponse {
  return {
    archetypes: ashesArchetypes,
    ancestries: ashesAncestries,
    rollMethods: Object.values(ROLL_METHODS),
  };
}

function findArchetype(key: string | undefined) {
  return key ? ashesArchetypes.find((a) => a.key === key) : undefined;
}

function findAncestry(key: string | undefined) {
  return key ? ashesAncestries.find((a) => a.key === key) : undefined;
}

/**
 * The attribute priority for guided auto-assignment: place the highest rolls
 * where the archetype is already strongest (its own scores, descending).
 */
function archetypePriority(
  attributes: Record<AttributeName, number>,
): AttributeName[] {
  return [...ATTRIBUTE_NAMES].sort((a, b) => attributes[b] - attributes[a]);
}

/** Which steps a draft has satisfied, then the resulting status. */
function draftStatus(draft: CharacterDraft): CharacterDraftStatus {
  const { data, mode } = draft;
  const archetype = findArchetype(data.archetypeKey);
  const groups = archetype?.abilityChoices ?? [];
  const abilitiesSatisfied =
    mode === "guided" ||
    groups.length === 0 ||
    groups.every(
      (g) =>
        Array.isArray(data.abilitySelections?.[g.id]) &&
        data.abilitySelections![g.id]!.length === g.pick,
    );
  const satisfied: Partial<Record<DraftStep, boolean>> = {
    archetype: !!archetype,
    attributes: !!data.attributes,
    abilities: !!archetype && abilitiesSatisfied,
    ancestry: !!findAncestry(data.ancestryKey),
    name: !!data.name?.trim(),
  };
  return {
    step: nextDraftStep(satisfied),
    complete: isDraftComplete(satisfied),
    remaining: draftRemainingSteps(satisfied),
  };
}

async function requireParticipant(sessionId: string, participantId: string) {
  const participants = await listParticipants(sessionId);
  const participant = participants.find((p) => p.id === participantId);
  if (!participant) throw new SessionError("Participant not found", 404);
  return participant;
}

/** Start (or fetch) this participant's draft. Mode comes from the RulesProfile. */
export async function startDraft(
  sessionId: string,
  participantId: string,
): Promise<{ draft: CharacterDraft; status: CharacterDraftStatus }> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);
  await requireParticipant(sessionId, participantId);

  const existing = await getDraft(sessionId, participantId);
  if (existing) return { draft: existing, status: draftStatus(existing) };

  const mode = resolveRulesProfile(sessionId).characterBuild;
  const draft = await upsertDraft(sessionId, participantId, mode, {});
  return { draft, status: draftStatus(draft) };
}

/** Fetch the current draft (404 if none). */
export async function getDraftStatus(
  sessionId: string,
  participantId: string,
): Promise<{ draft: CharacterDraft; status: CharacterDraftStatus }> {
  const draft = await getDraft(sessionId, participantId);
  if (!draft) throw new SessionError("No draft in progress", 404);
  return { draft, status: draftStatus(draft) };
}

export interface DraftUpdate {
  archetypeKey?: string;
  rollMethodId?: string;
  roll?: boolean;
  rollSeed?: number;
  assignmentOrder?: AttributeName[];
  ancestryKey?: string;
  abilitySelections?: Record<string, string[]>;
  name?: string;
}

/**
 * Apply a partial update to the draft. Each field is validated against the
 * catalogs; rolling and (in guided mode) assignment happen server-side.
 */
export async function updateDraft(
  sessionId: string,
  participantId: string,
  update: DraftUpdate,
): Promise<{ draft: CharacterDraft; status: CharacterDraftStatus }> {
  const current =
    (await getDraft(sessionId, participantId)) ??
    (await startDraft(sessionId, participantId)).draft;
  const data: CharacterDraftData = { ...current.data };

  if (update.archetypeKey !== undefined) {
    if (!findArchetype(update.archetypeKey)) {
      throw new SessionError("Unknown archetype", 400);
    }
    if (update.archetypeKey !== data.archetypeKey) {
      // Archetype drives assignment priority and ability groups — reset the
      // dependent selections when it changes.
      data.attributes = undefined;
      data.pool = undefined;
      data.abilitySelections = undefined;
    }
    data.archetypeKey = update.archetypeKey;
  }

  if (update.rollMethodId !== undefined) {
    if (!ROLL_METHODS[update.rollMethodId]) {
      throw new SessionError("Unknown roll method", 400);
    }
    data.rollMethodId = update.rollMethodId;
  }

  if (update.roll) {
    const method = ROLL_METHODS[data.rollMethodId ?? ""] ?? DEFAULT_ROLL_METHOD;
    const rng =
      update.rollSeed !== undefined ? new SeededRng(update.rollSeed) : new CryptoRng();
    data.pool = rollAttributePool(rng, method);
    // Guided (or a non-assignable method): auto-place the pool by priority.
    const archetype = findArchetype(data.archetypeKey);
    if ((current.mode === "guided" || !method.assignable) && archetype) {
      data.attributes = assignByPriority(
        data.pool,
        archetypePriority(archetype.attributes),
      );
    } else {
      // Manual assignment pending — clear any prior assignment.
      data.attributes = undefined;
    }
  }

  if (update.assignmentOrder !== undefined) {
    if (!data.pool) throw new SessionError("Roll attributes before assigning", 400);
    data.attributes = assignAttributes(data.pool, update.assignmentOrder);
  }

  if (update.ancestryKey !== undefined) {
    if (!findAncestry(update.ancestryKey)) {
      throw new SessionError("Unknown ancestry", 400);
    }
    data.ancestryKey = update.ancestryKey;
  }

  if (update.abilitySelections !== undefined) {
    const archetype = findArchetype(data.archetypeKey);
    if (!archetype) throw new SessionError("Choose an archetype first", 400);
    // Validate the picks against the archetype's choice groups (throws on a bad
    // count / unknown option / duplicate).
    resolveAbilityChoices(archetype.abilityChoices ?? [], update.abilitySelections);
    data.abilitySelections = update.abilitySelections;
  }

  if (update.name !== undefined) {
    data.name = update.name.trim();
  }

  const draft = await upsertDraft(sessionId, participantId, current.mode, data);
  return { draft, status: draftStatus(draft) };
}

/**
 * Finalize the draft into a persisted character: apply ancestry to the assigned
 * scores, grant the chosen abilities, insert the sheet, spawn a full-HP session
 * instance, and delete the draft.
 */
export async function finalizeDraft(
  sessionId: string,
  participantId: string,
  name?: string,
): Promise<Character> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);
  const participant = await requireParticipant(sessionId, participantId);

  const loaded = await getDraft(sessionId, participantId);
  if (!loaded) throw new SessionError("No draft in progress", 404);

  const data: CharacterDraftData = { ...loaded.data };
  if (name !== undefined) data.name = name.trim();
  const draft: CharacterDraft = { ...loaded, data };

  const status = draftStatus(draft);
  if (!status.complete) {
    throw new SessionError(`Draft incomplete — next step: ${status.step}`, 400);
  }

  const archetype = findArchetype(data.archetypeKey)!;
  const ancestry = findAncestry(data.ancestryKey)!;
  const finalAttributes = applyAncestry(data.attributes!, ancestry.attributeModifiers);
  const abilities = grantedAbilities(archetype, data.abilitySelections ?? {});
  const movement = ancestry.movement ?? archetype.movement;
  const campaignId = await resolveCampaignId(session.adventureId);

  return withTransaction(async (client) => {
    const character = await insertCharacter(client, {
      playerId: participant.playerId,
      campaignId,
      name: data.name!,
      archetype: archetype.name,
      attributes: finalAttributes,
      skills: {},
      maxHp: archetype.maxHp,
      currentHp: archetype.maxHp,
      defense: archetype.defense,
      movement,
      abilities,
      inventory: archetype.inventory ?? [],
      level: 1,
    });
    await appendEvent(client, sessionId, "character.selected", {
      participantId: participant.id,
      characterId: character.id,
      archetype: archetype.key,
      ancestry: ancestry.key,
      built: true,
    });
    await ensureCharacterInstance(client, {
      sessionId,
      characterId: character.id,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
    });
    await deleteDraft(client, sessionId, participantId);
    return character;
  });
}
