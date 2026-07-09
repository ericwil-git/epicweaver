/**
 * Character-creation draft persistence (§22). One draft per (session,
 * participant); finalize deletes it.
 */

import type { PoolClient } from "pg";
import type {
  CharacterBuildMode,
  CharacterDraft,
  CharacterDraftData,
} from "@epicweaver/shared-types";
import { queryOne } from "./db.js";

interface DraftRow {
  id: string;
  session_id: string;
  participant_id: string;
  mode: string;
  data: CharacterDraftData;
}

function toDraft(row: DraftRow): CharacterDraft {
  return {
    id: row.id,
    sessionId: row.session_id,
    participantId: row.participant_id,
    mode: row.mode as CharacterBuildMode,
    data: row.data ?? {},
  };
}

export async function getDraft(
  sessionId: string,
  participantId: string,
): Promise<CharacterDraft | null> {
  const row = await queryOne<DraftRow>(
    `select * from character_draft where session_id = $1 and participant_id = $2`,
    [sessionId, participantId],
  );
  return row ? toDraft(row) : null;
}

/** Create or replace the participant's draft (mode + accumulated data). */
export async function upsertDraft(
  sessionId: string,
  participantId: string,
  mode: CharacterBuildMode,
  data: CharacterDraftData,
): Promise<CharacterDraft> {
  const row = await queryOne<DraftRow>(
    `insert into character_draft (session_id, participant_id, mode, data)
       values ($1, $2, $3, $4)
     on conflict (session_id, participant_id)
       do update set mode = excluded.mode, data = excluded.data, updated_at = now()
     returning *`,
    [sessionId, participantId, mode, JSON.stringify(data)],
  );
  return toDraft(row!);
}

/** Remove a draft (called inside the finalize transaction). */
export async function deleteDraft(
  client: PoolClient,
  sessionId: string,
  participantId: string,
): Promise<void> {
  await client.query(
    `delete from character_draft where session_id = $1 and participant_id = $2`,
    [sessionId, participantId],
  );
}
