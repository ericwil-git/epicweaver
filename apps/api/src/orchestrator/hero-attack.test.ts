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
    might: 0,
    agility: 0,
    endurance: 0,
    intellect: 0,
    insight: 0,
    presence: 0,
    ...partial,
  };
}

describe("hero-attack", () => {
  it("picks the best offensive attribute", () => {
    expect(offenseAttribute(attrs({ might: 2, agility: 4, intellect: 1 }))).toEqual({
      name: "Agility",
      value: 4,
    });
  });

  it("builds a typed modifier list (proficiency + ability)", () => {
    const mods = heroAttackBonus(attrs({ might: 2 }));
    expect(mods).toEqual([
      { source: "Proficiency", type: "proficiency", value: 3 },
      { source: "Might", type: "ability", value: 2 },
    ]);
  });

  it("resolves to the same total as the prior 3 + offense formula", () => {
    const mods = heroAttackBonus(attrs({ intellect: 4 }));
    expect(resolveStat(mods).total).toBe(7); // 3 proficiency + 4 intellect
  });

  it("omits a zero ability contribution but keeps proficiency", () => {
    const mods = heroAttackBonus(attrs({}));
    expect(mods).toEqual([
      { source: "Proficiency", type: "proficiency", value: 3 },
    ]);
    expect(resolveStat(mods).total).toBe(3);
  });

  it("derives damage from offense (1d8 + max(1, offense-1))", () => {
    expect(heroDamageExpr(attrs({ might: 4 }))).toBe("1d8+3");
    expect(heroDamageExpr(attrs({}))).toBe("1d8+1");
  });
});
