import { describe, expect, it } from "vitest";
import {
  MAX_CREATURE_TIER,
  MIN_CREATURE_TIER,
  creatureStatsForTier,
} from "./creature-tiers.js";

describe("creatureStatsForTier", () => {
  it("derives a gentle tier-0 baseline", () => {
    expect(creatureStatsForTier(0)).toEqual({
      baseHp: 8,
      defense: 11,
      movement: 6,
      attackBonus: 2,
      damage: "1d6",
    });
  });

  it("scales HP faster than defense/attack (bounded accuracy)", () => {
    const t1 = creatureStatsForTier(1);
    const t3 = creatureStatsForTier(3);
    expect(t1.baseHp).toBe(14);
    expect(t1.damage).toBe("1d6+1");
    expect(t3.baseHp).toBe(26);
    expect(t3.defense).toBe(14);
    expect(t3.attackBonus).toBe(5);
    expect(t3.damage).toBe("1d6+3");
  });

  it("clamps out-of-range tiers", () => {
    expect(creatureStatsForTier(-5)).toEqual(creatureStatsForTier(MIN_CREATURE_TIER));
    expect(creatureStatsForTier(99)).toEqual(creatureStatsForTier(MAX_CREATURE_TIER));
  });

  it("rounds fractional tiers", () => {
    expect(creatureStatsForTier(2.4)).toEqual(creatureStatsForTier(2));
  });
});
