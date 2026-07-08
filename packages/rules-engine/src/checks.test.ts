import { describe, it, expect } from "vitest";
import type { AttributeBlock } from "@epicweaver/shared-types";
import { SeededRng } from "./rng.js";
import { resolveCheck, isSuccess } from "./checks.js";

const ATTRS: AttributeBlock = {
  might: 3,
  agility: 1,
  endurance: 3,
  intellect: 0,
  insight: 1,
  presence: 1,
};

describe("resolveCheck", () => {
  it("meets-or-beats the difficulty target", () => {
    // Search a seed that yields a plain success (not crit) against routine DT.
    let found = false;
    for (let seed = 0; seed < 300; seed += 1) {
      const result = resolveCheck(new SeededRng(seed), {
        actorId: "a1",
        attributes: ATTRS,
        attribute: "might",
        difficulty: "routine",
      });
      if (result.roll.kept > 1 && result.roll.kept < 20) {
        const expected = result.total >= result.difficultyTarget ? "success" : "failure";
        expect(result.outcome).toBe(expected);
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  });

  it("natural 20 is always a critical success", () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const result = resolveCheck(new SeededRng(seed), {
        actorId: "a1",
        attributes: ATTRS,
        attribute: "intellect",
        difficulty: "legendary",
      });
      if (result.roll.kept === 20) {
        expect(result.outcome).toBe("critical_success");
        expect(isSuccess(result.outcome)).toBe(true);
        return;
      }
    }
    throw new Error("no natural 20 found in seed range");
  });

  it("natural 1 is always a critical failure", () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const result = resolveCheck(new SeededRng(seed), {
        actorId: "a1",
        attributes: ATTRS,
        attribute: "might",
        difficulty: "easy",
      });
      if (result.roll.kept === 1) {
        expect(result.outcome).toBe("critical_failure");
        expect(isSuccess(result.outcome)).toBe(false);
        return;
      }
    }
    throw new Error("no natural 1 found in seed range");
  });

  it("adds attribute and skill bonuses to the total", () => {
    const result = resolveCheck(new SeededRng(11), {
      actorId: "a1",
      attributes: ATTRS,
      attribute: "might",
      skill: "athletics",
      skillTier: "expert",
      difficulty: "tough",
    });
    expect(result.attributeBonus).toBe(3);
    expect(result.skillBonus).toBe(4);
    expect(result.total).toBe(result.roll.kept + 3 + 4);
    expect(result.difficultyTarget).toBe(14);
  });
});
