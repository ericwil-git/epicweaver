import { describe, it, expect } from "vitest";
import { SeededRng } from "./rng.js";
import { resolveAttack, coverModifiers, combineBias } from "./combat.js";

describe("coverModifiers", () => {
  it("partial cover grants +2 Defense (§12.6)", () => {
    expect(coverModifiers("partial")).toEqual({ defenseBonus: 2, attackerBias: "none" });
  });

  it("heavy cover grants +5 Defense and attacker hindrance", () => {
    expect(coverModifiers("heavy")).toEqual({ defenseBonus: 5, attackerBias: "hindrance" });
  });
});

describe("combineBias", () => {
  it("cancels edge and hindrance", () => {
    expect(combineBias("edge", "hindrance")).toBe("none");
    expect(combineBias("edge", "none")).toBe("edge");
    expect(combineBias("hindrance", "none")).toBe("hindrance");
  });
});

describe("resolveAttack", () => {
  it("misses on a natural 1 regardless of bonus", () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const result = resolveAttack(new SeededRng(seed), {
        attackerId: "atk",
        targetId: "tgt",
        attackBonus: 20,
        damageExpr: "1d6+2",
        targetDefense: 5,
        targetHp: 20,
      });
      if (result.attackRoll.kept === 1) {
        expect(result.hit).toBe(false);
        expect(result.damageRolled).toBe(0);
        expect(result.targetHpAfter).toBe(20);
        return;
      }
    }
    throw new Error("no natural 1 found");
  });

  it("critical hit on natural 20 and deals maximized damage", () => {
    for (let seed = 0; seed < 500; seed += 1) {
      const result = resolveAttack(new SeededRng(seed), {
        attackerId: "atk",
        targetId: "tgt",
        attackBonus: 0,
        damageExpr: "1d8+4",
        targetDefense: 30,
        targetHp: 40,
      });
      if (result.attackRoll.kept === 20) {
        expect(result.hit).toBe(true);
        expect(result.critical).toBe(true);
        // Maxed 8 + 4 modifier + extra 1d8 => at least 13.
        expect(result.damageRolled).toBeGreaterThanOrEqual(13);
        return;
      }
    }
    throw new Error("no natural 20 found");
  });

  it("applies cover to effective defense", () => {
    const result = resolveAttack(new SeededRng(1), {
      attackerId: "atk",
      targetId: "tgt",
      attackBonus: 0,
      damageExpr: "1d6",
      targetDefense: 12,
      targetHp: 10,
      cover: "partial",
    });
    expect(result.targetDefense).toBe(14);
  });

  it("reduces target HP and flags defeat at 0", () => {
    // High attack bonus vs low defense and low HP to guarantee lethal hits.
    let sawDefeat = false;
    for (let seed = 0; seed < 50 && !sawDefeat; seed += 1) {
      const result = resolveAttack(new SeededRng(seed), {
        attackerId: "atk",
        targetId: "tgt",
        attackBonus: 15,
        damageExpr: "2d6+5",
        targetDefense: 8,
        targetHp: 3,
      });
      if (result.hit) {
        expect(result.targetHpAfter).toBe(0);
        expect(result.targetDefeated).toBe(true);
        sawDefeat = true;
      }
    }
    expect(sawDefeat).toBe(true);
  });

  it("applies a flat damage modifier (Weakened) on a hit, floored at 0", () => {
    // Compare the same seed with and without the −3 flat modifier on a hit.
    for (let seed = 0; seed < 500; seed += 1) {
      const base = resolveAttack(new SeededRng(seed), {
        attackerId: "atk",
        targetId: "tgt",
        attackBonus: 20,
        damageExpr: "1d6+4",
        targetDefense: 5,
        targetHp: 40,
      });
      if (base.hit && !base.critical) {
        const weak = resolveAttack(new SeededRng(seed), {
          attackerId: "atk",
          targetId: "tgt",
          attackBonus: 20,
          damageExpr: "1d6+4",
          targetDefense: 5,
          targetHp: 40,
          flatDamageModifier: -3,
        });
        expect(weak.damageRolled).toBe(Math.max(0, base.damageRolled - 3));
        return;
      }
    }
    throw new Error("no non-crit hit found");
  });
});
