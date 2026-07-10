/**
 * Command dispatcher (§16.3).
 *
 * Validates the command envelope, enforces phase gating, routes to the session
 * service, and broadcasts the resulting events through the hub. Clients never
 * mutate state directly — they send commands and receive events.
 */

import type {
  Command,
  CombatActionOutcome,
  ParticipantSession,
  ServerEvent,
  SessionSnapshot,
  Uuid,
} from "@epicweaver/shared-types";
import {
  buildSnapshot,
  joinSession,
  pauseSession,
  resync,
  SessionError,
  transitionPhase,
} from "../orchestrator/session-service.js";
import { isCommandAllowed } from "../orchestrator/phase-machine.js";
import { getSession, updateParticipantRole } from "../persistence/sessions.js";
import { withTransaction } from "../persistence/db.js";
import { appendEvent } from "../persistence/event-log.js";
import { runUtteranceTurn } from "../orchestrator/turn-loop.js";
import { resolveCombatCommand } from "../orchestrator/combat-service.js";
import {
  createApprovalRequest,
  isHumanDmActive,
  resolveDecision,
  undoLastEvent,
  type ProposedOutcome,
} from "../orchestrator/dm-review.js";
import { groups, type RealtimeHub } from "./hub.js";
import { makeEphemeralEvent, makeEvent } from "./envelope.js";

export interface DispatchContext {
  hub: RealtimeHub;
  connectionId: string;
}

export class CommandError extends Error {
  override readonly name = "CommandError";
  constructor(
    message: string,
    readonly code = "command_error",
  ) {
    super(message);
  }
}

/** Validate structural shape of an incoming command frame. */
export function parseCommand(raw: unknown): Command {
  if (typeof raw !== "object" || raw === null) {
    throw new CommandError("Command must be an object");
  }
  const c = raw as Partial<Command>;
  if (typeof c.type !== "string") throw new CommandError("Missing command type");
  if (typeof c.sessionId !== "string" && c.type !== "session.join") {
    throw new CommandError("Missing sessionId");
  }
  if (typeof c.idempotencyKey !== "string") {
    throw new CommandError("Missing idempotencyKey");
  }
  if (typeof c.payload !== "object" || c.payload === null) {
    throw new CommandError("Missing payload");
  }
  return raw as Command;
}

/** Dispatch a validated command, emitting events through the hub. */
export async function dispatchCommand(
  ctx: DispatchContext,
  command: Command,
): Promise<void> {
  switch (command.type) {
    case "session.join":
      return handleJoin(ctx, command.payload);
    case "session.resync":
      return handleResync(ctx, command.sessionId, command.payload.lastSeq);
    case "mode.toggle":
      return handleModeToggle(ctx, command.sessionId, command.payload.role);
    case "session.pause":
      return handlePause(ctx, command.sessionId);
    case "session.resume":
      return handleResume(ctx, command.sessionId);
    case "dm.decision":
      return handleDmDecision(ctx, command);
    case "session.undo":
      return handleUndo(ctx, command.sessionId);
    default:
      return handleGameplayCommand(ctx, command);
  }
}

async function handleJoin(
  ctx: DispatchContext,
  payload: Extract<Command, { type: "session.join" }>["payload"],
): Promise<void> {
  const { roomCode, deviceType, nickname, clientId } = payload;
  const result = await joinSession({
    roomCode,
    nickname: nickname ?? "Player",
    deviceType,
    clientId,
  });
  const { session, participant } = result;

  // Subscribe this connection to the appropriate groups (§16.1).
  ctx.hub.register(ctx.connectionId);
  ctx.hub.joinGroup(ctx.connectionId, groups.session(session.id));
  ctx.hub.joinGroup(ctx.connectionId, groups.participant(participant.id));
  if (deviceType === "central") {
    ctx.hub.joinGroup(ctx.connectionId, groups.central(session.id));
  }
  ctx.hub.bindIdentity(ctx.connectionId, session.id, participant.id);

  // Send the full snapshot to the joining connection.
  const snapshot: SessionSnapshot = await buildSnapshot(session.id);
  ctx.hub.sendToConnection(
    ctx.connectionId,
    makeEphemeralEvent("session.state", session.id, {
      snapshot: snapshot as unknown as Record<string, unknown>,
    }),
  );

  // Announce presence + phase to the rest of the table.
  broadcastPresence(ctx.hub, session.id, participant.id, "connected");
  ctx.hub.broadcastToSession(
    session.id,
    makeEphemeralEvent("session.phase", session.id, {
      phase: session.phase,
      previousPhase: session.phase,
    }),
  );
}

