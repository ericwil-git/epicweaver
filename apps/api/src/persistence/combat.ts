/**
 * Combat persistence: combat_state (initiative + turn tracker) and the
 * creature instances that occupy the turn order (§12.4).
 */

import type { PoolClient } from "pg";
import type {
  ActiveCondition,
  GridPosition,
  TerrainCell,
  TurnOrderEntry,
  Uuid,
} from "@epicweaver/shared-types";
import { query, queryOne } from "./db.js";

// ---------------------------------------------------------------------------
// combat_state
// ---------------------------------------------------------------------------

interface CombatStateRow {
  session_id: string;
  round: number;
  turn_order: TurnOrderEntry[];
  active_actor_id: string | null;
  active: boolean;
}

export interface CombatStateRecord {
  sessionId: Uuid;
  round: number;
  turnOrder: TurnOrderEntry[];
  activeActorId: Uuid | null;
  active: boolean;
}

function toCombatState(row: CombatStateRow): CombatStateRecord {
  return {
    sessionId: row.session_id,
    round: row.round,
    turnOrder: row.turn_order,
    activeActorId: row.active_actor_id,
    active: row.active,
  };
}

export async function getCombatState(
  sessionId: string,
): Promise<CombatStateRecord | null> {
  const row = await queryOne<CombatStateRow>(
    `select session_id, round, turn_order, active_actor_id, active
       from combat_state
      where session_id = $1`,
    [sessionId],
  );
  return row ? toCombatState(row) : null;
}

/** Replace any prior combat for the session with a fresh, active encounter. */
export async function startCombatState(
  client: PoolClient,
  args: {
    sessionId: string;
    round: number;
    turnOrder: TurnOrderEntry[];
    activeActorId: Uuid | null;
  },
): Promise<void> {
  await client.query(`delete from combat_state where session_id = $1`, [
    args.sessionId,
  ]);
  await client.query(
    `insert into combat_state
       (session_id, round, turn_order, active_actor_id, active)
     values ($1, $2, $3, $4, true)`,
    [
      args.sessionId,
      args.round,
      JSON.stringify(args.turnOrder),
      args.activeActorId,
    ],
  );
}

export async function updateActiveTurn(
  client: PoolClient,
  sessionId: string,
  activeActorId: Uuid,
  round: number,
): Promise<void> {
  await client.query(
    `update combat_state
        set active_actor_id = $2, round = $3
      where session_id = $1`,
    [sessionId, activeActorId, round],
  );
}

export async function deactivateCombat(
  client: PoolClient,
  sessionId: string,
): Promise<void> {
  await client.query(
    `update combat_state set active = false where session_id = $1`,
    [sessionId],
  );
}

// ---------------------------------------------------------------------------
// creature templates + instances
// ---------------------------------------------------------------------------

export interface EnemyTemplate {
  id: Uuid;
  name: string;
  kind: "npc" | "enemy" | "boss";
  baseHp: number;
  defense: number;
  movement: number;
}

export async function listEnemyTemplates(
  adventureId: string,
): Promise<EnemyTemplate[]> {
  const rows = await query<{
    id: string;
    name: string;
    kind: "npc" | "enemy" | "boss";
    base_hp: number;
    defense: number;
    movement: number;
  }>(
    `select id, name, kind, base_hp, defense, movement
       from creature_template
      where adventure_id = $1 and kind in ('enemy','boss')
      order by base_hp asc`,
    [adventureId],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    baseHp: r.base_hp,
    defense: r.defense,
    movement: r.movement,
  }));
}

export interface CreatureInstanceRecord {
  id: Uuid;
  name: string;
  currentHp: number;
  maxHp: number;
  movement: number;
  defense: number;
  attackBonus: number;
  damageExpr: string;
  defeated: boolean;
  conditions: ActiveCondition[];
  position: GridPosition | null;
}

export async function clearCreatureInstances(
  client: PoolClient,
  sessionId: string,
): Promise<void> {
  await client.query(`delete from creature_instance where session_id = $1`, [
    sessionId,
  ]);
}

