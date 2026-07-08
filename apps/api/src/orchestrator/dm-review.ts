/**
 * Human-DM review, decisions, and undo (§8.3, §23.4, decision D12).
 *
 * When a parent is in Human-DM mode, proposed AI outcomes are held as a
 * pending_decision and routed to the DM group for approval before they reach
 * the table. Undo uses compensating events (not destructive rollback) per the
 * MVP strategy in §23.4.
 */

import type { PoolClient } from "pg";
import type { DmVerdict, Uuid } from "@epicweaver/shared-types";
import { query, queryOne, withTransaction } from "../persistence/db.js";
import { appendEvent, replayEvents } from "../persistence/event-log.js";

/** Whether any connected participant is currently acting as Human-DM. */
export async function isHumanDmActive(sessionId: string): Promise<boolean> {
  const rows = await query<{ n: string }>(
    `select count(*)::text as n from participant_session
      where session_id = $1 and role = 'human_dm'`,
    [sessionId],
  );
  return Number(rows[0]?.n ?? "0") > 0;
}

export interface ProposedOutcome {
  narration: string;
  publicEvents: string[];
  nextPrompt: string | null;
  check: {
    rollId: string;
    raw: number;
    total: number;
    outcome: string;
    difficultyTarget: number;
  } | null;
}

/** Create a pending DM approval and log it. Returns the decision id. */
export async function createApprovalRequest(
  sessionId: string,
  proposed: ProposedOutcome,
): Promise<string> {
  return withTransaction(async (client: PoolClient) => {
    const row = await client.query<{ id: string }>(
      `insert into pending_decision (session_id, kind, payload, status)
       values ($1, 'dm_approval', $2, 'pending')
       returning id`,
      [sessionId, JSON.stringify(proposed)],
    );
    const decisionId = row.rows[0]!.id;
    await appendEvent(client, sessionId, "dm.approvalRequested", {
      decisionId,
      proposedOutcome: proposed as unknown as Record<string, unknown>,
    });
    return decisionId;
  });
}

export interface ResolvedDecision {
  verdict: DmVerdict;
  /** The outcome to broadcast to the table, or null when vetoed. */
  outcome: ProposedOutcome | null;
  note: string | null;
}

/**
 * Resolve a pending DM decision. approve → original outcome; override/soften →
 * the DM-supplied narration replaces it; veto → nothing reaches the table.
 */
export async function resolveDecision(
  sessionId: string,
  decisionId: Uuid,
  verdict: DmVerdict,
  note?: string,
  overridePayload?: Record<string, unknown>,
): Promise<ResolvedDecision> {
  const pending = await queryOne<{ payload: ProposedOutcome; status: string }>(
    `select payload, status from pending_decision where id = $1 and session_id = $2`,
    [decisionId, sessionId],
  );
  if (!pending) throw new Error("Decision not found");
  if (pending.status !== "pending") throw new Error("Decision already resolved");

  const original = pending.payload;
  let outcome: ProposedOutcome | null = original;
  let status: string;

  if (verdict === "veto") {
    outcome = null;
    status = "vetoed";
  } else if (verdict === "override") {
    status = "overridden";
    const overrideNarration =
      typeof overridePayload?.narration === "string" ? overridePayload.narration : null;
    const soften = overridePayload?.soften === true;
    outcome = {
      ...original,
      narration: overrideNarration ?? (soften ? softenText(original.narration) : original.narration),
    };
  } else {
    status = "approved";
  }

  await withTransaction(async (client) => {
    await client.query(
      `update pending_decision set status = $2, resolved_at = now() where id = $1`,
      [decisionId, status],
    );
    await appendEvent(client, sessionId, "dm.decision", {
      decisionId,
      verdict,
      note: note ?? null,
    });
    if (verdict === "veto") {
      // Compensating record: the previously-narrated line is set aside.
      await appendEvent(client, sessionId, "narration.retracted", { decisionId });
    }
  });

  return { verdict, outcome, note: note ?? null };
}

export interface UndoResult {
  undoneType: string | null;
  description: string;
}

/**
 * Undo the last significant event via a compensating event (§23.4). Does not
 * destroy history; appends an `event.undone` marker and returns a description.
 */
export async function undoLastEvent(sessionId: string): Promise<UndoResult> {
  const events = await replayEvents(sessionId, 0);
  const undoable = [...events]
    .reverse()
    .find((e) => ["narration", "check.resolved", "dm.decision"].includes(e.type));

  if (!undoable) {
    return { undoneType: null, description: "Nothing to undo." };
  }

  await withTransaction(async (client) => {
    await appendEvent(client, sessionId, "event.undone", {
      undoneSeq: undoable.seq,
      undoneType: undoable.type,
    });
  });

  const description =
    undoable.type === "narration"
      ? "The last narrated moment is rewound."
      : undoable.type === "check.resolved"
        ? "The last roll is set aside."
        : "The last ruling is reversed.";
  return { undoneType: undoable.type, description };
}

/** Gentle rewrite for the "soften" DM control (§23.4). */
function softenText(text: string): string {
  return text
    .replace(/\bfails?\b/gi, "hesitates")
    .replace(/\bfalls short\b/gi, "pauses to regroup")
    .replace(/\bbadly awry\b/gi, "not quite as planned");
}
