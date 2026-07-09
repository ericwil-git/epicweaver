/**
 * Character build — the crunchy engine behind the guided creation flow.
 *
 * "Build deep, reveal shallow": every step computes the FULL result (real dice,
 * every die preserved); the guided/family UI merely curates which choices it
 * surfaces or auto-resolves. This module owns Step 1: attribute generation.
 *
 * Abilities are old-school 3–18 scores. The rules never act on the raw score —
 * they act on its derived MODIFIER (`abilityModifier`), AD&D-style. The score is
 * the deep truth; the modifier is what combat/checks consume.
 *
 * The rolling step offers a MENU of classic methods (grim 3d6 straight up to
 * larger-than-life). Methods are data, not code — add or tune freely.
 */

import type { AttributeBlock, AttributeName } from "@epicweaver/shared-types";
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

/** Ability scores are the classic 3–18 range. */
export const MIN_ABILITY_SCORE = 3;
export const MAX_ABILITY_SCORE = 18;

/**
 * A 3–18 ability score → its rules modifier (what to-hit, damage, defense and
 * checks actually use). 10/11 = +0, 18 = +4, 3 = -4. Linear and predictable;
 * swap in an AD&D-style non-linear table here later if desired.
 */
export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** A rolling method offered in the creation flow. Data, not code. */
export interface RollMethod {
  id: string;
  label: string;
  description: string;
  /** Dice rolled per attribute. */
  count: number;
  /** Faces per die. */
  faces: number;
  /** Drop this many of the lowest dice before summing (e.g. 1 → best 3 of 4). */
  dropLowest?: number;
  /** Reroll any die at or below this value before dropping (e.g. reroll 1s). */
  rerollAtOrBelow?: number;
  /** Flat bonus added to each attribute after summing (e.g. +6 for a heroic floor). */
  bonus?: number;
  /**
   * true → the player assigns rolled values to attributes; false → values are
   * taken straight down the line in canonical order (grim, old-school).
   */
  assignable: boolean;
}

/** The old-school menu, from grim to larger-than-life. */
export const ROLL_METHODS: Record<string, RollMethod> = {
  classic_3d6: {
    id: "classic_3d6",
    label: "Classic — 3d6 straight",
    description:
      "Roll 3d6 for each attribute in order. Grim and honest; no swapping. Scores 3–18.",
    count: 3,
    faces: 6,
    assignable: false,
  },
  standard_4d6: {
    id: "standard_4d6",
    label: "Standard — 4d6, drop the lowest",
    description:
      "Roll 4d6 and keep the best three, then assign the results as you like. Scores 3–18.",
    count: 4,
    faces: 6,
    dropLowest: 1,
    assignable: true,
  },
  heroic_4d6_reroll1s: {
    id: "heroic_4d6_reroll1s",
    label: "Heroic — 4d6, reroll 1s, drop the lowest",
    description:
      "Reroll any 1s, keep the best three — beefier heroes. Assign as you like. Scores 3–18.",
    count: 4,
    faces: 6,
    dropLowest: 1,
    rerollAtOrBelow: 1,
    assignable: true,
  },
  legendary_2d6_plus6: {
    id: "legendary_2d6_plus6",
    label: "Legendary — 2d6 + 6",
    description:
      "Every attribute lands 8–18: larger-than-life from the first scene. Assign as you like.",
    count: 2,
    faces: 6,
    bonus: 6,
    assignable: true,
  },
};

/** Default: the familiar 4d6-drop-lowest. */
export const DEFAULT_ROLL_METHOD: RollMethod = ROLL_METHODS.standard_4d6!;

/** One rolled attribute value, with every die preserved for the reveal. */
export interface AttributeRoll {
  /** Every die kept for the roll (after any rerolls), in roll order. */
  dice: number[];
  /** The dice kept after dropping the lowest, ascending. */
  kept: number[];
  /** The flat method bonus added. */
  bonus: number;
  /** The final ability score, clamped to 3–18. */
  total: number;
}

/** Roll a single attribute value using `method`. */
export function rollAttributeValue(
  rng: Rng,
  method: RollMethod = DEFAULT_ROLL_METHOD,
): AttributeRoll {
  const dice: number[] = [];
  for (let i = 0; i < method.count; i += 1) {
    let d = rng.int(1, method.faces);
    if (method.rerollAtOrBelow != null) {
      let guard = 0;
      while (d <= method.rerollAtOrBelow && guard < 100) {
        d = rng.int(1, method.faces);
        guard += 1;
      }
    }
    dice.push(d);
  }

  const dropLowest = Math.min(
    method.dropLowest ?? 0,
    Math.max(0, method.count - 1),
  );
  const kept = [...dice].sort((a, b) => a - b).slice(dropLowest);
  const bonus = method.bonus ?? 0;

  let total = kept.reduce((a, b) => a + b, 0) + bonus;
  total = Math.max(MIN_ABILITY_SCORE, Math.min(MAX_ABILITY_SCORE, total));

  return { dice, kept, bonus, total };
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

/**
 * Apply a lineage's ability adjustments to already-assigned scores (Step:
 * ancestry). Each per-attribute delta is added and the result clamped to the
 * 3–18 band. Content-agnostic: callers pass the ancestry's `attributeModifiers`.
 */
export function applyAncestry(
  scores: AttributeBlock,
  modifiers: Partial<Record<AttributeName, number>>,
): AttributeBlock {
  const block = {} as AttributeBlock;
  for (const attr of ATTRIBUTE_NAMES) {
    const raw = (scores[attr] ?? 10) + (modifiers[attr] ?? 0);
    block[attr] = Math.max(
      MIN_ABILITY_SCORE,
      Math.min(MAX_ABILITY_SCORE, raw),
    );
  }
  return block;
}
