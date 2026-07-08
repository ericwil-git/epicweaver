/**
 * Hero basic-attack derivation (§8.5).
 *
 * The hero's attack bonus is the deep model: a list of typed, sourced
 * {@link Modifier}s rather than a bare number. Today it is composed from
 * proficiency + the best offensive attribute; once inventory items carry attack
 * data they append `item` modifiers here (e.g. a +3 magic dagger). The engine
 * resolves the list to a total via `resolveStat`; expert presentation can show
 * the parts.
 */

import type { AttributeBlock, Modifier } from "@epicweaver/shared-types";

/** Flat proficiency baseline every hero's basic attack starts from. */
const BASE_PROFICIENCY = 3;

/** The attribute driving a hero's basic attack: best of might/agility/intellect. */
export function offenseAttribute(attrs: AttributeBlock): {
  name: string;
  value: number;
} {
  const candidates: Array<[string, number]> = [
    ["Might", attrs.might ?? 0],
    ["Agility", attrs.agility ?? 0],
    ["Intellect", attrs.intellect ?? 0],
  ];
  candidates.sort((a, b) => b[1] - a[1]);
  const [name, value] = candidates[0]!;
  return { name, value };
}

/** Typed modifier list for a hero's basic attack bonus (deep model, §8.5). */
export function heroAttackBonus(attrs: AttributeBlock): Modifier[] {
  const offense = offenseAttribute(attrs);
  const mods: Modifier[] = [
    { source: "Proficiency", type: "proficiency", value: BASE_PROFICIENCY },
  ];
  if (offense.value !== 0) {
    mods.push({ source: offense.name, type: "ability", value: offense.value });
  }
  // Weapon/armor items append `item` modifiers here once inventory carries
  // attack data — no caller change required (StatValue stays a Modifier[]).
  return mods;
}

/** Damage expression for a hero's basic attack, scaled by their offense. */
export function heroDamageExpr(attrs: AttributeBlock): string {
  const offense = offenseAttribute(attrs).value;
  return `1d8+${Math.max(1, offense - 1)}`;
}
