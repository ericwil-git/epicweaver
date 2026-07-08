import type { GridPosition } from "@epicweaver/shared-types";

export interface MapToken {
  id: string;
  label: string;
  kind: "character" | "creature";
  position: GridPosition;
}

export interface MapGridProps {
  gridW: number;
  gridH: number;
  tokens?: MapToken[];
  /** Tiles with special terrain, for shading. */
  terrain?: Array<{ x: number; y: number; kind: string }>;
}

/**
 * Tactical grid renderer (§20.1). Pure presentational — draws the grid,
 * terrain shading, and public tokens. No secrets are rendered here.
 */
export function MapGrid({ gridW, gridH, tokens = [], terrain = [] }: MapGridProps) {
  const cells = [];
  const terrainAt = new Map(terrain.map((t) => [`${t.x},${t.y}`, t.kind]));
  const tokenAt = new Map(tokens.map((t) => [`${t.position.x},${t.position.y}`, t]));

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const key = `${x},${y}`;
      const kind = terrainAt.get(key);
      const token = tokenAt.get(key);
      cells.push(
        <div
          key={key}
          className={`cell${kind ? ` terrain-${kind}` : ""}`}
          style={{ gridColumn: x + 1, gridRow: y + 1 }}
        >
          {token && (
            <span className={`token token-${token.kind}`} title={token.label}>
              {token.label.charAt(0)}
            </span>
          )}
        </div>,
      );
    }
  }

  return (
    <div
      className="map-grid"
      style={{
        gridTemplateColumns: `repeat(${gridW}, 1fr)`,
        gridTemplateRows: `repeat(${gridH}, 1fr)`,
        aspectRatio: `${gridW} / ${gridH}`,
      }}
    >
      {cells}
    </div>
  );
}
