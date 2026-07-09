import { describe, expect, it } from "vitest";
import type { InventoryItem } from "@epicweaver/shared-types";
import {
  equippedAttackModifiers,
  equippedDefenseModifiers,
  equippedWeaponDamage,
  primaryWeapon,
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

  describe("primary vs secondary weapons", () => {
    const primaryBlade: InventoryItem = {
      id: "warded_blade",
      name: "Warded Blade",
      quantity: 1,
      equipped: true,
      attackModifiers: [{ source: "Warded Blade", type: "item", value: 1 }],
      damage: "1d10+2",
      weaponSlot: "primary",
      range: "melee",
    };
    const secondaryBow: InventoryItem = {
      id: "watch_crossbow",
      name: "Watch Crossbow",
      quantity: 1,
      equipped: true,
      // A heavier secondary that (hypothetically) also carries a bonus; the
      // basic attack must NOT pick it up.
      attackModifiers: [{ source: "Watch Crossbow", type: "item", value: 5 }],
      damage: "1d6",
      weaponSlot: "secondary",
      range: "ranged",
    };

    it("selects the primary weapon regardless of order", () => {
      expect(primaryWeapon([armor, secondaryBow, primaryBlade])?.id).toBe(
        "warded_blade",
      );
    });

    it("takes attack modifiers from the primary weapon only", () => {
      expect(
        equippedAttackModifiers([primaryBlade, secondaryBow, armor]),
      ).toEqual([{ source: "Warded Blade", type: "item", value: 1 }]);
    });

    it("takes damage from the primary weapon, not the secondary", () => {
      expect(equippedWeaponDamage([secondaryBow, primaryBlade, armor])).toBe(
        "1d10+2",
      );
    });

    it("falls back to the first equipped weapon when nothing is tagged", () => {
      expect(primaryWeapon([armor, sword])?.id).toBe("sword");
    });
  });
});
