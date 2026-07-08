import { describe, it, expect } from "vitest";
import { SeededRng } from "./rng.js";
import {
  rollDie,
  parseDiceExpr,
  rollDamage,
  rollCriticalDamage,
  rollD20,
  netBias,
} from "./dice.js";

describe("rng", () => {
  it("is deterministic for the same seed", () => {
    const a = new SeededRng(42);
    const b = new SeededRng(42);
    const seqA = Array.from({ length: 10 }, () => a.int(1, 20));
    const seqB = Array.from({ length: 10 }, () => b.int(1, 20));
    expect(seqA).toEqual(seqB);
  });

  it("produces values within the requested range", () => {
    const rng = new SeededRng(7);
    for (let i = 0; i < 1000; i += 1) {
      const v = rng.int(1, 6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
    }
  });
});

describe("rollDie", () => {
  it("rejects faces < 1", () => {
    const rng = new SeededRng(1);
    expect(() => rollDie(rng, 0)).toThrow();
  });
});

describe("parseDiceExpr", () => {
  it("parses count, faces, and modifier", () => {
    expect(parseDiceExpr("2d6+3")).toEqual({ count: 2, faces: 6, modifier: 3 });
    expect(parseDiceExpr("1d12")).toEqual({ count: 1, faces: 12, modifier: 0 });
    expect(parseDiceExpr("1d8-1")).toEqual({ count: 1, faces: 8, modifier: -1 });
  });

  it("throws on invalid expressions", () => {
    expect(() => parseDiceExpr("d20")).toThrow();
    expect(() => parseDiceExpr("garbage")).toThrow();
  });
});

describe("rollDamage", () => {
  it("sums dice plus modifier and never goes negative", () => {
    const rng = new SeededRng(3);
    const dmg = rollDamage(rng, "2d6+3");
    expect(dmg.rolls).toHaveLength(2);
    expect(dmg.total).toBe(dmg.rolls[0]! + dmg.rolls[1]! + 3);
    expect(dmg.total).toBeGreaterThanOrEqual(0);
  });
});

describe("rollCriticalDamage", () => {
  it("maximizes base dice then adds a normal roll (§12.6)", () => {
    const rng = new SeededRng(5);
    const dmg = rollCriticalDamage(rng, "1d8+4");
    // Base maxed 8 + modifier 4 + one extra 1d8 (1..8) => min 13, max 20.
    expect(dmg.total).toBeGreaterThanOrEqual(13);
    expect(dmg.total).toBeLessThanOrEqual(20);
  });
});

describe("rollD20 edge/hindrance", () => {
  it("edge keeps the higher of two dice", () => {
    // Find a seed where the two faces differ to assert max selection.
    const rng = new SeededRng(123);
    const r = rollD20(rng, "edge");
    expect(r.rawFaces).toHaveLength(2);
    expect(r.kept).toBe(Math.max(...r.rawFaces));
  });

  it("hindrance keeps the lower of two dice", () => {
    const rng = new SeededRng(999);
    const r = rollD20(rng, "hindrance");
    expect(r.rawFaces).toHaveLength(2);
    expect(r.kept).toBe(Math.min(...r.rawFaces));
  });

  it("flags natural 20 and natural 1", () => {
    // Deterministically search seeds for a nat 20 and nat 1.
    let sawCrit = false;
    let sawFumble = false;
    for (let seed = 0; seed < 200 && !(sawCrit && sawFumble); seed += 1) {
      const r = rollD20(new SeededRng(seed), "none");
      if (r.kept === 20) {
        expect(r.critical).toBe("success");
        sawCrit = true;
      }
      if (r.kept === 1) {
        expect(r.critical).toBe("failure");
        sawFumble = true;
      }
    }
    expect(sawCrit).toBe(true);
    expect(sawFumble).toBe(true);
  });
});

describe("netBias", () => {
  it("cancels edge and hindrance one-for-one (§12.3)", () => {
    expect(netBias(1, 1)).toBe("none");
    expect(netBias(2, 1)).toBe("edge");
    expect(netBias(1, 2)).toBe("hindrance");
    expect(netBias(3, 3)).toBe("none");
  });
});
