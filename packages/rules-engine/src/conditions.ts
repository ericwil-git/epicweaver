/**
 * Condition lifecycle: apply → active → tick → expire/clear (§12.7).
 *
 * The engine owns all condition state; the LLM is never asked to remember it.
 */

import type {
  ActiveCondition,
  ConditionName,
  Uuid,
} from "@epicweaver/shared-types";

/** Default set-damage per tick for damaging conditions. */
const DEFAULT_TICK_DAMAGE: Partial<Record<ConditionName, number>> = {
  bleeding: 2,
};

export function applyCondition(
  conditions: ActiveCondition[],
  condition: ConditionName,
  durationRounds: number | null,
  sourceId?: Uuid,
): ActiveCondition[] {
  const next = conditions.filter((c) => c.condition !== condition);
  next.push({
    condition,
    remainingRounds: durationRounds,
    sourceId,
    tickDamage: DEFAULT_TICK_DAMAGE[condition],
  });
  return next;
}

export function hasCondition(
  conditions: ActiveCondition[],
  condition: ConditionName,
): boolean {
  return conditions.some((c) => c.condition === condition);
}

export function clearCondition(
  conditions: ActiveCondition[],
  condition: ConditionName,
): ActiveCondition[] {
  return conditions.filter((c) => c.condition !== condition);
}

export interface TickResult {
  conditions: ActiveCondition[];
  damage: number;
  expired: ConditionName[];
}

/**
 * Start-of-turn tick: apply ongoing damage for active conditions. Does not
 * decrement durations (that happens at end of turn).
 */
export function tickStartOfTurn(conditions: ActiveCondition[]): TickResult {
  let damage = 0;
  for (const c of conditions) {
    if (c.tickDamage && c.tickDamage > 0) {
      damage += c.tickDamage;
    }
  }
  return { conditions, damage, expired: [] };
}

/**
 * End-of-turn tick: decrement round-limited durations and expire any that reach
 * zero. Conditions with a null duration persist until cleared by a trigger.
 */
export function tickEndOfTurn(conditions: ActiveCondition[]): TickResult {
  const expired: ConditionName[] = [];
  const nextConditions: ActiveCondition[] = [];

  for (const c of conditions) {
    if (c.remainingRounds === null) {
      nextConditions.push(c);
      continue;
    }
    const remaining = c.remainingRounds - 1;
    if (remaining <= 0) {
      expired.push(c.condition);
    } else {
      nextConditions.push({ ...c, remainingRounds: remaining });
    }
  }

  return { conditions: nextConditions, damage: 0, expired };
}

/** Roll-modifier penalty imposed by a condition on general rolls (§12.7). */
export function conditionRollPenalty(conditions: ActiveCondition[]): number {
  return hasCondition(conditions, "staggered") ? -2 : 0;
}

/** Defense bonus granted by conditions like Guarded (§12.7). */
export function conditionDefenseBonus(conditions: ActiveCondition[]): number {
  return hasCondition(conditions, "guarded") ? 2 : 0;
}
