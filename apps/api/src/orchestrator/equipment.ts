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

/** A weapon is anything that declares a slot or a damage expression. */
const isWeapon = (i: InventoryItem): boolean =>
  Boolean(i.weaponSlot) || Boolean(i.damage);

/**
 * The character's primary armament: the equipped item tagged
 * `weaponSlot: "primary"`, falling back to the first equipped weapon when
 * nothing is tagged (legacy single-weapon gear). This is what the basic
 * tap-to-attack uses — the secondary weapon is only ever wielded via an
 * explicit "use" action, so its modifiers never double-count here.
 */
export function primaryWeapon(
  inventory: InventoryItem[] | undefined,
): InventoryItem | null {
  const equipped = equippedItems(inventory);
  return (
    equipped.find((i) => i.weaponSlot === "primary") ??
    equipped.find(isWeapon) ??
    null
  );
}

/** Attack-bonus modifiers from the primary weapon only (never the secondary). */
export function equippedAttackModifiers(
  inventory: InventoryItem[] | undefined,
): Modifier[] {
  return primaryWeapon(inventory)?.attackModifiers ?? [];
}

/** Defense modifiers from all equipped items (armor / shields). */
export function equippedDefenseModifiers(
  inventory: InventoryItem[] | undefined,
): Modifier[] {
  return equippedItems(inventory).flatMap((i) => i.defenseModifiers ?? []);
}

/**
 * Damage expression from the primary weapon, or null to fall back to the hero's
 * attribute-derived basic damage.
 */
export function equippedWeaponDamage(
  inventory: InventoryItem[] | undefined,
): string | null {
  return primaryWeapon(inventory)?.damage ?? null;
}

/**
 * Whether the primary armament strikes at range or in melee. Drives tactical
 * reach: melee weapons must be adjacent, ranged weapons reach across the grid.
 * Defaults to melee when nothing is equipped or the flag is absent.
 */
export function equippedWeaponRange(
  inventory: InventoryItem[] | undefined,
): "melee" | "ranged" {
  return primaryWeapon(inventory)?.range ?? "melee";
}
