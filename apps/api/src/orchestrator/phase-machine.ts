/**
 * Session phase state machine (§11).
 *
 * Only the server may advance phases. Clients send commands; commands invalid
 * for the current phase are rejected. Every transition is validated here.
 */

import type { CommandType, SessionPhase } from "@epicweaver/shared-types";

/** Allowed forward transitions between phases (§11.1). */
const TRANSITIONS: Record<SessionPhase, SessionPhase[]> = {
  created: ["lobby", "ended"],
  lobby: ["character_select", "paused", "ended"],
  character_select: ["scene_intro", "paused", "ended"],
  scene_intro: ["exploration_turn", "paused", "ended"],
  exploration_turn: [
    "roll_pending",
    "combat_start",
    "narration_streaming",
    "human_dm_review",
    "recap",
    "paused",
    "ended",
  ],
  roll_pending: [
    "exploration_turn",
    "combat_turn",
    "narration_streaming",
    "human_dm_review",
    "paused",
    "ended",
  ],
  combat_start: ["combat_turn", "paused", "ended"],
  combat_turn: [
    "roll_pending",
    "combat_turn",
    "narration_streaming",
    "human_dm_review",
    "exploration_turn",
    "recap",
    "paused",
    "ended",
  ],
  human_dm_review: [
    "exploration_turn",
    "combat_turn",
    "narration_streaming",
    "roll_pending",
    "paused",
    "ended",
  ],
  narration_streaming: [
    "exploration_turn",
    "combat_turn",
    "roll_pending",
    "combat_start",
    "recap",
    "human_dm_review",
    "paused",
    "ended",
  ],
  recap: ["ended", "paused"],
  paused: [
    "lobby",
    "character_select",
    "scene_intro",
    "exploration_turn",
    "roll_pending",
    "combat_start",
    "combat_turn",
    "narration_streaming",
    "recap",
    "ended",
  ],
  ended: [],
};

/** Commands accepted in each phase (§11.2). */
const PHASE_COMMANDS: Record<SessionPhase, CommandType[]> = {
  created: [],
  lobby: ["session.join", "session.resync", "session.pause"],
  character_select: ["session.join", "session.resync", "mode.toggle"],
  scene_intro: ["session.resync", "narration.interrupt", "session.pause"],
  exploration_turn: [
    "player.utterance",
    "player.action",
    "session.resync",
    "mode.toggle",
    "session.pause",
    "session.undo",
  ],
  roll_pending: ["roll.submit", "session.resync", "session.pause"],
  combat_start: ["session.resync"],
  combat_turn: [
    "player.action",
    "token.move",
    "roll.submit",
    "player.utterance",
    "session.resync",
    "session.pause",
    "session.undo",
  ],
  human_dm_review: ["dm.decision", "session.resync"],
  narration_streaming: ["narration.interrupt", "session.resync"],
  recap: ["session.resync"],
  paused: ["session.resume", "session.resync"],
  ended: ["session.resync"],
};

export function canTransition(from: SessionPhase, to: SessionPhase): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: SessionPhase, to: SessionPhase): void {
  if (!canTransition(from, to)) {
    throw new PhaseError(`Illegal phase transition: ${from} → ${to}`);
  }
}

export function isCommandAllowed(
  phase: SessionPhase,
  command: CommandType,
): boolean {
  return PHASE_COMMANDS[phase].includes(command);
}

export class PhaseError extends Error {
  override readonly name = "PhaseError";
}
