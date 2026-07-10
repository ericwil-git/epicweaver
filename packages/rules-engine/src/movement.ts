/**
 * Movement and path validation on the tactical grid (§12.5).
 *
 * Movement is measured in tiles using Chebyshev distance (8-directional).
 * Difficult terrain costs 2 movement per tile; impassable tiles block entry.
 */

import type {
  GridPosition,
  MapInstance,
  TerrainCell,
  TerrainKind,
} from "@epicweaver/shared-types";

export function terrainAt(
  map: Pick<MapInstance, "terrain" | "gridW" | "gridH">,
  pos: GridPosition,
): TerrainKind {
  const cell = map.terrain.find((c: TerrainCell) => c.x === pos.x && c.y === pos.y);
  return cell?.kind ?? "normal";
}

export function inBounds(
  map: Pick<MapInstance, "gridW" | "gridH">,
  pos: GridPosition,
): boolean {
  return pos.x >= 0 && pos.y >= 0 && pos.x < map.gridW && pos.y < map.gridH;
}

/** Movement cost to enter a tile. Impassable returns Infinity. */
export function enterCost(kind: TerrainKind): number {
  if (kind === "impassable") return Number.POSITIVE_INFINITY;
  if (kind === "difficult") return 2;
  return 1;
}

function chebyshev(a: GridPosition, b: GridPosition): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export interface PathResult {
  reachable: boolean;
  cost: number;
  path: GridPosition[];
}

/**
 * Dijkstra shortest-path over the grid honoring terrain costs. Returns the
 * cheapest path from `from` to `to` and whether it is within `budget`.
 * Occupied tiles (other tokens) may be passed via `blocked`.
 */
export function findPath(
  map: Pick<MapInstance, "terrain" | "gridW" | "gridH">,
  from: GridPosition,
  to: GridPosition,
  budget: number,
  blocked: GridPosition[] = [],
): PathResult {
  if (!inBounds(map, from) || !inBounds(map, to)) {
    return { reachable: false, cost: Number.POSITIVE_INFINITY, path: [] };
  }
  if (terrainAt(map, to) === "impassable") {
    return { reachable: false, cost: Number.POSITIVE_INFINITY, path: [] };
  }
  const key = (p: GridPosition) => `${p.x},${p.y}`;
  const blockedSet = new Set(blocked.map(key));
  blockedSet.delete(key(from));

  const dist = new Map<string, number>();
  const prev = new Map<string, GridPosition>();
  dist.set(key(from), 0);

  // Simple array-based priority queue (grids are small for MVP).
  const queue: GridPosition[] = [from];

  while (queue.length > 0) {
    queue.sort((a, b) => (dist.get(key(a)) ?? Infinity) - (dist.get(key(b)) ?? Infinity));
    const current = queue.shift()!;
    const currentCost = dist.get(key(current)) ?? Infinity;

    if (key(current) === key(to)) break;

    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        if (dx === 0 && dy === 0) continue;
        const next: GridPosition = { x: current.x + dx, y: current.y + dy };
        if (!inBounds(map, next)) continue;
        if (blockedSet.has(key(next)) && key(next) !== key(to)) continue;
        const stepCost = enterCost(terrainAt(map, next));
        if (!Number.isFinite(stepCost)) continue;
        const newCost = currentCost + stepCost;
        if (newCost < (dist.get(key(next)) ?? Infinity)) {
          dist.set(key(next), newCost);
          prev.set(key(next), current);
          queue.push(next);
        }
      }
    }
  }

  const totalCost = dist.get(key(to));
  if (totalCost === undefined) {
    return { reachable: false, cost: Number.POSITIVE_INFINITY, path: [] };
  }

  const path: GridPosition[] = [];
  let cursor: GridPosition | undefined = to;
  while (cursor && key(cursor) !== key(from)) {
    path.unshift(cursor);
    cursor = prev.get(key(cursor));
  }
  path.unshift(from);

  return { reachable: totalCost <= budget, cost: totalCost, path };
}

/** All tiles reachable within `budget` movement from `from`. */
export function reachableTiles(
  map: Pick<MapInstance, "terrain" | "gridW" | "gridH">,
  from: GridPosition,
  budget: number,
  blocked: GridPosition[] = [],
): GridPosition[] {
  const result: GridPosition[] = [];
  for (let x = 0; x < map.gridW; x += 1) {
    for (let y = 0; y < map.gridH; y += 1) {
      const to = { x, y };
      if (to.x === from.x && to.y === from.y) continue;
      const path = findPath(map, from, to, budget, blocked);
      if (path.reachable) result.push(to);
    }
  }
  return result;
}

/** All in-bounds tiles within Chebyshev `radius` of `center` (fog reveal). */
export function tilesInRadius(
  map: Pick<MapInstance, "gridW" | "gridH">,
  center: GridPosition,
  radius: number,
): GridPosition[] {
  const result: GridPosition[] = [];
  for (let x = center.x - radius; x <= center.x + radius; x += 1) {
    for (let y = center.y - radius; y <= center.y + radius; y += 1) {
      const pos = { x, y };
      if (inBounds(map, pos)) result.push(pos);
    }
  }
  return result;
}

export { chebyshev };
