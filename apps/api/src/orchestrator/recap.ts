/**
 * Recap writer (§17). Summarizes the session's durable events into a family-safe
 * recap and next-session hook, persists it, and returns it for broadcast.
 */

import { getModelGateway } from "../models/index.js";
import { getSession } from "../persistence/sessions.js";
import { replayEvents } from "../persistence/event-log.js";
import { withTransaction } from "../persistence/db.js";
import { appendEvent } from "../persistence/event-log.js";

export interface Recap {
  summary: string;
  nextHook: string;
}

export async function writeRecap(sessionId: string): Promise<Recap> {
  const session = await getSession(sessionId);
  if (!session) throw new Error("Session not found");
  const events = await replayEvents(sessionId, 0);

  // Turn the durable event stream into readable beats for the recap.
  const beats = events
    .filter((e) => ["character.selected", "check.resolved", "narration", "session.phase"].includes(e.type))
    .map((e) => beatFor(e.type, e.payload))
    .filter((b): b is string => b !== null);

  const gateway = getModelGateway();
  const recap = await gateway.writeRecap({
    adventureTitle: "Ashes of the Old Watch",
    events: beats,
  });

  await withTransaction(async (client) => {
    await client.query(
      `insert into session_summary (session_id, summary, next_hook) values ($1, $2, $3)`,
      [sessionId, recap.summary, recap.nextHook],
    );
    await appendEvent(client, sessionId, "session.summary", {
      summary: recap.summary,
      nextHook: recap.nextHook,
    });
  });

  return recap;
}

function beatFor(type: string, payload: Record<string, unknown>): string | null {
  switch (type) {
    case "character.selected":
      return `a hero took up the ${String(payload.archetype ?? "call")}`;
    case "check.resolved":
      return `attempted a ${String(payload.skill ?? payload.attribute ?? "test")} (${String(payload.outcome ?? "")})`;
    case "narration":
      return null; // narration text is already prose; skip to keep the recap tight
    default:
      return null;
  }
}
