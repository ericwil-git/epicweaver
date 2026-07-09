import { describe, expect, it } from "vitest";
import { SeededRng } from "./rng.js";
import {
  ATTRIBUTE_NAMES,
  DEFAULT_ROLL_METHOD,
  MAX_ABILITY_SCORE,
  MIN_ABILITY_SCORE,
  ROLL_METHODS,
  abilityModifier,
  applyAncestry,
  assignAttributes,
  assignByPriority,
  rollAttributePool,
  rollAttributeValue,
  type AttributeRoll,
} from "./character-build.js";

describe("character-build — attribute generation (3–18 scores)", () => {
  it("every method stays within 3..18 across many seeds", () => {
    for (const method of Object.values(ROLL_METHODS)) {
      for (let seed = 0; seed < 300; seed += 1) {
        const roll = rollAttributeValue(new SeededRng(seed), method);
        expect(roll.total).toBeGreaterThanOrEqual(MIN_ABILITY_SCORE);
        expect(roll.total).toBeLessThanOrEqual(MAX_ABILITY_SCORE);
      }
    }
  });

  it("is deterministic for the same seed", () => {
    const a = rollAttributePool(new SeededRng(123));
    const b = rollAttributePool(new SeededRng(123));
    expect(a.map((r) => r.total)).toEqual(b.map((r) => r.total));
  });

  it("rolls one value per attribute", () => {
    const pool = rollAttributePool(new SeededRng(7));
    expect(pool).toHaveLength(ATTRIBUTE_NAMES.length);
  });

  it("3d6 straight keeps three dice and totals them (3..18)", () => {
    const roll = rollAttributeValue(new SeededRng(42), ROLL_METHODS.classic_3d6);
    expect(roll.dice).toHaveLength(3);
    expect(roll.kept).toHaveLength(3);
    expect(roll.total).toBe(roll.kept.reduce((a, b) => a + b, 0));
  });

  it("4d6-drop-lowest rolls four, keeps the best three", () => {
    const roll = rollAttributeValue(
      new SeededRng(42),
      ROLL_METHODS.standard_4d6,
    );
    expect(roll.dice).toHaveLength(4);
    expect(roll.kept).toHaveLength(3);
    // Kept are the three highest of the four.
    const highestThree = [...roll.dice].sort((a, b) => a - b).slice(1);
    expect(roll.kept).toEqual(highestThree);
  });

  it("reroll-1s method never keeps a 1", () => {
    for (let seed = 0; seed < 300; seed += 1) {
      const roll = rollAttributeValue(
        new SeededRng(seed),
        ROLL_METHODS.heroic_4d6_reroll1s,
      );
      expect(roll.dice.every((d) => d >= 2)).toBe(true);
    }
  });

  it("legendary 2d6+6 lands every attribute in 8..18", () => {
    for (let seed = 0; seed < 300; seed += 1) {
      const roll = rollAttributeValue(
        new SeededRng(seed),
        ROLL_METHODS.legendary_2d6_plus6,
      );
      expect(roll.bonus).toBe(6);
      expect(roll.total).toBeGreaterThanOrEqual(8);
      expect(roll.total).toBeLessThanOrEqual(18);
    }
  });

  const fixedRolls = (totals: number[]): AttributeRoll[] =>
    totals.map((t) => ({ dice: [t], kept: [t], bonus: 0, total: t }));

  it("assigns rolls to attributes in the given order", () => {
    const rolls = fixedRolls([16, 14, 13, 10, 9, 8]);
    const block = assignAttributes(rolls, [
      "might",
      "endurance",
      "agility",
      "insight",
      "presence",
      "intellect",
    ]);
    expect(block.might).toBe(16);
    expect(block.endurance).toBe(14);
    expect(block.intellect).toBe(8);
  });

  it("rejects an assignment that is not a permutation of the attributes", () => {
    const rolls = fixedRolls([16, 14, 13, 10, 9, 8]);
    expect(() =>
      assignAttributes(rolls, [
        "might",
        "might", // duplicate
        "agility",
        "insight",
        "presence",
        "intellect",
      ]),
    ).toThrow();
  });

  it("auto-assigns the highest rolls to the earliest priorities", () => {
    const rolls = fixedRolls([10, 17, 8, 14, 9, 13]);
    const block = assignByPriority(rolls, [
      "might",
      "endurance",
      "agility",
      "intellect",
      "insight",
      "presence",
    ]);
    expect(block.might).toBe(17);
    expect(block.endurance).toBe(14);
    const values = ATTRIBUTE_NAMES.map((a) => block[a]).sort((x, y) => x - y);
    expect(values).toEqual([8, 9, 10, 13, 14, 17]);
  });

  it("maps 3–18 scores to AD&D-style modifiers", () => {
    expect(abilityModifier(3)).toBe(-4);
    expect(abilityModifier(10)).toBe(0);
    expect(abilityModifier(11)).toBe(0);
    expect(abilityModifier(14)).toBe(2);
    expect(abilityModifier(18)).toBe(4);
  });

  it("defaults to 4d6-drop-lowest", () => {
    expect(DEFAULT_ROLL_METHOD.id).toBe("standard_4d6");
  });

  it("applies ancestry adjustments and clamps to 3..18", () => {
    const base = {
      might: 12,
      agility: 10,
      endurance: 18,
      intellect: 14,
      insight: 10,
      presence: 3,
    };
    const adjusted = applyAncestry(base, {
      might: 2, // 12 -> 14
      endurance: 2, // 18 -> stays 18 (clamped)
      presence: -2, // 3 -> stays 3 (clamped at floor)
      insight: -1, // 10 -> 9
    });
    expect(adjusted.might).toBe(14);
    expect(adjusted.endurance).toBe(MAX_ABILITY_SCORE);
    expect(adjusted.presence).toBe(MIN_ABILITY_SCORE);
    expect(adjusted.insight).toBe(9);
    // Untouched attributes are unchanged.
    expect(adjusted.agility).toBe(10);
    expect(adjusted.intellect).toBe(14);
  });

  it("ancestry with no modifiers leaves scores untouched", () => {
    const base = {
      might: 11,
      agility: 12,
      endurance: 13,
      intellect: 9,
      insight: 10,
      presence: 8,
    };
    expect(applyAncestry(base, {})).toEqual(base);
  });
});
