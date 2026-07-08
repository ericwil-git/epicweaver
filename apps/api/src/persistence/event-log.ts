/**
 * Append-only event log store (§16.5).
 *
 * The server assigns a monotonic `seq` per session. Every state-changing event
 * is appended to game_event and can be replayed to reconstruct state or resync
 * a reconnecting client.
 */

import type { PoolClient } from "pg";
import type { GameEvent } from "@epicweaver/shared-types";
import { query } from "./db.js";

interface EventRow {
  session_id: string;
  seq: string;
  type: string;
  payload: Record<string, unknown>;
  created_at: Date;
}

function toEvent(row: EventRow): GameEvent {
  return {
    sessionId: row.session_id,
    seq: Number(row.seq),
    type: row.type,
    payload: row.payload,
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Append an event within a transaction, atomically bumping session.last_seq.
 * Returns the assigned sequence number.
 */
export async function appendEvent(
  client: PoolClient,
  sessionId: string,
  type: string,
  payload: Record<string, unknown>,
): Promise<number> {
  const seqResult = await client.query<{ last_seq: string }>(
    `update session set last_seq = last_seq + 1
      where id = $1
      returning last_seq`,
    [sessionId],
  );
  const row = seqResult.rows[0];
  if (!row) {
    throw new Error(`appendEvent: session ${sessionId} not found`);
  }
  const seq = Number(row.last_seq);

  await client.query(
    `insert into game_event (session_id, seq, type, payload)
     values ($1, $2, $3, $4)`,
    [sessionId, seq, type, JSON.stringify(payload)],
  );

  return seq;
}

/** Replay all events after `afterSeq` (exclusive) in order. */
export async function replayEvents(
  sessionId: string,
  afterSeq = 0,
): Promise<GameEvent[]> {
  const rows = await query<EventRow>(
    `select session_id, seq, type, payload, created_at
       from game_event
      where session_id = $1 and seq > $2
      order by seq asc`,
    [sessionId, afterSeq],
  );
  return rows.map(toEvent);
}

/** Current highest sequence number for a session. */
export async function currentSeq(sessionId: string): Promise<number> {
  const rows = await query<{ last_seq: string }>(
    `select last_seq from session where id = $1`,
    [sessionId],
  );
  return rows[0] ? Number(rows[0].last_seq) : 0;
}
