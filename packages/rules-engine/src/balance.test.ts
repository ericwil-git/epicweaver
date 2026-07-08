import { describe, it, expect } from "vitest";
import {
  averageHitChance,
  durability,
  calculateBalance,
  type CombatantStats,
} from "./balance.js";

describe("averageHitChance", () => {
  it("clamps between 0.05 and 0.95 (§13.1)", () => {
    expect(averageHitChance(100, 0)).toBe(0.95);
    expect(averageHitChance(-100, 30)).toBe(0.05);
  });
});

describe("durability", () => {
  it("adds 2 per point of defense over 10", () => {
    expect(durability(30, 16)).toBe(30 + 12);
  });
});

describe("calculateBalance", () => {
  const party: CombatantStats[] = [
    { hp: 30, defense: 16, attackBonus: 5, averageDamage: 8 },
    { hp: 22, defense: 14, attackBonus: 6, averageDamage: 7 },
  ];

  it("returns a difficulty band and a positive ratio", () => {
    const enemies: CombatantStats[] = [
      { hp: 12, defense: 13, attackBonus: 4, averageDamage: 5 },
      { hp: 28, defense: 12, attackBonus: 5, averageDamage: 9 },
    ];
    const result = calculateBalance(party, enemies);
    expect(result.ratio).toBeGreaterThan(0);
    expect([
      "trivial",
      "easy",
      "standard",
      "tough",
      "dangerous",
      "deadly",
    ]).toContain(result.band);
  });

  it("classifies an overwhelming enemy force as deadly", () => {
    const enemies: CombatantStats[] = Array.from({ length: 8 }, () => ({
      hp: 45,
      defense: 15,
      attackBonus: 6,
      averageDamage: 10,
    }));
    const result = calculateBalance(party, enemies);
    expect(result.band).toBe("deadly");
    expect(result.ratio).toBeGreaterThan(1.35);
  });
});
