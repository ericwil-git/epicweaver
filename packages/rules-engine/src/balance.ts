/**
 * Encounter balance heuristic (§13). Used for diagnostics in MVP; encounter
 * generation post-MVP.
 */

export interface CombatantStats {
  hp: number;
  defense: number;
  attackBonus: number;
  /** Average damage per hit (e.g. mean of the damage expression). */
  averageDamage: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Chance to hit a target of the given defense (§13.1). */
export function averageHitChance(attackBonus: number, targetDefense: number): number {
  return clamp((21 + attackBonus - targetDefense) / 20, 0.05, 0.95);
}

export function durability(hp: number, defense: number): number {
  return hp + (defense - 10) * 2;
}

export function offense(
  attackBonus: number,
  averageDamage: number,
  opposingDefense: number,
): number {
  const hitChance = averageHitChance(attackBonus, opposingDefense);
  return averageDamage * hitChance;
}

export function combatantPower(
  stats: CombatantStats,
  opposingDefense: number,
): number {
  return durability(stats.hp, stats.defense) + offense(
    stats.attackBonus,
    stats.averageDamage,
    opposingDefense,
  ) * 3;
}

export type DifficultyBand =
  | "trivial"
  | "easy"
  | "standard"
  | "tough"
  | "dangerous"
  | "deadly";

export interface BalanceResult {
  partyPower: number;
  enemyPower: number;
  ratio: number;
  band: DifficultyBand;
}

/**
 * Compute the encounter difficulty band from party and enemy stats.
 * Uses average opposing defense for cross-side hit-chance estimates.
 */
export function calculateBalance(
  party: CombatantStats[],
  enemies: CombatantStats[],
): BalanceResult {
  const avgPartyDefense = average(party.map((p) => p.defense));
  const avgEnemyDefense = average(enemies.map((e) => e.defense));

  const partyPower = party.reduce(
    (sum, p) => sum + combatantPower(p, avgEnemyDefense),
    0,
  );
  const enemyPower = enemies.reduce(
    (sum, e) => sum + combatantPower(e, avgPartyDefense),
    0,
  );

  const ratio = partyPower === 0 ? Number.POSITIVE_INFINITY : enemyPower / partyPower;

  return { partyPower, enemyPower, ratio, band: bandFor(ratio) };
}

function bandFor(ratio: number): DifficultyBand {
  if (ratio < 0.4) return "trivial";
  if (ratio < 0.6) return "easy";
  if (ratio < 0.85) return "standard";
  if (ratio < 1.1) return "tough";
  if (ratio <= 1.35) return "dangerous";
  return "deadly";
}

function average(values: number[]): number {
  if (values.length === 0) return 10;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
