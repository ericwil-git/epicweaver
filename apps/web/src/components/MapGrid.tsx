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
  /** Tiles to highlight as movement destinations (the active mover's range). */
  highlight?: GridPosition[];
  /** When set, highlighted tiles become tappable move targets. */
  onCellClick?: (pos: GridPosition) => void;
  /** Token id to emphasize as "you". */
  selfId?: string;
}

/**
 * Tactical grid renderer (§20.1). Pure presentational — draws the grid,
 * terrain shading, and public tokens. No secrets are rendered here. When
 * `highlight` + `onCellClick` are supplied it also renders tappable move
 * targets (used by the player's Move tab).
 */
export function MapGrid({
  gridW,
  gridH,
  tokens = [],
  terrain = [],
  highlight = [],
  onCellClick,
  selfId,
}: MapGridProps) {
  const cells = [];
  const terrainAt = new Map(terrain.map((t) => [`${t.x},${t.y}`, t.kind]));
  const tokenAt = new Map(tokens.map((t) => [`${t.position.x},${t.position.y}`, t]));
  const highlightSet = new Set(highlight.map((h) => `${h.x},${h.y}`));

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const key = `${x},${y}`;
      const kind = terrainAt.get(key);
      const token = tokenAt.get(key);
      const movable = highlightSet.has(key) && Boolean(onCellClick);
      const classes = [
        "cell",
        kind ? `terrain-${kind}` : "",
        movable ? "movable" : "",
      ]
        .filter(Boolean)
        .join(" ");
      cells.push(
        <div
          key={key}
          className={classes}
          style={{ gridColumn: x + 1, gridRow: y + 1 }}
          onClick={movable ? () => onCellClick!({ x, y }) : undefined}
          role={movable ? "button" : undefined}
          aria-label={movable ? `Move to ${x},${y}` : undefined}
        >
          {token && (
            <span
              className={`token token-${token.kind}${token.id === selfId ? " token-self" : ""}`}
              title={token.label}
            >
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
