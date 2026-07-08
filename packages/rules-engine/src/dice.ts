/**
 * Dice rolling primitives (§12.3, §12.9).
 */

import type { D20RollResult, RollBias } from "@epicweaver/shared-types";
import type { Rng } from "./rng.js";

/** Roll a single die with the given number of faces. */
export function rollDie(rng: Rng, faces: number): number {
  if (faces < 1) throw new Error(`rollDie: faces must be >= 1, got ${faces}`);
  return rng.int(1, faces);
}

/**
 * Parse a dice expression like "2d6+3", "1d12", or "1d8-1".
 * Returns the structured components.
 */
export interface DiceExpr {
  count: number;
  faces: number;
  modifier: number;
}

const DICE_RE = /^\s*(\d+)d(\d+)\s*([+-]\s*\d+)?\s*$/i;

export function parseDiceExpr(expr: string): DiceExpr {
  const m = DICE_RE.exec(expr);
  if (!m) throw new Error(`Invalid dice expression: "${expr}"`);
  const count = Number.parseInt(m[1]!, 10);
  const faces = Number.parseInt(m[2]!, 10);
  const modifier = m[3] ? Number.parseInt(m[3].replace(/\s/g, ""), 10) : 0;
  return { count, faces, modifier };
}

export interface DamageRoll {
  expr: string;
  rolls: number[];
  modifier: number;
  total: number;
}

/** Roll a full damage expression, returning per-die values and the total. */
export function rollDamage(rng: Rng, expr: string): DamageRoll {
  const { count, faces, modifier } = parseDiceExpr(expr);
  const rolls: number[] = [];
  for (let i = 0; i < count; i += 1) {
    rolls.push(rollDie(rng, faces));
  }
  const total = rolls.reduce((a, b) => a + b, 0) + modifier;
  return { expr, rolls, modifier, total: Math.max(0, total) };
}

/**
 * Maximize the base dice for a critical hit, then add a normal damage roll on
 * top (§12.6). Returns the combined total.
 */
export function rollCriticalDamage(rng: Rng, expr: string): DamageRoll {
  const { count, faces, modifier } = parseDiceExpr(expr);
  const maxed = count * faces;
  const extra = rollDamage(rng, expr);
  const rolls = [...Array<number>(count).fill(faces), ...extra.rolls];
  const total = Math.max(0, maxed + extra.rolls.reduce((a, b) => a + b, 0) + modifier);
  return { expr, rolls, modifier, total };
}

/**
 * Roll a d20 applying edge/hindrance (§12.3).
 * Edge = roll 2d20 keep higher; Hindrance = keep lower; none = 1d20.
 */
export function rollD20(rng: Rng, bias: RollBias = "none"): D20RollResult {
  const a = rollDie(rng, 20);
  if (bias === "none") {
    return {
      bias,
      rawFaces: [a],
      kept: a,
      critical: critFromFace(a),
    };
  }
  const b = rollDie(rng, 20);
  const kept = bias === "edge" ? Math.max(a, b) : Math.min(a, b);
  return {
    bias,
    rawFaces: [a, b],
    kept,
    critical: critFromFace(kept),
  };
}

function critFromFace(face: number): "success" | "failure" | null {
  if (face === 20) return "success";
  if (face === 1) return "failure";
  return null;
}

/**
 * Resolve net roll bias from a count of edges and hindrances.
 * Edge and Hindrance cancel one-for-one; never stack beyond a single swing
 * (§12.3).
 */
export function netBias(edges: number, hindrances: number): RollBias {
  const net = edges - hindrances;
  if (net > 0) return "edge";
  if (net < 0) return "hindrance";
  return "none";
}
