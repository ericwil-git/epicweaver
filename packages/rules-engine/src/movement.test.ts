import { describe, it, expect } from "vitest";
import type { MapInstance } from "@epicweaver/shared-types";
import { findPath, reachableTiles, tilesInRadius, enterCost, terrainAt } from "./movement.js";

const map: Pick<MapInstance, "terrain" | "gridW" | "gridH"> = {
  gridW: 6,
  gridH: 6,
  terrain: [
    { x: 2, y: 0, kind: "impassable" },
    { x: 2, y: 1, kind: "impassable" },
    { x: 2, y: 2, kind: "impassable" },
    { x: 1, y: 3, kind: "difficult" },
  ],
};

describe("enterCost", () => {
  it("difficult terrain costs 2, impassable is infinite (§12.5)", () => {
    expect(enterCost("normal")).toBe(1);
    expect(enterCost("difficult")).toBe(2);
    expect(enterCost("impassable")).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("terrainAt", () => {
  it("returns normal for unlisted tiles", () => {
    expect(terrainAt(map, { x: 5, y: 5 })).toBe("normal");
    expect(terrainAt(map, { x: 2, y: 0 })).toBe("impassable");
  });
});

describe("findPath", () => {
  it("finds a straight diagonal path with cost equal to Chebyshev distance", () => {
    const result = findPath(map, { x: 0, y: 5 }, { x: 3, y: 5 }, 10);
    expect(result.reachable).toBe(true);
    expect(result.cost).toBe(3);
  });

  it("routes around impassable terrain", () => {
    const result = findPath(map, { x: 1, y: 1 }, { x: 3, y: 1 }, 10);
    expect(result.reachable).toBe(true);
    // Must go around the impassable column at x=2.
    expect(result.cost).toBeGreaterThan(2);
  });

  it("charges 2 for difficult terrain", () => {
    const direct = findPath(map, { x: 1, y: 4 }, { x: 1, y: 3 }, 5);
    expect(direct.cost).toBe(2);
  });

  it("reports unreachable when budget is too low", () => {
    const result = findPath(map, { x: 0, y: 0 }, { x: 5, y: 5 }, 2);
    expect(result.reachable).toBe(false);
  });

  it("rejects impassable destinations", () => {
    const result = findPath(map, { x: 0, y: 0 }, { x: 2, y: 1 }, 20);
    expect(result.reachable).toBe(false);
  });
});

describe("reachableTiles", () => {
  it("returns only tiles within budget", () => {
    const tiles = reachableTiles(map, { x: 0, y: 0 }, 1);
    // From a corner with budget 1: up to 3 orthogonal/diagonal neighbors.
    expect(tiles.length).toBeGreaterThan(0);
    for (const t of tiles) {
      const path = findPath(map, { x: 0, y: 0 }, t, 1);
      expect(path.reachable).toBe(true);
    }
  });
});

describe("tilesInRadius", () => {
  it("returns the in-bounds Chebyshev disc, clipped at edges", () => {
    // Interior of the 6x6 grid: a radius-1 disc is the full 3x3 (9 tiles).
    const mid = tilesInRadius(map, { x: 3, y: 3 }, 1);
    expect(mid.length).toBe(9);
    // Corner clips to the in-bounds quadrant (2x2 = 4 tiles).
    const corner = tilesInRadius(map, { x: 0, y: 0 }, 1);
    expect(corner.length).toBe(4);
    for (const t of corner) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeGreaterThanOrEqual(0);
    }
  });
});