export async function spawnCreatureInstance(
  client: PoolClient,
  args: {
    sessionId: string;
    templateId: Uuid;
    currentHp: number;
    maxHp: number;
    position?: GridPosition;
  },
): Promise<Uuid> {
  const result = await client.query<{ id: string }>(
    `insert into creature_instance (session_id, template_id, current_hp, max_hp, position)
     values ($1, $2, $3, $4, $5)
     returning id`,
    [
      args.sessionId,
      args.templateId,
      args.currentHp,
      args.maxHp,
      args.position ? JSON.stringify(args.position) : null,
    ],
  );
  return result.rows[0]!.id;
}

/** All creature instances for a session, resolved with their template stats. */
export async function listCreatureInstances(
  sessionId: string,
): Promise<CreatureInstanceRecord[]> {
  const rows = await query<{
    id: string;
    name: string;
    current_hp: number;
    max_hp: number | null;
    base_hp: number;
    movement: number;
    defense: number;
    attack_bonus: number | null;
    damage_expr: string | null;
    defeated: boolean;
    conditions: ActiveCondition[] | null;
    position: GridPosition | null;
  }>(
    `select ci.id, ct.name, ci.current_hp, ci.max_hp, ct.base_hp, ct.movement, ct.defense,
            (ct.attack->>'attackBonus')::int as attack_bonus,
            ct.attack->>'damage' as damage_expr,
            ci.defeated, ci.conditions, ci.position
       from creature_instance ci
       join creature_template ct on ct.id = ci.template_id
      where ci.session_id = $1`,
    [sessionId],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    currentHp: r.current_hp,
    maxHp: r.max_hp ?? r.base_hp,
    movement: r.movement,
    defense: r.defense,
    attackBonus: r.attack_bonus ?? 0,
    damageExpr: r.damage_expr ?? "1d6",
    defeated: r.defeated,
    conditions: r.conditions ?? [],
    position: r.position ?? null,
  }));
}

/** Apply damage results to a creature instance. */
export async function updateCreatureHp(
  client: PoolClient,
  id: string,
  currentHp: number,
  defeated: boolean,
): Promise<void> {
  await client.query(
    `update creature_instance set current_hp = $2, defeated = $3 where id = $1`,
    [id, currentHp, defeated],
  );
}

/** Persist the active-condition list on a creature instance (debuffs). */
export async function updateCreatureConditions(
  client: PoolClient,
  id: string,
  conditions: ActiveCondition[],
): Promise<void> {
  await client.query(
    `update creature_instance set conditions = $2::jsonb where id = $1`,
    [id, JSON.stringify(conditions)],
  );
}

// ---------------------------------------------------------------------------
// character instances (per-session runtime for player characters)
// ---------------------------------------------------------------------------

export interface CharacterInstanceRecord {
  characterId: Uuid;
  currentHp: number;
  maxHp: number;
  defeated: boolean;
  conditions: ActiveCondition[];
  position: GridPosition | null;
}

/**
 * Ensure a per-session runtime instance exists for a character. Idempotent:
 * an existing instance (and its accrued injuries) is preserved, so HP carries
 * across encounters within a session while a new session starts fresh.
 */
export async function ensureCharacterInstance(
  client: PoolClient,
  args: {
    sessionId: string;
    characterId: Uuid;
    currentHp: number;
    maxHp: number;
  },
): Promise<void> {
  await client.query(
    `insert into character_instance
       (session_id, character_id, current_hp, max_hp, defeated)
     values ($1, $2, $3, $4, $3 <= 0)
     on conflict (session_id, character_id) do nothing`,
    [args.sessionId, args.characterId, args.currentHp, args.maxHp],
  );
}

