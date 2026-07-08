/**
 * Equipment contribution to combat stats (§8.5).
 *
 * Equipped items feed the deep model: a weapon adds `item` modifiers to the
 * wielder's attack bonus (and may override the damage expression); armor/shields
 * add `item` modifiers to defense. Only items marked `equipped` count, so
 * carrying gear in a pack changes nothing until it's worn/wielded.
 */

import type { InventoryItem, Modifier } from "@epicweaver/shared-types";

const equippedItems = (inventory: InventoryItem[] | undefined): InventoryItem[] =>
  (inventory ?? []).filter((i) => i.equipped);

/** Attack-bonus modifiers from all equipped items (weapons). */
export function equippedAttackModifiers(
  inventory: InventoryItem[] | undefined,
): Modifier[] {
  return equippedItems(inventory).flatMap((i) => i.attackModifiers ?? []);
}

/** Defense modifiers from all equipped items (armor / shields). */
export function equippedDefenseModifiers(
  inventory: InventoryItem[] | undefined,
): Modifier[] {
  return equippedItems(inventory).flatMap((i) => i.defenseModifiers ?? []);
}

/**
 * Damage expression from the first equipped weapon that declares one, or null
 * to fall back to the hero's attribute-derived basic damage.
 */
export function equippedWeaponDamage(
  inventory: InventoryItem[] | undefined,
): string | null {
  const weapon = equippedItems(inventory).find((i) => i.damage);
  return weapon?.damage ?? null;
}
