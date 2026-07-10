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
  /** Revealed tile keys ("x,y"). When non-empty, unlisted tiles are fogged. */
  revealed?: string[];
}

/**
 * Tactical grid renderer (§20.1). Pure presentational — draws the grid,
 * terrain shading, and public tokens. No secrets are rendered here. When
 * `highlight` + `onCellClick` are supplied it also renders tappable move
 * targets (used by the player's Move tab); `revealed` applies fog-of-war.
 */
export function MapGrid({
  gridW,
  gridH,
  tokens = [],
  terrain = [],
  highlight = [],
  onCellClick,
  selfId,
  revealed,
}: MapGridProps) {
  const cells = [];
  const terrainAt = new Map(terrain.map((t) => [`${t.x},${t.y}`, t.kind]));
  const tokenAt = new Map(tokens.map((t) => [`${t.position.x},${t.position.y}`, t]));
  const highlightSet = new Set(highlight.map((h) => `${h.x},${h.y}`));
  const applyFog = Boolean(revealed && revealed.length > 0);
  const revealedSet = new Set(revealed ?? []);

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const key = `${x},${y}`;
      const fogged = applyFog && !revealedSet.has(key);
      const kind = fogged ? undefined : terrainAt.get(key);
      const token = fogged ? undefined : tokenAt.get(key);
      const movable = !fogged && highlightSet.has(key) && Boolean(onCellClick);
      const classes = [
        "cell",
        kind ? `terrain-${kind}` : "",
        movable ? "movable" : "",
        fogged ? "fog" : "",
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
