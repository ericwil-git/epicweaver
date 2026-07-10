/**
 * Session, campaign, participant, and character persistence (Phase 2).
 */

import type { PoolClient } from "pg";
import type {
  Character,
  ParticipantSession,
  Session,
  SessionPhase,
  SessionStatus,
} from "@epicweaver/shared-types";
import { query, queryOne } from "./db.js";

interface SessionRow {
  id: string;
  adventure_id: string;
  status: SessionStatus;
  phase: SessionPhase;
  room_code: string;
  current_scene_id: string | null;
  last_seq: string;
  created_at: Date;
}

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    adventureId: row.adventure_id,
    status: row.status,
    phase: row.phase,
    roomCode: row.room_code,
    currentSceneId: row.current_scene_id,
    lastSeq: Number(row.last_seq),
    createdAt: row.created_at.toISOString(),
  };
}

export async function insertSession(
  client: PoolClient,
  adventureId: string,
  roomCode: string,
): Promise<Session> {
  const result = await client.query<SessionRow>(
    `insert into session (adventure_id, status, phase, room_code)
     values ($1, 'active', 'created', $2)
     returning *`,
    [adventureId, roomCode],
  );
  return toSession(result.rows[0]!);
}

export async function getSession(sessionId: string): Promise<Session | null> {
  const row = await queryOne<SessionRow>(
    `select * from session where id = $1`,
    [sessionId],
  );
  return row ? toSession(row) : null;
}

/** Hard-delete a session and all its cascade-linked rows (events, rolls, etc.). */
export async function deleteSession(sessionId: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    `delete from session where id = $1 returning id`,
    [sessionId],
  );
  return row !== null;
}

export async function getSessionByRoomCode(
  roomCode: string,
): Promise<Session | null> {
  const row = await queryOne<SessionRow>(
    `select * from session where room_code = $1`,
    [roomCode],
  );
  return row ? toSession(row) : null;
}

/** List recent, non-ended sessions for the admin console. */
export async function listActiveSessions(limit = 20): Promise<
  {
    id: string;
    roomCode: string;
    phase: SessionPhase;
    status: SessionStatus;
    adventureTitle: string;
    participantCount: number;
    createdAt: string;
  }[]
> {
  const rows = await query<{
    id: string;
    room_code: string;
    phase: SessionPhase;
    status: SessionStatus;
    created_at: Date;
    adventure_title: string;
    participant_count: string;
  }>(
    `select s.id, s.room_code, s.phase, s.status, s.created_at,
            a.title as adventure_title,
            (select count(*) from participant_session ps where ps.session_id = s.id) as participant_count
       from session s
       join adventure a on a.id = s.adventure_id
      where s.status <> 'ended'
      order by s.created_at desc
      limit $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: r.id,
    roomCode: r.room_code,
    phase: r.phase,
    status: r.status,
    adventureTitle: r.adventure_title,
    participantCount: Number(r.participant_count),
    createdAt: r.created_at.toISOString(),
  }));
}

export async function updateSessionPhase(
  client: PoolClient,
  sessionId: string,
  phase: SessionPhase,
  status?: SessionStatus,
): Promise<Session> {
  const result = await client.query<SessionRow>(
    `update session
        set phase = $2,
            status = coalesce($3, status)
      where id = $1
      returning *`,
    [sessionId, phase, status ?? null],
  );
  return toSession(result.rows[0]!);
}

/** The party's current world-location key (null = the world's start location). */
export async function getSessionLocationKey(
  sessionId: string,
): Promise<string | null> {
  const row = await queryOne<{ current_location: string | null }>(
    `select current_location from session where id = $1`,
    [sessionId],
  );
  return row?.current_location ?? null;
}

/** Move the party to a world location (scene-graph travel). */
export async function updateSessionLocation(
  client: PoolClient,
  sessionId: string,
  locationKey: string,
): Promise<void> {
  await client.query(
    `update session set current_location = $2 where id = $1`,
    [sessionId, locationKey],
  );
}

// --- Participants ---

interface ParticipantRow {
  id: string;
  session_id: string;
  player_id: string;
  role: "player" | "human_dm";
  device_type: "iphone" | "central" | "laptop";
  connection_id: string | null;
  client_id: string | null;
  joined_at: Date;
}

function toParticipant(row: ParticipantRow): ParticipantSession {
  return {
    id: row.id,
    sessionId: row.session_id,
    playerId: row.player_id,
    role: row.role,
    deviceType: row.device_type,
    connectionId: row.connection_id,
    joinedAt: row.joined_at.toISOString(),
  };
}

export async function insertParticipant(
  client: PoolClient,
  args: {
    sessionId: string;
    playerId: string;
    deviceType: "iphone" | "central" | "laptop";
    role?: "player" | "human_dm";
    clientId?: string;
  },
): Promise<ParticipantSession> {
  const result = await client.query<ParticipantRow>(
    `insert into participant_session (session_id, player_id, role, device_type, client_id)
     values ($1, $2, $3, $4, $5)
     returning *`,
    [
      args.sessionId,
      args.playerId,
      args.role ?? "player",
      args.deviceType,
      args.clientId ?? null,
    ],
  );
  return toParticipant(result.rows[0]!);
}

/** Find an existing participant for a session by its stable client id. */
export async function getParticipantByClient(
  sessionId: string,
  clientId: string,
): Promise<ParticipantSession | null> {
  const rows = await query<ParticipantRow>(
    `select * from participant_session where session_id = $1 and client_id = $2 limit 1`,
    [sessionId, clientId],
  );
  return rows[0] ? toParticipant(rows[0]) : null;
}

export async function listParticipants(
  sessionId: string,
): Promise<ParticipantSession[]> {
  const rows = await query<ParticipantRow>(
    `select * from participant_session where session_id = $1 order by joined_at asc`,
    [sessionId],
  );
  return rows.map(toParticipant);
}

export async function updateParticipantRole(
  client: PoolClient,
  participantId: string,
  role: "player" | "human_dm",
): Promise<ParticipantSession | null> {
  const result = await client.query<ParticipantRow>(
    `update participant_session set role = $2 where id = $1 returning *`,
    [participantId, role],
  );
  return result.rows[0] ? toParticipant(result.rows[0]) : null;
}

// --- Players & characters ---

export async function insertPlayer(
  client: PoolClient,
  campaignId: string,
  displayName: string,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into player (campaign_id, display_name) values ($1, $2) returning id`,
    [campaignId, displayName],
  );
  return result.rows[0]!.id;
}

