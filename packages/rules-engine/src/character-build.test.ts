import { describe, expect, it } from "vitest";
import { SeededRng } from "./rng.js";
import {
  ATTRIBUTE_NAMES,
  DEFAULT_ROLL_METHOD,
  assignAttributes,
  assignByPriority,
  rollAttributePool,
  rollAttributeValue,
  type AttributeRoll,
} from "./character-build.js";

describe("character-build — attribute generation", () => {
  it("default 1d4-1 method stays within 0..3 across many seeds", () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const roll = rollAttributeValue(new SeededRng(seed));
      expect(roll.total).toBeGreaterThanOrEqual(0);
      expect(roll.total).toBeLessThanOrEqual(3);
      expect(roll.dice).toHaveLength(1);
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

  it("honors drop-lowest and preserves every die", () => {
    // 4d6 drop lowest: keep 3 dice, total 3..18.
    const roll = rollAttributeValue(new SeededRng(42), {
      expr: "4d6",
      dropLowest: 1,
    });
    expect(roll.dice).toHaveLength(4);
    expect(roll.kept).toHaveLength(3);
    expect(roll.total).toBe(roll.kept.reduce((a, b) => a + b, 0));
    expect(roll.total).toBeGreaterThanOrEqual(3);
    expect(roll.total).toBeLessThanOrEqual(18);
  });

  it("clamps to the method's min/max", () => {
    const roll = rollAttributeValue(new SeededRng(1), {
      expr: "1d20",
      max: 4,
      min: 2,
    });
    expect(roll.total).toBeGreaterThanOrEqual(2);
    expect(roll.total).toBeLessThanOrEqual(4);
  });

  const fixedRolls = (totals: number[]): AttributeRoll[] =>
    totals.map((t) => ({ dice: [t], kept: [t], modifier: 0, total: t }));

  it("assigns rolls to attributes in the given order", () => {
    const rolls = fixedRolls([3, 2, 2, 1, 1, 0]);
    const block = assignAttributes(rolls, [
      "might",
      "endurance",
      "agility",
      "insight",
      "presence",
      "intellect",
    ]);
    expect(block.might).toBe(3);
    expect(block.endurance).toBe(2);
    expect(block.intellect).toBe(0);
  });

  it("rejects an assignment that is not a permutation of the attributes", () => {
    const rolls = fixedRolls([3, 2, 2, 1, 1, 0]);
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
    const rolls = fixedRolls([1, 3, 0, 2, 1, 2]);
    // priority: might first, then endurance, then the rest.
    const block = assignByPriority(rolls, [
      "might",
      "endurance",
      "agility",
      "intellect",
      "insight",
      "presence",
    ]);
    // Highest total (3) → might, next (2) → endurance.
    expect(block.might).toBe(3);
    expect(block.endurance).toBe(2);
    // Every attribute is present exactly once.
    const values = ATTRIBUTE_NAMES.map((a) => block[a]).sort();
    expect(values).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it("exposes a sane default roll method", () => {
    expect(DEFAULT_ROLL_METHOD.expr).toBe("1d4-1");
  });
});
