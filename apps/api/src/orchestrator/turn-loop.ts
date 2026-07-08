/**
 * AI orchestration text loop (§17, §18.1).
 *
 * utterance → RuntimeDMPacket → intent parser (LLM) → tool validation
 * (orchestrator) → deterministic engine execution → narrator (LLM) → safety
 * output filter → persisted events. The LLM never computes mechanics; the engine
 * is authoritative; the narrator describes only confirmed results.
 */

import { CryptoRng, resolveCheck } from "@epicweaver/rules-engine";
import type {
  AttributeName,
  DifficultyLabel,
  SkillTier,
  Uuid,
} from "@epicweaver/shared-types";
import { getModelGateway } from "../models/index.js";
import type { ConfirmedOutcome } from "../models/gateway.js";
import { compileRuntimeDMPacket } from "./dm-packet.js";
import { validateToolCalls } from "./tool-validator.js";
import { scanNarration, safeFallback } from "../safety/filter.js";
import { withTransaction } from "../persistence/db.js";
import { appendEvent } from "../persistence/event-log.js";
import {
  getSession,
  listCharactersForSession,
  listParticipants,
} from "../persistence/sessions.js";

export interface TurnResult {
  narration: string;
  publicEvents: string[];
  nextPrompt: string | null;
  clarification: string | null;
  check: {
    rollId: string;
    raw: number;
    total: number;
    outcome: string;
    difficultyTarget: number;
  } | null;
  safety: { blocked: boolean; reason: string | null };
}

