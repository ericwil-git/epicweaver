/**
 * XP curve math for the browser XP bar — a lean mirror of the rules-engine
 * leveling curve (DEFAULT_LEVEL_CURVE, perLevel 100) so the player sheet can
 * draw progress without pulling the engine into the web bundle.
 */

const PER_LEVEL = 100;
const MAX_LEVEL = 20;

/** Cumulative XP required to reach a level (L1 = 0, triangular ramp). */
export function xpForLevel(level: number): number {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  return Math.round((PER_LEVEL * (l - 1) * l) / 2);
}

/** Highest level fully paid for by an XP total. */
export function levelForXp(xp: number): number {
  const total = Math.max(0, xp);
  let level = 1;
  while (level < MAX_LEVEL && total >= xpForLevel(level + 1)) level += 1;
  return level;
}

export interface XpBarView {
  level: number;
  atMax: boolean;
  xpIntoLevel: number;
  xpToNext: number;
  /** Fraction of the way to the next level, 0..1 (1 at max). */
  progress: number;
}

/** Where an XP total sits on the curve — everything the XP bar needs. */
export function xpBarView(xp: number): XpBarView {
  const level = levelForXp(xp);
  const atMax = level >= MAX_LEVEL;
  const floor = xpForLevel(level);
  const ceil = atMax ? floor : xpForLevel(level + 1);
  const span = ceil - floor;
  const xpIntoLevel = Math.max(0, xp - floor);
  return {
    level,
    atMax,
    xpIntoLevel,
    xpToNext: atMax ? 0 : Math.max(0, ceil - xp),
    progress: atMax || span <= 0 ? 1 : Math.min(1, xpIntoLevel / span),
  };
}
