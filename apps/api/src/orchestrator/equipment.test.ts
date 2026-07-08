import { describe, expect, it } from "vitest";
import type { InventoryItem } from "@epicweaver/shared-types";
import {
  equippedAttackModifiers,
  equippedDefenseModifiers,
  equippedWeaponDamage,
} from "./equipment.js";

const sword: InventoryItem = {
  id: "sword",
  name: "Iron Sword",
  quantity: 1,
  equipped: true,
  attackModifiers: [{ source: "Iron Sword", type: "item", value: 1 }],
  damage: "1d8+1",
};

const armor: InventoryItem = {
  id: "armor",
  name: "Leather Armor",
  quantity: 1,
  equipped: true,
  defenseModifiers: [{ source: "Leather Armor", type: "item", value: 2 }],
};

const stowedDagger: InventoryItem = {
  id: "dagger",
  name: "Spare Dagger",
  quantity: 1,
  equipped: false,
  attackModifiers: [{ source: "Spare Dagger", type: "item", value: 3 }],
  damage: "1d4",
};

describe("equipment", () => {
  it("collects attack modifiers only from equipped items", () => {
    expect(equippedAttackModifiers([sword, armor, stowedDagger])).toEqual([
      { source: "Iron Sword", type: "item", value: 1 },
    ]);
  });

  it("collects defense modifiers only from equipped items", () => {
    expect(equippedDefenseModifiers([sword, armor])).toEqual([
      { source: "Leather Armor", type: "item", value: 2 },
    ]);
  });

  it("uses the first equipped weapon's damage, ignoring stowed gear", () => {
    expect(equippedWeaponDamage([armor, sword, stowedDagger])).toBe("1d8+1");
  });

  it("returns null damage when no equipped weapon declares one", () => {
    expect(equippedWeaponDamage([armor, stowedDagger])).toBeNull();
  });

  it("treats empty/undefined inventory as no equipment", () => {
    expect(equippedAttackModifiers(undefined)).toEqual([]);
    expect(equippedDefenseModifiers([])).toEqual([]);
    expect(equippedWeaponDamage(undefined)).toBeNull();
  });
});