async function handleResync(
  ctx: DispatchContext,
  sessionId: Uuid,
  lastSeq: number,
): Promise<void> {
  const events = await resync(sessionId, lastSeq);
  const session = await getSession(sessionId);
  if (!session) throw new CommandError("Session not found", "not_found");

  // If the gap is too large, send a full snapshot instead of a replay (§16.5).
  const GAP_LIMIT = 500;
  if (session.lastSeq - lastSeq > GAP_LIMIT) {
    const snapshot = await buildSnapshot(sessionId);
    ctx.hub.sendToConnection(
      ctx.connectionId,
      makeEphemeralEvent("session.state", sessionId, {
        snapshot: snapshot as unknown as Record<string, unknown>,
      }),
    );
    return;
  }

  for (const e of events) {
    ctx.hub.sendToConnection(ctx.connectionId, {
      type: e.type as ServerEvent["type"],
      sessionId,
      seq: e.seq,
      ts: e.createdAt,
      payload: e.payload,
    } as unknown as ServerEvent);
  }
}

async function handleModeToggle(
  ctx: DispatchContext,
  sessionId: Uuid,
  role: "player" | "human_dm",
): Promise<void> {
  const identity = ctx.hub.getConnection(ctx.connectionId);
  if (!identity?.participantId) {
    throw new CommandError("Connection is not bound to a participant");
  }
  const participantId = identity.participantId;
  const updated = await withTransaction((client) =>
    updateParticipantRole(client, participantId, role),
  );
  if (!updated) throw new CommandError("Participant not found", "not_found");

  // DM devices join the dm group so they receive approval/override streams.
  if (role === "human_dm") {
    ctx.hub.joinGroup(ctx.connectionId, groups.dm(sessionId));
  }

  const seq = await appendPhaseless(sessionId, "participant.role", {
    participantId,
    role,
  });
  ctx.hub.broadcastToSession(
    sessionId,
    makeEvent("presence", sessionId, seq, {
      participantId,
      status: "connected" as const,
    }),
  );
}

async function handlePause(ctx: DispatchContext, sessionId: Uuid): Promise<void> {
  const session = await pauseSession(sessionId);
  ctx.hub.broadcastToSession(
    sessionId,
    makeEvent("session.phase", sessionId, session.lastSeq, {
      phase: session.phase,
      previousPhase: "exploration_turn" as const,
    }),
  );
}

async function handleResume(ctx: DispatchContext, sessionId: Uuid): Promise<void> {
  const session = await transitionPhase(sessionId, "scene_intro");
  ctx.hub.broadcastToSession(
    sessionId,
    makeEvent("session.phase", sessionId, session.lastSeq, {
      phase: session.phase,
      previousPhase: "paused" as const,
    }),
  );
}

/**
 * Gameplay commands. player.utterance drives the full AI orchestration text loop
 * (§17): intent → validated engine tools → narration → safety filter, then
 * broadcasts narration + roll results. Other gameplay commands are phase-gated
 * and acknowledged (their handlers arrive with combat + voice phases).
 */
