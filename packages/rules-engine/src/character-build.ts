/**
 * Character build — the crunchy engine behind the guided creation flow.
 *
 * "Build deep, reveal shallow": every step here computes the FULL result (real
 * dice, every die preserved), while the guided/family UI merely curates which
 * of these choices it surfaces or auto-resolves. This module owns Step 1 of
 * creation: attribute generation ("roll your attributes").
 *
 * EpicWeaver attributes live on a compact scale (roughly 0–4; a starting hero's
 * six attributes sum to ≈9). The roll METHOD is a tunable knob, not baked-in
 * balance — the default matches that scale, but a campaign can hand in another.
 */

import type { AttributeBlock, AttributeName } from "@epicweaver/shared-types";
import { parseDiceExpr } from "./dice.js";
import type { Rng } from "./rng.js";

/** The six attributes, in canonical order. */
export const ATTRIBUTE_NAMES: readonly AttributeName[] = [
  "might",
  "agility",
  "endurance",
  "intellect",
  "insight",
  "presence",
];

/** How a single attribute value is rolled. */
export interface RollMethod {
  /**
   * Dice rolled per attribute, e.g. "1d4-1" or "4d6". Any modifier in the
   * expression is applied to the kept sum.
   */
  expr: string;
  /** Drop this many of the lowest dice before summing (e.g. 1 → 4d6-drop-lowest). */
  dropLowest?: number;
  /** Clamp the final value to this inclusive minimum. */
  min?: number;
  /** Clamp the final value to this inclusive maximum. */
  max?: number;
}

/**
 * Default generation for EpicWeaver's compact scale: 1d4-1 per attribute →
 * a flat 0–3 (avg 1.5), so six attributes sum to ≈9 like the starter
 * archetypes. Tune per campaign rather than editing balance in code.
 */
export const DEFAULT_ROLL_METHOD: RollMethod = {
  expr: "1d4-1",
  min: 0,
  max: 3,
};

/** One rolled attribute value, with every die preserved for the reveal. */
export interface AttributeRoll {
  /** Every die rolled, in roll order. */
  dice: number[];
  /** The dice kept after dropping the lowest, ascending. */
  kept: number[];
  /** The flat modifier from the dice expression. */
  modifier: number;
  /** The final, clamped attribute value. */
  total: number;
}

/** Roll a single attribute value using `method`. */
export function rollAttributeValue(
  rng: Rng,
  method: RollMethod = DEFAULT_ROLL_METHOD,
): AttributeRoll {
  const { count, faces, modifier } = parseDiceExpr(method.expr);
  const dice: number[] = [];
  for (let i = 0; i < count; i += 1) dice.push(rng.int(1, faces));

  const dropLowest = Math.min(method.dropLowest ?? 0, Math.max(0, count - 1));
  const kept = [...dice].sort((a, b) => a - b).slice(dropLowest);

  let total = kept.reduce((a, b) => a + b, 0) + modifier;
  if (method.min != null) total = Math.max(method.min, total);
  if (method.max != null) total = Math.min(method.max, total);

  return { dice, kept, modifier, total };
}

/** Roll one value per attribute (six rolls) — the pool a player then assigns. */
export function rollAttributePool(
  rng: Rng,
  method: RollMethod = DEFAULT_ROLL_METHOD,
): AttributeRoll[] {
  return ATTRIBUTE_NAMES.map(() => rollAttributeValue(rng, method));
}

function assertPermutation(order: readonly AttributeName[]): void {
  if (order.length !== ATTRIBUTE_NAMES.length) {
    throw new Error(
      `Attribute order must list all ${ATTRIBUTE_NAMES.length} attributes`,
    );
  }
  const seen = new Set(order);
  if (
    seen.size !== ATTRIBUTE_NAMES.length ||
    !ATTRIBUTE_NAMES.every((a) => seen.has(a))
  ) {
    throw new Error("Attribute order must be a permutation of the attributes");
  }
}

/**
 * Manual assignment (crunchy): the player pairs each rolled value with an
 * attribute. `order[i]` receives `rolls[i]`.
 */
export function assignAttributes(
  rolls: AttributeRoll[],
  order: readonly AttributeName[],
): AttributeBlock {
  if (rolls.length !== ATTRIBUTE_NAMES.length) {
    throw new Error(`Expected ${ATTRIBUTE_NAMES.length} rolls`);
  }
  assertPermutation(order);
  const block = {} as AttributeBlock;
  order.forEach((attr, i) => {
    block[attr] = rolls[i]!.total;
  });
  return block;
}

/**
 * Guided assignment (the automation layer): highest rolls flow to the earliest
 * attributes in `priority` (an archetype's stat priorities), so a curated flow
 * can place a rolled pool with no player fiddling.
 */
export function assignByPriority(
  rolls: AttributeRoll[],
  priority: readonly AttributeName[],
): AttributeBlock {
  if (rolls.length !== ATTRIBUTE_NAMES.length) {
    throw new Error(`Expected ${ATTRIBUTE_NAMES.length} rolls`);
  }
  assertPermutation(priority);
  const totalsDesc = [...rolls]
    .sort((a, b) => b.total - a.total)
    .map((r) => r.total);
  const block = {} as AttributeBlock;
  priority.forEach((attr, i) => {
    block[attr] = totalsDesc[i]!;
  });
  return block;
}
