/**
 * Tier-based creature stat table (a "monster building table", §8.5).
 *
 * A single `tier` number yields a baseline stat block, so a whole campaign can
 * be buffed or nerfed by shifting one number — no per-creature edits. Specific
 * templates always override these baselines (explicit stats win); the table is
 * the gentle default and an authoring aid. Tuned soft: HP grows steadily,
 * defense/attack grow slowly (bounded-accuracy style) so numbers stay readable.
 */

/** Baseline stats derived from a creature threat tier. */
export interface CreatureTierStats {
  baseHp: number;
  defense: number;
  movement: number;
  attackBonus: number;
  /** Damage dice expression, e.g. "1d6+2". */
  damage: string;
}

/** Lowest and highest supported tiers; inputs are clamped to this range. */
export const MIN_CREATURE_TIER = 0;
export const MAX_CREATURE_TIER = 12;

/** Derive a baseline stat block for a creature threat tier. */
export function creatureStatsForTier(tier: number): CreatureTierStats {
  const t = Math.max(MIN_CREATURE_TIER, Math.min(MAX_CREATURE_TIER, Math.round(tier)));
  return {
    baseHp: 8 + 6 * t,
    defense: 11 + t,
    movement: 6,
    attackBonus: 2 + t,
    damage: t === 0 ? "1d6" : `1d6+${t}`,
  };
}
