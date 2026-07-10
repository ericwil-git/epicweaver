import { describe, it, expect } from "vitest";
import type { ActiveCondition } from "@epicweaver/shared-types";
import {
  applyCondition,
  clearCondition,
  hasCondition,
  tickStartOfTurn,
  tickEndOfTurn,
  conditionRollPenalty,
  conditionAttackModifier,
  conditionDamageModifier,
  conditionDefenseBonus,
} from "./conditions.js";

describe("applyCondition", () => {
  it("adds a condition and de-duplicates by name", () => {
    let conds: ActiveCondition[] = [];
    conds = applyCondition(conds, "staggered", 1);
    conds = applyCondition(conds, "staggered", 2);
    expect(conds.filter((c) => c.condition === "staggered")).toHaveLength(1);
    expect(conds[0]!.remainingRounds).toBe(2);
  });

  it("sets default tick damage for bleeding", () => {
    const conds = applyCondition([], "bleeding", 3);
    expect(conds[0]!.tickDamage).toBe(2);
  });
});

describe("hasCondition / clearCondition", () => {
  it("detects and clears conditions", () => {
    let conds = applyCondition([], "prone", null);
    expect(hasCondition(conds, "prone")).toBe(true);
    conds = clearCondition(conds, "prone");
    expect(hasCondition(conds, "prone")).toBe(false);
  });
});

describe("tickStartOfTurn", () => {
  it("accumulates ongoing damage from bleeding", () => {
    const conds = applyCondition([], "bleeding", 2);
    const result = tickStartOfTurn(conds);
    expect(result.damage).toBe(2);
  });
});

describe("tickEndOfTurn", () => {
  it("decrements round-limited durations and expires at zero", () => {
    let conds = applyCondition([], "staggered", 1);
    const result = tickEndOfTurn(conds);
    expect(result.expired).toContain("staggered");
    expect(result.conditions).toHaveLength(0);
  });

  it("keeps null-duration conditions until cleared", () => {
    const conds = applyCondition([], "hidden", null);
    const result = tickEndOfTurn(conds);
    expect(result.expired).toHaveLength(0);
    expect(result.conditions).toHaveLength(1);
  });

  it("decrements multi-round durations without expiring", () => {
    const conds = applyCondition([], "weakened", 3);
    const result = tickEndOfTurn(conds);
    expect(result.conditions[0]!.remainingRounds).toBe(2);
    expect(result.expired).toHaveLength(0);
  });
});

describe("condition modifiers", () => {
  it("staggered imposes -2 to rolls", () => {
    const conds = applyCondition([], "staggered", 1);
    expect(conditionRollPenalty(conds)).toBe(-2);
  });

  it("guarded grants +2 Defense", () => {
    const conds = applyCondition([], "guarded", 1);
    expect(conditionDefenseBonus(conds)).toBe(2);
  });

  it("maps each condition to its combat effect", () => {
    const attack = (c: Parameters<typeof applyCondition>[1]) =>
      conditionAttackModifier(applyCondition([], c, 1));
    expect(attack("staggered")).toBe(-2);
    expect(attack("frightened")).toBe(-2);
    expect(attack("slowed")).toBe(-1);
    expect(attack("hidden")).toBe(2); // striking unseen is a boon
    expect(attack("prone")).toBe(-2);
    expect(attack("weakened")).toBe(0); // weakened hits damage, not to-hit
    expect(conditionDamageModifier(applyCondition([], "weakened", 1))).toBe(-2);
    expect(conditionDefenseBonus(applyCondition([], "prone", 1))).toBe(-2);
  });

  it("sums modifiers across stacked conditions", () => {
    let conds = applyCondition([], "staggered", 1);
    conds = applyCondition(conds, "frightened", 1);
    expect(conditionAttackModifier(conds)).toBe(-4);
  });
});