async function handleGameplayCommand(
  ctx: DispatchContext,
  command: Command,
): Promise<void> {
  const session = await getSession(command.sessionId);
  if (!session) throw new CommandError("Session not found", "not_found");
  if (!isCommandAllowed(session.phase, command.type)) {
    throw new CommandError(
      `Command ${command.type} not allowed in phase ${session.phase}`,
      "invalid_phase",
    );
  }

  if (command.type === "player.utterance") {
    return handleUtterance(ctx, command);
  }

  const identity = ctx.hub.getConnection(ctx.connectionId);
  ctx.hub.sendToConnection(
    ctx.connectionId,
    makeEphemeralEvent("notification", command.sessionId, {
      kind: "command.ack",
      body: `Accepted ${command.type}`,
    }),
  );
  if (identity?.participantId) void identity;
}

/** Run the AI text loop for a player utterance and broadcast the results. */
async function handleUtterance(
  ctx: DispatchContext,
  command: Extract<Command, { type: "player.utterance" }>,
): Promise<void> {
  const identity = ctx.hub.getConnection(ctx.connectionId);
  if (!identity?.participantId) {
    throw new CommandError("Connection is not bound to a participant");
  }
  const sessionId = command.sessionId;

  // On the hero's combat turn, try to resolve the utterance as a concrete
  // combat action ("shoot the brute", "use Precision Strike on the hound",
  // "mend Wynn") before falling back to the freeform AI narrative loop.
  const combatResult = await resolveCombatCommand(
    sessionId,
    identity.participantId,
    command.payload.text,
  );
  if (combatResult.handled) {
    if (combatResult.kind === "clarify" || combatResult.kind === "error") {
      ctx.hub.sendToParticipant(
        identity.participantId,
        makeEphemeralEvent("notification", sessionId, {
          kind: "combat",
          body: combatResult.message,
        }),
      );
    } else {
      // useAction already broadcast the combat line + view to the table; give
      // the acting player a direct confirmation of their typed action.
      ctx.hub.sendToParticipant(
        identity.participantId,
        makeEphemeralEvent("notification", sessionId, {
          kind: "info",
          body: combatActionFeedback(combatResult.outcome),
        }),
      );
    }
    return;
  }

  const result = await runUtteranceTurn(sessionId, identity.participantId, command.payload.text);

  const proposed: ProposedOutcome = {
    narration: result.narration,
    publicEvents: result.publicEvents,
    nextPrompt: result.nextPrompt,
    check: result.check,
  };

  // If a parent is in Human-DM mode, hold the outcome for approval (§8.3).
  if (await isHumanDmActive(sessionId)) {
    const decisionId = await createApprovalRequest(sessionId, proposed);
    ctx.hub.broadcastToDm(
      sessionId,
      makeEphemeralEvent("dm.approvalRequested", sessionId, {
        decisionId,
        proposedOutcome: proposed as unknown as Record<string, unknown>,
      }),
    );
    // Let the acting player know the DM is reviewing.
    ctx.hub.sendToParticipant(
      identity.participantId,
      makeEphemeralEvent("notification", sessionId, {
        kind: "dm.reviewing",
        body: "The Game Master is considering your action…",
      }),
    );
  } else {
    broadcastOutcome(ctx, sessionId, proposed, identity.participantId, result.clarification);
  }

  if (result.safety.blocked) {
    ctx.hub.broadcastToDm(
      sessionId,
      makeEphemeralEvent("safety.intervention", sessionId, {
        reason: result.safety.reason ?? "safety",
        action: (result.safety.reason === "block" ? "blocked" : "rewritten") as "blocked" | "rewritten",
      }),
    );
  }
}

/** A short, second-person confirmation of a resolved combat action for the actor. */
function combatActionFeedback(outcome: CombatActionOutcome): string {
  if (outcome.kind === "debuff") {
    return `☠️ ${outcome.actionName}: ${outcome.targetName} is ${outcome.condition ?? "afflicted"}.`;
  }
  if (outcome.kind === "buff") {
    const self = outcome.targetName === outcome.actorName;
    return self
      ? `🛡 ${outcome.actionName}: you are ${outcome.condition ?? "warded"}.`
      : `🛡 ${outcome.actionName}: ${outcome.targetName} is ${outcome.condition ?? "warded"}.`;
  }
  if (outcome.kind === "heal") {
    if (!outcome.healed)
      return `${outcome.actionName}: ${outcome.targetName} is already at full health.`;
    return `✨ ${outcome.actionName} restores ${outcome.healed} HP to ${outcome.targetName}.`;
  }
  if (!outcome.hit) return `You missed ${outcome.targetName} with ${outcome.actionName}.`;
  const crit = outcome.critical ? " (critical!)" : "";
  const fell = outcome.targetDefeated ? ` — ${outcome.targetName} falls!` : "";
  return `💥 ${outcome.actionName} hits ${outcome.targetName} for ${outcome.damage}${crit}!${fell}`;
}

