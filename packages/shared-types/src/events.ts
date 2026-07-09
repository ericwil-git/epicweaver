/**
 * Realtime events: Server → Clients (§16.2, §16.4).
 *
 * The server assigns a monotonic `seq` per session, appends each event to
 * game_event, and broadcasts to the appropriate group.
 */

import type { IsoTimestamp, SessionPhase, Uuid } from "./domain.js";
import type { CheckOutcome, LegalAction } from "./engine.js";

/** Realtime group targets (§16.1). */
export type RealtimeGroup =
  | { kind: "session"; sessionId: Uuid }
  | { kind: "participant"; participantSessionId: Uuid }
  | { kind: "central"; sessionId: Uuid }
  | { kind: "dm"; sessionId: Uuid };

export interface EventEnvelope<TType extends string, TPayload> {
  type: TType;
  sessionId: Uuid;
  seq: number;
  ts: IsoTimestamp;
  actorId?: Uuid;
  idempotencyKey?: string;
  payload: TPayload;
}

// ---------------------------------------------------------------------------
// Event payloads
// ---------------------------------------------------------------------------

/** Full snapshot returned to a (re)joining participant. */
export interface SessionStatePayload {
  snapshot: Record<string, unknown>;
}

export interface SessionPhasePayload {
  phase: SessionPhase;
  previousPhase: SessionPhase;
}

export interface SceneChangePayload {
  sceneId: Uuid;
  title: string;
  description: string;
  mapInstanceId: Uuid | null;
}

export interface NarrationChunkPayload {
  messageId: Uuid;
  delta: string;
  done: boolean;
}

export interface NarrationAudioCuePayload {
  streamId: string;
  status: "start" | "playing" | "end";
}

/** Versioned entity change. Idempotent: apply only if version is newer. */
export interface StateChange {
  entity: string;
  id: Uuid;
  version: number;
  fields: Record<string, unknown>;
}

export interface StateDiffPayload {
  changes: StateChange[];
}

export interface TurnChangePayload {
  activeActorId: Uuid;
  round: number;
  legalActions: LegalAction[];
}

export interface RollRequestPayload {
  rollId: Uuid;
  toParticipantId: Uuid;
  checkType: string;
  dt?: number;
}

export interface RollResultPayload {
  rollId: Uuid;
  value: number;
  modifiers: Array<{ label: string; value: number }>;
  total: number;
  outcome: CheckOutcome | string;
}

export interface PrivateMessagePayload {
  messageId: Uuid;
  body: string;
}

export interface NotificationPayload {
  kind: string;
  body: string;
}

export interface PresencePayload {
  participantId: Uuid;
  status: "connected" | "disconnected";
}

export interface DmApprovalRequestedPayload {
  decisionId: Uuid;
  proposedOutcome: Record<string, unknown>;
}

export interface SafetyInterventionPayload {
  reason: string;
  action: "blocked" | "rewritten" | "flagged";
}

export interface SessionSummaryPayload {
  summary: string;
  nextHook: string | null;
}

export interface CharacterLeveledPayload {
  characterId: Uuid;
  fromLevel: number;
  toLevel: number;
  levelsGained: number;
  hpGain: number;
}

// ---------------------------------------------------------------------------
// Event union
// ---------------------------------------------------------------------------

export type ServerEvent =
  | EventEnvelope<"session.state", SessionStatePayload>
  | EventEnvelope<"session.phase", SessionPhasePayload>
  | EventEnvelope<"scene.change", SceneChangePayload>
  | EventEnvelope<"narration.chunk", NarrationChunkPayload>
  | EventEnvelope<"narration.audioCue", NarrationAudioCuePayload>
  | EventEnvelope<"state.diff", StateDiffPayload>
  | EventEnvelope<"turn.change", TurnChangePayload>
  | EventEnvelope<"roll.request", RollRequestPayload>
  | EventEnvelope<"roll.result", RollResultPayload>
  | EventEnvelope<"private.message", PrivateMessagePayload>
  | EventEnvelope<"notification", NotificationPayload>
  | EventEnvelope<"presence", PresencePayload>
  | EventEnvelope<"dm.approvalRequested", DmApprovalRequestedPayload>
  | EventEnvelope<"safety.intervention", SafetyInterventionPayload>
  | EventEnvelope<"session.summary", SessionSummaryPayload>
  | EventEnvelope<"character.leveled", CharacterLeveledPayload>;

export type ServerEventType = ServerEvent["type"];
