import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEVEL_CURVE,
  HP_PER_LEVEL,
  MAX_LEVEL,
  awardMilestone,
  awardXp,
  hpGainForLevels,
  levelForXp,
  levelProgress,
  xpForLevel,
} from "./leveling.js";

describe("leveling — XP curve", () => {
  it("level 1 costs nothing and the curve escalates", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(300);
    expect(xpForLevel(4)).toBe(600);
    expect(xpForLevel(5)).toBe(1000);
  });

  it("thresholds are strictly increasing", () => {
    for (let l = 1; l < MAX_LEVEL; l += 1) {
      expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l));
    }
  });

  it("respects a custom curve", () => {
    expect(xpForLevel(2, { perLevel: 50 })).toBe(50);
    expect(xpForLevel(3, { perLevel: 50 })).toBe(150);
  });
});

describe("leveling — levelForXp", () => {
  it("maps XP totals to the right level", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(299)).toBe(2);
    expect(levelForXp(300)).toBe(3);
  });

  it("treats negative XP as level 1 and caps at MAX_LEVEL", () => {
    expect(levelForXp(-50)).toBe(1);
    expect(levelForXp(10_000_000)).toBe(MAX_LEVEL);
  });

  it("is the inverse of xpForLevel at each threshold", () => {
    for (let l = 1; l <= MAX_LEVEL; l += 1) {
      expect(levelForXp(xpForLevel(l))).toBe(l);
    }
  });
});

describe("leveling — levelProgress", () => {
  it("reports progress within a level", () => {
    const p = levelProgress(150); // level 2 (100), next 300
    expect(p.level).toBe(2);
    expect(p.xpForCurrentLevel).toBe(100);
    expect(p.xpForNextLevel).toBe(300);
    expect(p.xpIntoLevel).toBe(50);
    expect(p.xpToNext).toBe(150);
    expect(p.progress).toBeCloseTo(50 / 200);
    expect(p.atMax).toBe(false);
  });

  it("saturates at max level", () => {
    const p = levelProgress(xpForLevel(MAX_LEVEL));
    expect(p.level).toBe(MAX_LEVEL);
    expect(p.atMax).toBe(true);
    expect(p.xpToNext).toBe(0);
    expect(p.progress).toBe(1);
  });
});

describe("leveling — awardXp", () => {
  it("reports no level change when staying in a level", () => {
    const a = awardXp(0, 50);
    expect(a.xp).toBe(50);
    expect(a.leveledUp).toBe(false);
    expect(a.levelsGained).toBe(0);
    expect(a.toLevel).toBe(1);
  });

  it("detects a single level-up", () => {
    const a = awardXp(0, 100);
    expect(a.fromLevel).toBe(1);
    expect(a.toLevel).toBe(2);
    expect(a.leveledUp).toBe(true);
    expect(a.levelsGained).toBe(1);
  });

  it("detects multiple levels from one big grant", () => {
    const a = awardXp(0, 600); // 0 → level 4
    expect(a.toLevel).toBe(4);
    expect(a.levelsGained).toBe(3);
  });

  it("ignores negative grants", () => {
    const a = awardXp(250, -100);
    expect(a.xp).toBe(250);
    expect(a.leveledUp).toBe(false);
  });
});

describe("leveling — awardMilestone", () => {
  it("bumps one level and keeps XP consistent", () => {
    const m = awardMilestone(1, 0);
    expect(m.level).toBe(2);
    expect(m.leveledUp).toBe(true);
    expect(m.xp).toBe(xpForLevel(2, DEFAULT_LEVEL_CURVE));
  });

  it("never drops XP that is already ahead", () => {
    const m = awardMilestone(2, 500); // already past level 3 threshold (300)
    expect(m.level).toBe(3);
    expect(m.xp).toBe(500);
  });

  it("caps at MAX_LEVEL", () => {
    const m = awardMilestone(MAX_LEVEL, xpForLevel(MAX_LEVEL));
    expect(m.level).toBe(MAX_LEVEL);
    expect(m.leveledUp).toBe(false);
  });
});

describe("leveling — hpGainForLevels", () => {
  it("grants HP_PER_LEVEL per level earned", () => {
    expect(hpGainForLevels(1)).toBe(HP_PER_LEVEL);
    expect(hpGainForLevels(3)).toBe(3 * HP_PER_LEVEL);
  });

  it("is zero for no levels and never negative", () => {
    expect(hpGainForLevels(0)).toBe(0);
    expect(hpGainForLevels(-2)).toBe(0);
  });
});
