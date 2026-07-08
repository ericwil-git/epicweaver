/**
 * Engine ↔ LLM contract types (§17).
 *
 * The RuntimeDMPacket is compiled once per turn from persisted state and handed
 * to the intent parser and narrator. Hidden facts are tagged so the safety
 * layer can detect leakage in public narration.
 */

import type {
  GridPosition,
  SafetyProfile,
  SessionPhase,
  Uuid,
  ActiveCondition,
} from "./domain.js";
import type { ProposedToolCall } from "./engine.js";

export interface PacketCharacter {
  id: Uuid;
  name: string;
  archetype: string;
  currentHp: number;
  defense: number;
  position: GridPosition | null;
  conditions: ActiveCondition[];
}

export interface PacketNpc {
  id: Uuid;
  name: string;
  kind: "npc" | "enemy" | "boss";
  disposition: string;
}

export interface RuntimeDMPacket {
  adventureSummary: string;
  tone: SafetyProfile["tone"];
  safety: Pick<SafetyProfile, "gore" | "horror" | "characterDeath">;
  currentScene: {
    id: Uuid;
    title: string;
    mapInstanceId: Uuid | null;
  };
  sessionPhase: SessionPhase;
  activeActorId: Uuid | null;
  playerCharacters: PacketCharacter[];
  activeNPCs: PacketNpc[];
  knownFacts: string[];
  /** Hidden facts — must never appear in public narration. */
  hiddenFacts: string[];
  mapState: {
    gridW: number;
    gridH: number;
    revealed: string[];
  };
  openQuests: string[];
  recentSummary: string;
  pendingConsequences: string[];
  improvisationBoundaries: string[];
  latestUtterances: Array<{
    participantId: Uuid;
    character: string;
    text: string;
  }>;
}

/** Structured intent produced by the intent parser (§17.2). */
export interface IntentParserOutput {
  actorId: Uuid;
  intentType: string;
  confidence: number;
  requiresClarification: boolean;
  clarifyingQuestion: string | null;
  proposedActions: ProposedToolCall[];
}

/** Narration output produced after the engine confirms results (§17.4). */
export interface NarrationOutput {
  narration: string;
  publicEvents: string[];
  privateMessages: Array<{
    toParticipantId: Uuid;
    body: string;
  }>;
  nextPrompt: string | null;
}

/** Result of the server-side hidden-fact / safety scan (§17.5, §23.3). */
export interface SafetyScanResult {
  ok: boolean;
  leakedFactIds: string[];
  violations: string[];
  action: "pass" | "block" | "rewrite";
}