/** Resolve a full utterance turn, returning what the transport should broadcast. */
export async function runUtteranceTurn(
  sessionId: string,
  participantId: Uuid,
  text: string,
): Promise<TurnResult> {
  const session = await getSession(sessionId);
  if (!session) throw new Error("Session not found");

  const [participants, characters] = await Promise.all([
    listParticipants(sessionId),
    listCharactersForSession(sessionId),
  ]);
  const participant = participants.find((p) => p.id === participantId);
  const actor =
    (participant && characters.find((c) => c.playerId === participant.playerId)) ??
    characters[0] ??
    null;

  const gateway = getModelGateway();
  const packet = await compileRuntimeDMPacket(sessionId, {
    participantId,
    character: actor?.name ?? "Someone",
    text,
  });
  if (actor) packet.activeActorId = actor.id;

  // 1. Intent parsing (LLM).
  const intent = await gateway.parseIntent({ packet, utterance: text });

  if (intent.requiresClarification || intent.proposedActions.length === 0) {
    // Narrative-only or unclear: no mechanics, still narrate a beat.
    const confirmed: ConfirmedOutcome = {
      kind: "narration_only",
      actorName: actor?.name ?? "The party",
      summary: `Freeform action: ${text}`,
      publicDetail: intent.requiresClarification
        ? ""
        : `${actor?.name ?? "The party"} takes a moment to act.`,
      playerAction: intent.requiresClarification ? undefined : text,
    };
    const narration = await gateway.narrate({ packet, confirmed });
    const scan = scanNarration(narration.narration, packet.hiddenFacts);
    const safe = safeFallback(narration, scan);
    await persistTurn(sessionId, participantId, text, null, safe.narration);
    return {
      narration: safe.narration,
      publicEvents: safe.publicEvents,
      nextPrompt: safe.nextPrompt,
      clarification: intent.clarifyingQuestion,
      check: null,
      safety: { blocked: scan.action !== "pass", reason: scan.action !== "pass" ? scan.action : null },
    };
  }

  // 2. Validate proposed tool calls (orchestrator).
  const validation = validateToolCalls(session, packet, intent.proposedActions);
  const checkCall = validation.accepted.find((c) => c.tool === "requestCheck");
  if (!checkCall || !actor) {
    const confirmed: ConfirmedOutcome = {
      kind: "narration_only",
      actorName: actor?.name ?? "The party",
      summary: "No executable action.",
      publicDetail: `${actor?.name ?? "The party"} hesitates.`,
      playerAction: text,
    };
    const narration = await gateway.narrate({ packet, confirmed });
    const scan = scanNarration(narration.narration, packet.hiddenFacts);
    const safe = safeFallback(narration, scan);
    await persistTurn(sessionId, participantId, text, null, safe.narration);
    return {
      narration: safe.narration,
      publicEvents: safe.publicEvents,
      nextPrompt: safe.nextPrompt,
      clarification: null,
      check: null,
      safety: { blocked: scan.action !== "pass", reason: null },
    };
  }

  // 3. Deterministic engine execution (rules engine is authoritative).
  const args = checkCall.args as {
    actorId: Uuid;
    attribute: AttributeName;
    skill?: string;
    difficulty: DifficultyLabel;
  };
  const skillTier: SkillTier | undefined = args.skill
    ? (actor.skills as Record<string, SkillTier>)[args.skill]
    : undefined;
  const result = resolveCheck(new CryptoRng(), {
    actorId: actor.id,
    attributes: actor.attributes,
    attribute: args.attribute,
    skill: args.skill,
    skillTier,
    difficulty: args.difficulty,
  });

  // 4. Narrate confirmed result only (LLM).
  const isAttack = intent.intentType === "attack";
  const confirmed: ConfirmedOutcome = {
    kind: "check",
    actorName: actor.name,
    outcome: result.outcome,
    summary: `${actor.name} ${args.skill ?? args.attribute} check: rolled ${result.roll.kept}, total ${result.total} vs DT ${result.difficultyTarget} → ${result.outcome}`,
    publicDetail: isAttack
      ? `${actor.name} attacks.`
      : `${actor.name} attempts a ${args.skill ?? args.attribute} check.`,
    flavor: isAttack ? "attack" : undefined,
  };
  const narration = await gateway.narrate({ packet, confirmed });

  // 5. Safety output filter (hidden-fact scan + family mode).
  const scan = scanNarration(narration.narration, packet.hiddenFacts);
  const safe = safeFallback(narration, scan);

  // 6. Persist the roll + narration as durable events.
  const rollId = await persistTurn(
    sessionId,
    participantId,
    text,
    {
      actorId: actor.id,
      attribute: args.attribute,
      skill: args.skill ?? null,
      raw: result.roll.kept,
      total: result.total,
      outcome: result.outcome,
      difficultyTarget: result.difficultyTarget,
    },
    safe.narration,
  );

  return {
    narration: safe.narration,
    publicEvents: safe.publicEvents,
    nextPrompt: safe.nextPrompt,
    clarification: null,
    check: {
      rollId,
      raw: result.roll.kept,
      total: result.total,
      outcome: result.outcome,
      difficultyTarget: result.difficultyTarget,
    },
    safety: { blocked: scan.action !== "pass", reason: scan.action !== "pass" ? scan.action : null },
  };
}

interface CheckPersist {
  actorId: Uuid;
  attribute: string;
  skill: string | null;
  raw: number;
  total: number;
  outcome: string;
  difficultyTarget: number;
}

/** Persist the utterance, optional dice roll, and narration in one transaction. */
async function persistTurn(
  sessionId: string,
  participantId: Uuid,
  utterance: string,
  check: CheckPersist | null,
  narration: string,
): Promise<string> {
  return withTransaction(async (client) => {
    await appendEvent(client, sessionId, "player.utterance", {
      participantId,
      text: utterance,
    });

    let rollId = "";
    if (check) {
      const roll = await client.query<{ id: string }>(
        `insert into dice_roll (session_id, actor_id, source, faces, raw, modifiers, total, outcome)
         values ($1, $2, 'digital', 20, $3, '[]', $4, $5)
         returning id`,
        [sessionId, check.actorId, check.raw, check.total, check.outcome],
      );
      rollId = roll.rows[0]!.id;
      await appendEvent(client, sessionId, "check.resolved", {
        actorId: check.actorId,
        attribute: check.attribute,
        skill: check.skill,
        total: check.total,
        difficultyTarget: check.difficultyTarget,
        outcome: check.outcome,
        rollId,
      });
    }

    await appendEvent(client, sessionId, "narration", { text: narration });
    return rollId;
  });
}

export { getModelGateway };
