/**
 * Ability picks — the crunchy engine behind the "select spells / abilities" step.
 *
 * "Build deep, reveal shallow": the engine is one generic pick-N-from-a-list
 * validator; the guided/family UI decides how to label and present each group
 * (a caster's group is shown as "Spells", a martial's as "Techniques"). Every
 * option is a full ability, so the same rules apply to both.
 *
 * This module owns creation Step: ability/spell selection. It does not persist
 * anything — the draft state machine wires archetype + picks into a character.
 */

import type { AbilityChoiceGroup, AbilityDef, Archetype } from "@epicweaver/shared-types";

/** Selections keyed by choice-group id → the chosen option ids. */
export type AbilitySelections = Record<string, string[]>;

/**
 * Validate one group's selection and return the chosen abilities in the group's
 * option order. Throws if the count is wrong, an id is unknown, or an option is
 * picked twice.
 */
export function validateAbilityPick(
  group: AbilityChoiceGroup,
  selectedIds: readonly string[],
): AbilityDef[] {
  const unique = new Set(selectedIds);
  if (unique.size !== selectedIds.length) {
    throw new Error(`Group "${group.id}" has duplicate selections`);
  }
  if (selectedIds.length !== group.pick) {
    throw new Error(
      `Group "${group.id}" requires exactly ${group.pick} pick(s), got ${selectedIds.length}`,
    );
  }
  const byId = new Map(group.options.map((o) => [o.id, o]));
  for (const id of selectedIds) {
    if (!byId.has(id)) {
      throw new Error(`Group "${group.id}" has no option "${id}"`);
    }
  }
  // Preserve the authored option order for a stable, curated result.
  return group.options.filter((o) => unique.has(o.id));
}

/**
 * The guided/family default: take the first `pick` options in authored order.
 * Content authors list the most broadly useful options first, so this yields a
 * sensible no-fiddle loadout.
 */
export function autoPickAbilities(group: AbilityChoiceGroup): AbilityDef[] {
  const n = Math.max(0, Math.min(group.pick, group.options.length));
  return group.options.slice(0, n);
}

/**
 * Resolve every choice group against a selection map. When a group is missing
 * from `selections`, it is auto-picked (guided fallback). Returns the flattened
 * chosen abilities across all groups, in group then option order.
 */
export function resolveAbilityChoices(
  groups: readonly AbilityChoiceGroup[],
  selections: AbilitySelections = {},
): AbilityDef[] {
  const chosen: AbilityDef[] = [];
  for (const group of groups) {
    const picked =
      group.id in selections
        ? validateAbilityPick(group, selections[group.id]!)
        : autoPickAbilities(group);
    chosen.push(...picked);
  }
  return chosen;
}

/**
 * The final ability list for a built character: the archetype's fixed signature
 * abilities followed by the chosen options, de-duplicated by id (signatures win).
 * This is what the draft state machine hands to the character sheet.
 */
export function grantedAbilities(
  archetype: Pick<Archetype, "abilities" | "abilityChoices">,
  selections: AbilitySelections = {},
): AbilityDef[] {
  const result: AbilityDef[] = [...archetype.abilities];
  const seen = new Set(result.map((a) => a.id));
  for (const ability of resolveAbilityChoices(archetype.abilityChoices ?? [], selections)) {
    if (!seen.has(ability.id)) {
      seen.add(ability.id);
      result.push(ability);
    }
  }
  return result;
}
