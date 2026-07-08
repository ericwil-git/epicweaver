/**
 * Core check resolution (§12.3).
 *
 * d20 + attribute bonus + skill bonus >= Difficulty Target (meet-or-beat).
 */

import {
  DIFFICULTY_TARGET,
  SKILL_TIER_BONUS,
  type AttributeBlock,
  type AttributeName,
  type CheckOutcome,
  type CheckResult,
  type DifficultyLabel,
  type SkillTier,
  type Uuid,
  type RollBias,
} from "@epicweaver/shared-types";
import { rollD20 } from "./dice.js";
import type { Rng } from "./rng.js";

export interface CheckInput {
  actorId: Uuid;
  attributes: AttributeBlock;
  attribute: AttributeName;
  skill?: string;
  skillTier?: SkillTier;
  difficulty: DifficultyLabel;
  bias?: RollBias;
}

/**
 * Resolve a d20 check. A natural 20 is always a critical success and a natural
 * 1 is always a critical failure, regardless of the target (§12.3).
 */
export function resolveCheck(rng: Rng, input: CheckInput): CheckResult {
  const roll = rollD20(rng, input.bias ?? "none");
  const attributeBonus = input.attributes[input.attribute];
  const skillBonus = input.skillTier ? SKILL_TIER_BONUS[input.skillTier] : 0;
  const difficultyTarget = DIFFICULTY_TARGET[input.difficulty];
  const total = roll.kept + attributeBonus + skillBonus;

  const outcome = deriveOutcome(roll.critical, total, difficultyTarget);

  return {
    actorId: input.actorId,
    attribute: input.attribute,
    skill: input.skill ?? null,
    difficultyTarget,
    roll,
    attributeBonus,
    skillBonus,
    total,
    outcome,
  };
}

function deriveOutcome(
  critical: "success" | "failure" | null,
  total: number,
  dt: number,
): CheckOutcome {
  if (critical === "success") return "critical_success";
  if (critical === "failure") return "critical_failure";
  return total >= dt ? "success" : "failure";
}

export function isSuccess(outcome: CheckOutcome): boolean {
  return outcome === "success" || outcome === "critical_success";
}
