/**
 * Attack resolution, cover, and damage application (§12.6).
 */

import type {
  AttackResult,
  CoverKind,
  D20RollResult,
  GridPosition,
  MapInstance,
  RollBias,
  Uuid,
} from "@epicweaver/shared-types";
import { rollD20, rollDamage, rollCriticalDamage } from "./dice.js";
import { terrainAt } from "./movement.js";
import type { Rng } from "./rng.js";

/** Defense bonus and attacker bias imposed by cover (§12.6). */
export function coverModifiers(cover: CoverKind): {
  defenseBonus: number;
  attackerBias: RollBias;
} {
  switch (cover) {
    case "partial":
      return { defenseBonus: 2, attackerBias: "none" };
    case "heavy":
      return { defenseBonus: 5, attackerBias: "hindrance" };
    default:
      return { defenseBonus: 0, attackerBias: "none" };
  }
}

/** Derive cover for a target standing on a cover tile. */
export function coverAtTile(
  map: Pick<MapInstance, "terrain" | "gridW" | "gridH">,
  target: GridPosition,
): CoverKind {
  const kind = terrainAt(map, target);
  if (kind === "cover_heavy") return "heavy";
  if (kind === "cover_partial") return "partial";
  return "none";
}

export interface AttackInput {
  attackerId: Uuid;
  targetId: Uuid;
  attackBonus: number;
  damageExpr: string;
  targetDefense: number;
  targetHp: number;
  cover?: CoverKind;
  /** Extra bias sources (e.g. hidden attacker, prone target). */
  bias?: RollBias;
  /** Multiplier applied to rolled damage before it lands (enemy scaling). Default 1. */
  damageMultiplier?: number;
  /** Flat damage adjustment applied after the multiplier (e.g. Weakened −2). Default 0. */
  flatDamageModifier?: number;
}

/**
 * Resolve a single attack: roll vs Defense (+cover), then damage on hit.
 * A natural 20 is a critical hit; critical damage maximizes base dice and adds
 * a normal roll (§12.6).
 */
export function resolveAttack(rng: Rng, input: AttackInput): AttackResult {
  const cover = input.cover ?? "none";
  const { defenseBonus, attackerBias } = coverModifiers(cover);
  const effectiveDefense = input.targetDefense + defenseBonus;
  const bias = combineBias(input.bias ?? "none", attackerBias);

  const attackRoll: D20RollResult = rollD20(rng, bias);
  const attackTotal = attackRoll.kept + input.attackBonus;

  const critical = attackRoll.critical === "success";
  const autoMiss = attackRoll.critical === "failure";
  const hit = !autoMiss && (critical || attackTotal >= effectiveDefense);

  let damageRolled = 0;
  if (hit) {
    const dmg = critical
      ? rollCriticalDamage(rng, input.damageExpr)
      : rollDamage(rng, input.damageExpr);
    damageRolled = dmg.total;
    const mult = input.damageMultiplier ?? 1;
    if (mult !== 1) {
      damageRolled = Math.max(0, Math.round(damageRolled * mult));
    }
    const flat = input.flatDamageModifier ?? 0;
    if (flat !== 0) {
      damageRolled = Math.max(0, damageRolled + flat);
    }
  }

  const targetHpAfter = Math.max(0, input.targetHp - damageRolled);

  return {
    attackerId: input.attackerId,
    targetId: input.targetId,
    attackRoll,
    attackTotal,
    targetDefense: effectiveDefense,
    cover,
    hit,
    critical,
    damageRolled,
    targetHpBefore: input.targetHp,
    targetHpAfter,
    targetDefeated: targetHpAfter <= 0,
  };
}

/** Combine two bias sources with edge/hindrance cancellation (§12.3). */
export function combineBias(a: RollBias, b: RollBias): RollBias {
  const score = (x: RollBias) => (x === "edge" ? 1 : x === "hindrance" ? -1 : 0);
  const net = score(a) + score(b);
  if (net > 0) return "edge";
  if (net < 0) return "hindrance";
  return "none";
}
