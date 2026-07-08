/**
 * Configurable model gateway (§17, decision T4).
 *
 * The AI runtime is structured, not a single chat prompt. This interface is the
 * seam between the orchestrator and whichever LLM backend is configured. A
 * deterministic MockModelGateway powers local dev + tests; an Azure adapter is
 * selected when MODEL_GATEWAY_ENDPOINT is set. No model is hard-coded.
 */

import type {
  IntentParserOutput,
  NarrationOutput,
  RuntimeDMPacket,
} from "@epicweaver/shared-types";

/** A factual, engine-confirmed outcome handed to the narrator (§17.3). */
export interface ConfirmedOutcome {
  kind: "check" | "attack" | "move" | "narration_only";
  actorName: string;
  /** Deterministic factual summary produced by the engine, never the LLM. */
  summary: string;
  /** Public one-liner suitable for the table log. */
  publicDetail: string;
  outcome?: string;
  /** The player's described action, for narrating freeform (no-check) beats. */
  playerAction?: string;
  /** Narration flavor hint (e.g. an attack reads as a strike, not a skill check). */
  flavor?: "attack";
}

export interface RecapInput {
  adventureTitle: string;
  events: string[];
}

export interface ModelGateway {
  parseIntent(input: {
    packet: RuntimeDMPacket;
    utterance: string;
  }): Promise<IntentParserOutput>;

  narrate(input: {
    packet: RuntimeDMPacket;
    confirmed: ConfirmedOutcome;
  }): Promise<NarrationOutput>;

  writeRecap(input: RecapInput): Promise<{ summary: string; nextHook: string }>;
}
