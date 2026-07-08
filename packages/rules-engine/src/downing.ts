/**
 * Downing and stabilization (§12.8).
 *
 * At 0 HP a character is Downed, not killed. Family Mode forces stabilization.
 */

import {
  DIFFICULTY_TARGET,
  type CharacterDeathRule,
} from "@epicweaver/shared-types";
import { rollD20 } from "./dice.js";
import type { Rng } from "./rng.js";

export type DownedResult = "stable" | "unconscious" | "dead";

export interface StabilizationInput {
  enduranceBonus: number;
  deathRule: CharacterDeathRule;
}

/**
 * Resolve a stabilization check for a Downed character: Endurance vs DT 11.
 * The safety death-rule can force a stable outcome regardless of the roll.
 */
export function resolveStabilization(
  rng: Rng,
  input: StabilizationInput,
): DownedResult {
  if (input.deathRule === "always_stabilize") {
    return "stable";
  }
  const roll = rollD20(rng, "none");
  const total = roll.kept + input.enduranceBonus;
  const success = roll.critical === "success" || total >= DIFFICULTY_TARGET.routine;

  if (success) return "stable";
  if (input.deathRule === "unconscious_risk") return "unconscious";
  return "dead";
}
