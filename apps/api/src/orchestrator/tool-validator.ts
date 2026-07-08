/**
 * Tool-proposal validator (§17.3, decision D11).
 *
 * The model proposes tool calls; the orchestrator validates phase, actor,
 * permission, and target legality BEFORE the engine executes. Only whitelisted
 * tools with well-formed args pass.
 */

import type {
  ProposedToolCall,
  RuntimeDMPacket,
  Session,
} from "@epicweaver/shared-types";
import { isCommandAllowed } from "./phase-machine.js";

export interface ValidationResult {
  ok: boolean;
  rejected: Array<{ tool: string; reason: string }>;
  accepted: ProposedToolCall[];
}

const ATTRIBUTES = new Set([
  "might",
  "agility",
  "endurance",
  "intellect",
  "insight",
  "presence",
]);
const DIFFICULTIES = new Set([
  "easy",
  "routine",
  "tough",
  "hard",
  "heroic",
  "legendary",
]);

/**
 * Validate a batch of proposed tool calls against the session + packet.
 * For MVP the exploration loop supports requestCheck; other tools are accepted
 * structurally and resolved as they come online in later phases.
 */
export function validateToolCalls(
  session: Session,
  packet: RuntimeDMPacket,
  proposals: ProposedToolCall[],
): ValidationResult {
  const rejected: ValidationResult["rejected"] = [];
  const accepted: ProposedToolCall[] = [];
  const validActorIds = new Set(packet.playerCharacters.map((c) => c.id));

  // The utterance that triggered this must be legal for the current phase.
  if (!isCommandAllowed(session.phase, "player.utterance")) {
    return {
      ok: false,
      rejected: [{ tool: "*", reason: `Utterances not allowed in phase ${session.phase}` }],
      accepted: [],
    };
  }

  for (const p of proposals) {
    if (p.tool === "requestCheck") {
      const args = p.args as {
        actorId: string;
        attribute: string;
        difficulty: string;
      };
      if (!validActorIds.has(args.actorId)) {
        rejected.push({ tool: p.tool, reason: "Unknown actor" });
        continue;
      }
      if (!ATTRIBUTES.has(args.attribute)) {
        rejected.push({ tool: p.tool, reason: "Invalid attribute" });
        continue;
      }
      if (!DIFFICULTIES.has(args.difficulty)) {
        rejected.push({ tool: p.tool, reason: "Invalid difficulty" });
        continue;
      }
      accepted.push(p);
    } else {
      // Structurally accept but flag as not-yet-executable in the text loop.
      rejected.push({ tool: p.tool, reason: "Tool not executable in exploration loop" });
    }
  }

  return { ok: rejected.length === 0, rejected, accepted };
}
