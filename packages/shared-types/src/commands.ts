/**
 * Realtime commands: Client → Server (§16.2, §16.3).
 *
 * Clients never mutate authoritative state directly. They send commands with a
 * client-generated idempotencyKey. The server validates against session phase,
 * actor turn, and permissions, then broadcasts events.
 */

import type {
  DeviceType,
  DiceSource,
  GridPosition,
  ParticipantRole,
  Uuid,
} from "./domain.js";

export interface CommandEnvelope<TType extends string, TPayload> {
  type: TType;
  sessionId: Uuid;
  /** Client-generated key for idempotency and dedupe. */
  idempotencyKey: string;
  /** Optional acting participant; server re-verifies. */
  actorId?: Uuid;
  payload: TPayload;
}

// ---------------------------------------------------------------------------
// Command payloads
// ---------------------------------------------------------------------------

export interface SessionJoinPayload {
  roomCode: string;
  deviceType: DeviceType;
  playerId?: Uuid;
  nickname?: string;
  /** Stable per-device identity so reconnects reuse the same participant. */
  clientId?: string;
}

export interface SessionResyncPayload {
  lastSeq: number;
}

export interface PlayerUtterancePayload {
  text: string;
  source: "typed" | "voice";
}

export interface PlayerActionPayload {
  intent: string;
  targetId?: Uuid;
  abilityId?: string;
}

export interface RollSubmitPayload {
  rollId: Uuid;
  source: DiceSource;
  /** Required when source is "physical". */
  value?: number;
}

export interface TokenMovePayload {
  tokenId: Uuid;
  to: GridPosition;
}

export type DmVerdict = "approve" | "override" | "veto";

export interface DmDecisionPayload {
  decisionId: Uuid;
  verdict: DmVerdict;
  note?: string;
  overridePayload?: Record<string, unknown>;
}

export interface ModeTogglePayload {
  role: ParticipantRole;
}

export interface SessionPausePayload {
  reason?: string;
}

export type SessionResumePayload = Record<string, never>;

export interface SessionUndoPayload {
  toSeq?: number;
  lastEventOnly?: boolean;
}

export interface NarrationInterruptPayload {
  reason?: string;
}

// ---------------------------------------------------------------------------
// Command union
// ---------------------------------------------------------------------------

export type Command =
  | CommandEnvelope<"session.join", SessionJoinPayload>
  | CommandEnvelope<"session.resync", SessionResyncPayload>
  | CommandEnvelope<"player.utterance", PlayerUtterancePayload>
  | CommandEnvelope<"player.action", PlayerActionPayload>
  | CommandEnvelope<"roll.submit", RollSubmitPayload>
  | CommandEnvelope<"token.move", TokenMovePayload>
  | CommandEnvelope<"dm.decision", DmDecisionPayload>
  | CommandEnvelope<"mode.toggle", ModeTogglePayload>
  | CommandEnvelope<"session.pause", SessionPausePayload>
  | CommandEnvelope<"session.resume", SessionResumePayload>
  | CommandEnvelope<"session.undo", SessionUndoPayload>
  | CommandEnvelope<"narration.interrupt", NarrationInterruptPayload>;

export type CommandType = Command["type"];