interface CharacterRow {
  id: string;
  player_id: string;
  campaign_id: string;
  name: string;
  archetype: string;
  attributes: Character["attributes"];
  skills: Character["skills"];
  max_hp: number;
  current_hp: number;
  defense: number;
  movement: number;
  abilities: Character["abilities"];
  inventory: Character["inventory"];
  level: number;
  experience: number;
}

function toCharacter(row: CharacterRow): Character {
  return {
    id: row.id,
    playerId: row.player_id,
    campaignId: row.campaign_id,
    name: row.name,
    archetype: row.archetype,
    attributes: row.attributes,
    skills: row.skills,
    maxHp: row.max_hp,
    currentHp: row.current_hp,
    defense: row.defense,
    movement: row.movement,
    abilities: row.abilities,
    inventory: row.inventory,
    level: row.level,
    experience: row.experience,
  };
}

export async function insertCharacter(
  client: PoolClient,
  c: Omit<Character, "id">,
): Promise<Character> {
  const result = await client.query<CharacterRow>(
    `insert into character
       (player_id, campaign_id, name, archetype, attributes, skills,
        max_hp, current_hp, defense, movement, abilities, inventory, level)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     returning *`,
    [
      c.playerId,
      c.campaignId,
      c.name,
      c.archetype,
      JSON.stringify(c.attributes),
      JSON.stringify(c.skills),
      c.maxHp,
      c.currentHp,
      c.defense,
      c.movement,
      JSON.stringify(c.abilities),
      JSON.stringify(c.inventory),
      c.level,
    ],
  );
  return toCharacter(result.rows[0]!);
}

export async function getCharacter(id: string): Promise<Character | null> {
  const row = await queryOne<CharacterRow>(
    `select * from character where id = $1`,
    [id],
  );
  return row ? toCharacter(row) : null;
}

export async function listCharactersForSession(
  sessionId: string,
): Promise<Character[]> {
  const rows = await query<CharacterRow>(
    `select c.*
       from character c
       join participant_session ps on ps.player_id = c.player_id
      where ps.session_id = $1`,
    [sessionId],
  );
  return rows.map(toCharacter);
}

/** Every character in a campaign — the shared roster a player can recruit from. */
export async function listCampaignCharacters(
  campaignId: string,
): Promise<Character[]> {
  const rows = await query<CharacterRow>(
    `select * from character where campaign_id = $1 order by name asc`,
    [campaignId],
  );
  return rows.map(toCharacter);
}

/** Reassign a character to a player (recruiting a hero to the active controller). */
export async function assignCharacterToPlayer(
  client: PoolClient,
  characterId: string,
  playerId: string,
): Promise<Character | null> {
  const result = await client.query<CharacterRow>(
    `update character set player_id = $2 where id = $1 returning *`,
    [characterId, playerId],
  );
  return result.rows[0] ? toCharacter(result.rows[0]) : null;
}

export async function updateCharacterName(
  id: string,
  name: string,
): Promise<Character | null> {
  const row = await queryOne<CharacterRow>(
    `update character set name = $2 where id = $1 returning *`,
    [id, name],
  );
  return row ? toCharacter(row) : null;
}

/** Persist a progression change: level, XP total, and (level-up) HP gain. */
export async function updateCharacterProgression(
  client: PoolClient,
  id: string,
  args: { level: number; experience: number; maxHp: number; currentHp: number },
): Promise<Character | null> {
  const result = await client.query<CharacterRow>(
    `update character
        set level = $2, experience = $3, max_hp = $4, current_hp = $5
      where id = $1
      returning *`,
    [id, args.level, args.experience, args.maxHp, args.currentHp],
  );
  return result.rows[0] ? toCharacter(result.rows[0]) : null;
}

// --- Adventure lookups for snapshot ---

export interface AdventureMeta {
  id: string;
  title: string;
  tone: string;
  safetyProfile: Record<string, unknown>;
}

export async function getAdventureMeta(
  adventureId: string,
): Promise<AdventureMeta | null> {
  const row = await queryOne<{
    id: string;
    title: string;
    tone: string;
    safety_profile: Record<string, unknown>;
  }>(
    `select id, title, tone, safety_profile from adventure where id = $1`,
    [adventureId],
  );
  return row
    ? {
        id: row.id,
        title: row.title,
        tone: row.tone,
        safetyProfile: row.safety_profile,
      }
    : null;
}
