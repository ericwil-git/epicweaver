import { describe, expect, it } from "vitest";
import type { Rng } from "./rng.js";
import { resolveAttack } from "./combat.js";

/** Deterministic RNG: forces a fixed d20 and treats every other die as its min. */
function fixedRng(d20: number): Rng {
  return {
    next: () => 0,
    int: (min: number, max: number) => (min === 1 && max === 20 ? d20 : min),
  };
}

describe("resolveAttack damageMultiplier (enemy scaling)", () => {
  const base = {
    attackerId: "a",
    targetId: "b",
    attackBonus: 0,
    damageExpr: "1d1+9", // always rolls 10 on a non-crit hit
    targetDefense: 10,
    targetHp: 20,
  };

  it("deals full damage with no multiplier (default 1)", () => {
    const res = resolveAttack(fixedRng(15), base);
    expect(res.hit).toBe(true);
    expect(res.critical).toBe(false);
    expect(res.damageRolled).toBe(10);
    expect(res.targetHpAfter).toBe(10);
  });

  it("scales damage down for a gentler (family) profile", () => {
    const res = resolveAttack(fixedRng(15), { ...base, damageMultiplier: 0.75 });
    expect(res.damageRolled).toBe(8); // round(10 * 0.75)
    expect(res.targetHpAfter).toBe(12);
  });

  it("scales damage up for a tougher profile", () => {
    const res = resolveAttack(fixedRng(15), { ...base, damageMultiplier: 1.5 });
    expect(res.damageRolled).toBe(15);
    expect(res.targetHpAfter).toBe(5);
  });

  it("never scales a miss into damage", () => {
    // d20 = 1 is an auto-miss regardless of bonuses.
    const res = resolveAttack(fixedRng(1), { ...base, damageMultiplier: 2 });
    expect(res.hit).toBe(false);
    expect(res.damageRolled).toBe(0);
  });
});