/** Live runtime state for every character instance in a session. */
export async function listCharacterInstances(
  sessionId: string,
): Promise<CharacterInstanceRecord[]> {
  const rows = await query<{
    character_id: string;
    current_hp: number;
    max_hp: number;
    defeated: boolean;
    conditions: ActiveCondition[] | null;
    position: GridPosition | null;
  }>(
    `select character_id, current_hp, max_hp, defeated, conditions, position
       from character_instance
      where session_id = $1`,
    [sessionId],
  );
  return rows.map((r) => ({
    characterId: r.character_id,
    currentHp: r.current_hp,
    maxHp: r.max_hp,
    defeated: r.defeated,
    conditions: r.conditions ?? [],
    position: r.position ?? null,
  }));
}

/** Apply damage results to a player character's per-session instance. */
export async function updateCharacterInstanceHp(
  client: PoolClient,
  sessionId: string,
  characterId: string,
  currentHp: number,
  defeated: boolean,
): Promise<void> {
  await client.query(
    `update character_instance set current_hp = $3, defeated = $4
      where session_id = $1 and character_id = $2`,
    [sessionId, characterId, currentHp, defeated],
  );
}

/** Persist the active-condition list on a character's per-session instance. */
export async function updateCharacterInstanceConditions(
  client: PoolClient,
  sessionId: string,
  characterId: string,
  conditions: ActiveCondition[],
): Promise<void> {
  await client.query(
    `update character_instance set conditions = $3::jsonb
      where session_id = $1 and character_id = $2`,
    [sessionId, characterId, JSON.stringify(conditions)],
  );
}

/** Persist a character instance's grid position (token placement/movement). */
export async function updateCharacterInstancePosition(
  client: PoolClient,
  sessionId: string,
  characterId: string,
  position: GridPosition,
): Promise<void> {
  await client.query(
    `update character_instance set position = $3::jsonb
      where session_id = $1 and character_id = $2`,
    [sessionId, characterId, JSON.stringify(position)],
  );
}

/** Persist a creature instance's grid position (token movement). */
export async function updateCreaturePosition(
  client: PoolClient,
  id: string,
  position: GridPosition,
): Promise<void> {
  await client.query(
    `update creature_instance set position = $2::jsonb where id = $1`,
    [id, JSON.stringify(position)],
  );
}

// ---------------------------------------------------------------------------
// map instances (per-session tactical grid for the current scene)
// ---------------------------------------------------------------------------

export interface MapInstanceRecord {
  id: Uuid;
  gridW: number;
  gridH: number;
  terrain: TerrainCell[];
  revealed: string[];
}

/** Replace the session's tactical map with a fresh grid for a new scene. */
export async function createMapInstance(
  client: PoolClient,
  args: { sessionId: string; gridW: number; gridH: number; terrain: TerrainCell[] },
): Promise<Uuid> {
  await client.query(`delete from map_instance where session_id = $1`, [
    args.sessionId,
  ]);
  const result = await client.query<{ id: string }>(
    `insert into map_instance (session_id, grid_w, grid_h, terrain)
     values ($1, $2, $3, $4)
     returning id`,
    [args.sessionId, args.gridW, args.gridH, JSON.stringify(args.terrain)],
  );
  return result.rows[0]!.id;
}

/** The session's current tactical map, if one has been instantiated. */
export async function getMapInstance(
  sessionId: string,
): Promise<MapInstanceRecord | null> {
  const row = await queryOne<{
    id: string;
    grid_w: number;
    grid_h: number;
    terrain: TerrainCell[] | null;
    revealed: string[] | null;
  }>(
    `select id, grid_w, grid_h, terrain, revealed
       from map_instance
      where session_id = $1
      order by id desc
      limit 1`,
    [sessionId],
  );
  if (!row) return null;
  return {
    id: row.id,
    gridW: row.grid_w,
    gridH: row.grid_h,
    terrain: row.terrain ?? [],
    revealed: row.revealed ?? [],
  };
}

/** Persist the fog-of-war revealed set for the session's map (exploration). */
export async function updateMapRevealed(
  client: PoolClient,
  sessionId: string,
  revealed: string[],
): Promise<void> {
  await client.query(
    `update map_instance set revealed = $2::jsonb
      where session_id = $1`,
    [sessionId, JSON.stringify(revealed)],
  );
}