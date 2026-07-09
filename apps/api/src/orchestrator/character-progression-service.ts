/**
 * Character progression: award XP or a milestone level and apply the results
 * to the persistent character sheet (§ leveling).
 *
 * The RulesProfile's `progression` dial decides how XP behaves:
 *   - "xp"        → XP totals drive level-ups (the standard dial).
 *   - "milestone" → XP still accrues but never changes level on its own; the
 *                   GM bumps a level explicitly via {@link levelUp} (family dial).
 *
 * Leveling touches the sheet only (character.level / experience / max_hp /
 * current_hp). Per-session combat HP lives on character_instance and is not
 * retroactively bumped here — new sessions spawn fresh from the sheet.
 */

import type { CharacterProgressionResponse } from "@epicweaver/shared-types";
import {
  awardMilestone,
  awardXp,
  hpGainForLevels,
  levelProgress,
} from "@epicweaver/rules-engine";

import { withTransaction } from "../persistence/db.js";
import { appendEvent } from "../persistence/event-log.js";
import {
  getCharacter,
  getSession,
  updateCharacterProgression,
} from "../persistence/sessions.js";
import { resolveRulesProfile } from "./rules-profile.js";
import { SessionError } from "./session-service.js";

interface ProgressionInput {
  sessionId: string;
  characterId: string;
}

interface ApplyArgs {
  sessionId: string;
  characterId: string;
  level: number;
  experience: number;
  fromLevel: number;
  toLevel: number;
  leveledUp: boolean;
  levelsGained: number;
}

/**
 * Apply a computed progression change in one transaction: bump HP by the earned
 * levels, persist the sheet, and log a `character.leveled` event on a level-up.
 */
async function applyProgression(
  args: ApplyArgs,
): Promise<CharacterProgressionResponse> {
  const character = await getCharacter(args.characterId);
  if (!character) {
    throw new SessionError("Character not found", 404);
  }

  const hpGain = args.leveledUp ? hpGainForLevels(args.levelsGained) : 0;
  const maxHp = character.maxHp + hpGain;
  const currentHp = character.currentHp + hpGain;

  const updated = await withTransaction(async (client) => {
    const next = await updateCharacterProgression(client, args.characterId, {
      level: args.level,
      experience: args.experience,
      maxHp,
      currentHp,
    });
    if (!next) {
      throw new SessionError("Character not found", 404);
    }
    if (args.leveledUp) {
      await appendEvent(client, args.sessionId, "character.leveled", {
        characterId: args.characterId,
        fromLevel: args.fromLevel,
        toLevel: args.toLevel,
        levelsGained: args.levelsGained,
        hpGain,
      });
    }
    return next;
  });

  return {
    character: updated,
    fromLevel: args.fromLevel,
    toLevel: args.toLevel,
    leveledUp: args.leveledUp,
    levelsGained: args.levelsGained,
    hpGain,
    progress: levelProgress(args.experience),
  };
}

async function loadForProgression(input: ProgressionInput) {
  const session = await getSession(input.sessionId);
  if (!session) {
    throw new SessionError("Session not found", 404);
  }
  const character = await getCharacter(input.characterId);
  if (!character) {
    throw new SessionError("Character not found", 404);
  }
  return { session, character };
}

/**
 * Grant XP to a character. Under the "xp" dial this may level them up; under
 * the "milestone" dial the XP accrues but the level is left untouched.
 */
export async function awardExperience(
  input: ProgressionInput & { amount: number },
): Promise<CharacterProgressionResponse> {
  if (!Number.isFinite(input.amount)) {
    throw new SessionError("amount must be a number", 400);
  }
  const { character } = await loadForProgression(input);
  const currentXp = character.experience ?? 0;
  const mode = resolveRulesProfile(input.sessionId).progression;

  if (mode === "xp") {
    const award = awardXp(currentXp, input.amount);
    return applyProgression({
      sessionId: input.sessionId,
      characterId: input.characterId,
      level: award.toLevel,
      experience: award.xp,
      fromLevel: award.fromLevel,
      toLevel: award.toLevel,
      leveledUp: award.leveledUp,
      levelsGained: award.levelsGained,
    });
  }

  // Milestone dial: accrue XP only; the level does not move.
  const experience = Math.max(0, currentXp) + Math.max(0, input.amount);
  return applyProgression({
    sessionId: input.sessionId,
    characterId: input.characterId,
    level: character.level,
    experience,
    fromLevel: character.level,
    toLevel: character.level,
    leveledUp: false,
    levelsGained: 0,
  });
}

/**
 * Explicitly bump a character up one level (a narrative milestone). Works under
 * either dial and keeps the hidden XP total consistent with the new level.
 */
export async function levelUp(
  input: ProgressionInput,
): Promise<CharacterProgressionResponse> {
  const { character } = await loadForProgression(input);
  const milestone = awardMilestone(character.level, character.experience ?? 0);
  return applyProgression({
    sessionId: input.sessionId,
    characterId: input.characterId,
    level: milestone.level,
    experience: milestone.xp,
    fromLevel: character.level,
    toLevel: milestone.level,
    leveledUp: milestone.leveledUp,
    levelsGained: milestone.leveledUp ? milestone.level - character.level : 0,
  });
}
