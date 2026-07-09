/**
 * Leveling — the XP curve and level-up math (§ progression).
 *
 * "Build deep, reveal shallow": XP always accrues under the hood; the
 * RulesProfile `progression` dial decides whether it is surfaced (xp bar) or
 * hidden behind narrative milestones. This module owns only the pure math —
 * how much XP a level costs, what level an XP total is, and what a grant of XP
 * changes. Applying stat gains (HP, abilities) is the service's job.
 */

/** Levels run 1..MAX_LEVEL. */
export const MAX_LEVEL = 20;

/** A tunable XP curve. `perLevel` scales the (triangular) cost per level. */
export interface LevelCurve {
  perLevel: number;
}

/** Default curve: L2=100, L3=300, L4=600, L5=1000 … a smooth escalating ramp. */
export const DEFAULT_LEVEL_CURVE: LevelCurve = { perLevel: 100 };

function clampLevel(level: number): number {
  return Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
}

/**
 * Cumulative XP required to *reach* `level`. Level 1 costs 0. The cost to go
 * from L→L+1 is `perLevel * L`, so the cumulative is a triangular number.
 */
export function xpForLevel(level: number, curve: LevelCurve = DEFAULT_LEVEL_CURVE): number {
  const l = Math.max(1, Math.floor(level));
  return Math.round((curve.perLevel * (l - 1) * l) / 2);
}

/** The level an XP total corresponds to, capped at MAX_LEVEL. */
export function levelForXp(xp: number, curve: LevelCurve = DEFAULT_LEVEL_CURVE): number {
  const total = Math.max(0, xp);
  let level = 1;
  while (level < MAX_LEVEL && xpForLevel(level + 1, curve) <= total) {
    level += 1;
  }
  return level;
}

/** Where an XP total sits: level, progress into it, and what's left to next. */
export interface LevelProgress {
  level: number;
  xp: number;
  atMax: boolean;
  /** Cumulative XP at the start of the current level. */
  xpForCurrentLevel: number;
  /** Cumulative XP required for the next level (== current threshold at max). */
  xpForNextLevel: number;
  /** XP earned since the start of the current level. */
  xpIntoLevel: number;
  /** XP still needed to reach the next level (0 at max). */
  xpToNext: number;
  /** Fraction of the way to the next level, 0..1 (1 at max). */
  progress: number;
}

export function levelProgress(
  xp: number,
  curve: LevelCurve = DEFAULT_LEVEL_CURVE,
): LevelProgress {
  const total = Math.max(0, xp);
  const level = levelForXp(total, curve);
  const atMax = level >= MAX_LEVEL;
  const xpForCurrentLevel = xpForLevel(level, curve);
  const xpForNextLevel = atMax ? xpForCurrentLevel : xpForLevel(level + 1, curve);
  const span = xpForNextLevel - xpForCurrentLevel;
  const xpIntoLevel = total - xpForCurrentLevel;
  const xpToNext = atMax ? 0 : xpForNextLevel - total;
  const progress = atMax || span <= 0 ? 1 : Math.min(1, xpIntoLevel / span);
  return {
    level,
    xp: total,
    atMax,
    xpForCurrentLevel,
    xpForNextLevel,
    xpIntoLevel,
    xpToNext,
    progress,
  };
}

/** The result of granting XP: the new total and any level change. */
export interface XpAward {
  xp: number;
  fromLevel: number;
  toLevel: number;
  leveledUp: boolean;
  levelsGained: number;
}

/**
 * Grant XP to a running total and report the level change. Negative grants are
 * ignored (XP never goes down here).
 */
export function awardXp(
  currentXp: number,
  amount: number,
  curve: LevelCurve = DEFAULT_LEVEL_CURVE,
): XpAward {
  const from = levelForXp(currentXp, curve);
  const xp = Math.max(0, currentXp) + Math.max(0, amount);
  const to = levelForXp(xp, curve);
  return {
    xp,
    fromLevel: from,
    toLevel: to,
    leveledUp: to > from,
    levelsGained: Math.max(0, to - from),
  };
}

/**
 * Milestone leveling (the family dial): bump a level by one narrative beat,
 * and report the XP total that keeps the hidden XP consistent with the new
 * level. Never exceeds MAX_LEVEL.
 */
export interface MilestoneAward {
  level: number;
  xp: number;
  leveledUp: boolean;
}

export function awardMilestone(
  currentLevel: number,
  currentXp: number,
  curve: LevelCurve = DEFAULT_LEVEL_CURVE,
): MilestoneAward {
  const from = clampLevel(currentLevel);
  const level = clampLevel(from + 1);
  // Keep the accruing XP at least at the new level's threshold so the two
  // views never disagree.
  const xp = Math.max(Math.max(0, currentXp), xpForLevel(level, curve));
  return { level, xp, leveledUp: level > from };
}
