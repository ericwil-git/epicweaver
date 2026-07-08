/**
 * Stat modifier resolution.
 *
 * The engine is always "deep": every numeric stat (attack bonus, defense,
 * damage bonus, ...) is a list of typed, sourced {@link Modifier}s. Simple
 * content supplies a plain number, which is treated as a single `untyped`
 * modifier — so existing numeric JSON keeps working unchanged.
 *
 * `resolveStat` returns both the effective total (what the rules use) and the
 * contributing parts (what the UI shows: a single number in family mode, the
 * full breakdown in expert mode). "Build deep, reveal shallow."
 */

import type { Modifier, StatValue } from "@epicweaver/shared-types";

/**
 * Normalize a {@link StatValue} into an explicit modifier list. A plain number
 * becomes one `untyped` "base" modifier so downstream code has a single shape.
 */
export function toModifiers(value: StatValue): Modifier[] {
  if (typeof value === "number") {
    return [{ source: "base", type: "untyped", value }];
  }
  return value;
}

export interface ResolvedStat {
  /** Effective total the rules act on. */
  total: number;
  /** Contributing parts, preserved for presentation. */
  parts: Modifier[];
}

/**
 * Sum a {@link StatValue} to its effective total while preserving the parts.
 * Currently every modifier stacks additively; typed-stacking rules (e.g. only
 * the highest same-type bonus applies) can be layered here later without
 * touching callers or the data model.
 */
export function resolveStat(value: StatValue): ResolvedStat {
  const parts = toModifiers(value);
  const total = parts.reduce((sum, m) => sum + m.value, 0);
  return { total, parts };
}