/** Broadcast a confirmed outcome (roll + narration) to the whole table. */
function broadcastOutcome(
  ctx: DispatchContext,
  sessionId: Uuid,
  outcome: ProposedOutcome,
  actingParticipantId?: Uuid,
  clarification?: string | null,
): void {
  const seq = Date.now();
  if (outcome.check) {
    ctx.hub.broadcastToSession(
      sessionId,
      makeEvent("roll.result", sessionId, seq, {
        rollId: outcome.check.rollId,
        value: outcome.check.raw,
        modifiers: [{ label: "total", value: outcome.check.total - outcome.check.raw }],
        total: outcome.check.total,
        outcome: outcome.check.outcome,
      }),
    );
  }
  ctx.hub.broadcastToSession(
    sessionId,
    makeEvent("narration.chunk", sessionId, seq, {
      messageId: `msg_${Date.now()}`,
      delta: outcome.narration + " ",
      done: true,
    }),
  );
  if (clarification && actingParticipantId) {
    ctx.hub.sendToParticipant(
      actingParticipantId,
      makeEphemeralEvent("private.message", sessionId, {
        messageId: `clar_${Date.now()}`,
        body: clarification,
      }),
    );
  }
}

/** Apply a Human-DM ruling and release (or withhold) the outcome (§16.3). */
async function handleDmDecision(
  ctx: DispatchContext,
  command: Extract<Command, { type: "dm.decision" }>,
): Promise<void> {
  const { decisionId, verdict, note, overridePayload } = command.payload;
  const resolved = await resolveDecision(
    command.sessionId,
    decisionId,
    verdict,
    note,
    overridePayload,
  );

  if (resolved.outcome) {
    broadcastOutcome(ctx, command.sessionId, resolved.outcome);
  } else {
    // Vetoed — tell the table the moment was set aside.
    ctx.hub.broadcastToSession(
      command.sessionId,
      makeEphemeralEvent("notification", command.sessionId, {
        kind: "dm.veto",
        body: resolved.note ?? "The Game Master sets that moment aside.",
      }),
    );
  }
}

/** Undo the last event via a compensating correction (§23.4). */
async function handleUndo(ctx: DispatchContext, sessionId: Uuid): Promise<void> {
  const result = await undoLastEvent(sessionId);
  ctx.hub.broadcastToSession(
    sessionId,
    makeEphemeralEvent("notification", sessionId, {
      kind: "session.undo",
      body: result.description,
    }),
  );
}

function broadcastPresence(
  hub: RealtimeHub,
  sessionId: Uuid,
  participantId: Uuid,
  status: "connected" | "disconnected",
): void {
  hub.broadcastToSession(
    sessionId,
    makeEphemeralEvent("presence", sessionId, { participantId, status }),
  );
}

/** Append an event outside the phase machine and return its seq. */
async function appendPhaseless(
  sessionId: Uuid,
  type: string,
  payload: Record<string, unknown>,
): Promise<number> {
  return withTransaction((client) => appendEvent(client, sessionId, type, payload));
}

export { broadcastPresence };

/** Map a thrown error to a client-facing error object. */
export function toClientError(err: unknown): { error: string; message: string } {
  if (err instanceof CommandError) return { error: err.code, message: err.message };
  if (err instanceof SessionError) return { error: "session_error", message: err.message };
  return { error: "internal_error", message: "Unexpected error" };
}

export type { ParticipantSession };
