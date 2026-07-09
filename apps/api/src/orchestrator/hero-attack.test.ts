import { describe, expect, it } from "vitest";
import type { AttributeBlock } from "@epicweaver/shared-types";
import { resolveStat } from "@epicweaver/rules-engine";
import {
  heroAttackBonus,
  heroDamageExpr,
  offenseAttribute,
} from "./hero-attack.js";

function attrs(partial: Partial<AttributeBlock>): AttributeBlock {
  return {
    might: 10,
    agility: 10,
    endurance: 10,
    intellect: 10,
    insight: 10,
    presence: 10,
    ...partial,
  };
}

describe("hero-attack", () => {
  it("picks the best offensive attribute (raw 3–18 score)", () => {
    expect(
      offenseAttribute(attrs({ might: 14, agility: 18, intellect: 12 })),
    ).toEqual({
      name: "Agility",
      value: 18,
    });
  });

  it("builds a typed modifier list (proficiency + ability modifier)", () => {
    // Might 14 → +2 ability modifier.
    const mods = heroAttackBonus(attrs({ might: 14 }));
    expect(mods).toEqual([
      { source: "Proficiency", type: "proficiency", value: 3 },
      { source: "Might", type: "ability", value: 2 },
    ]);
  });

  it("resolves proficiency + the offense ability modifier", () => {
    // Intellect 18 → +4 modifier; 3 + 4 = 7.
    const mods = heroAttackBonus(attrs({ intellect: 18 }));
    expect(resolveStat(mods).total).toBe(7);
  });

  it("omits a zero ability contribution but keeps proficiency", () => {
    // All 10s → +0 modifier, so only proficiency remains.
    const mods = heroAttackBonus(attrs({}));
    expect(mods).toEqual([
      { source: "Proficiency", type: "proficiency", value: 3 },
    ]);
    expect(resolveStat(mods).total).toBe(3);
  });

  it("derives damage from the offense modifier (1d8 + max(1, mod))", () => {
    expect(heroDamageExpr(attrs({ might: 18 }))).toBe("1d8+4"); // +4 mod
    expect(heroDamageExpr(attrs({}))).toBe("1d8+1"); // +0 mod → floor at 1
  });
});
