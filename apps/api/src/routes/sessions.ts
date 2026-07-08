/**
 * Session lifecycle routes (§19.1, §19.2).
 */

import type { FastifyInstance } from "fastify";
import type {
  CreateSessionRequest,
  CreateSessionResponse,
  StartSessionResponse,
} from "@epicweaver/shared-types";
import {
  buildSnapshot,
  createSession,
  endSession,
  pauseSession,
  resync,
  SessionError,
  startSession,
  transitionPhase,
} from "../orchestrator/session-service.js";
import { getSession, listActiveSessions, deleteSession } from "../persistence/sessions.js";
import { writeRecap } from "../orchestrator/recap.js";
import { getActiveHub } from "../realtime/active-hub.js";

function handleError(reply: import("fastify").FastifyReply, err: unknown) {
  if (err instanceof SessionError) {
    return reply.code(err.statusCode).send({ error: "session_error", message: err.message });
  }
  throw err;
}

export async function sessionRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/sessions", async (_req, reply) => {
    const sessions = await listActiveSessions();
    return reply.send({ sessions });
  });

  app.delete<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId",
    async (req, reply) => {
      const removed = await deleteSession(req.params.sessionId);
      if (!removed) {
        return reply.code(404).send({ error: "not_found", message: "Session not found" });
      }
      return reply.code(204).send();
    },
  );

  app.post<{ Body: CreateSessionRequest }>("/api/sessions", async (req, reply) => {
    const { adventureId } = req.body;
    if (!adventureId) {
      return reply.code(400).send({ error: "bad_request", message: "adventureId is required" });
    }
    try {
      const session = await createSession(adventureId);
      const response: CreateSessionResponse = { session };
      return reply.code(201).send(response);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.get<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId",
    async (req, reply) => {
      const session = await getSession(req.params.sessionId);
      if (!session) {
        return reply.code(404).send({ error: "not_found", message: "Session not found" });
      }
      return reply.send({ session });
    },
  );

  app.get<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/snapshot",
    async (req, reply) => {
      try {
        const snapshot = await buildSnapshot(req.params.sessionId);
        return reply.send(snapshot);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.get<{ Params: { sessionId: string }; Querystring: { lastSeq?: string } }>(
    "/api/sessions/:sessionId/events",
    async (req, reply) => {
      try {
        const lastSeq = Number.parseInt(req.query.lastSeq ?? "0", 10);
        const events = await resync(req.params.sessionId, Number.isFinite(lastSeq) ? lastSeq : 0);
        return reply.send({ events });
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/start",
    async (req, reply) => {
      try {
        const session = await startSession(req.params.sessionId);
        const response: StartSessionResponse = { session, roomCode: session.roomCode };
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/pause",
    async (req, reply) => {
      try {
        return reply.send({ session: await pauseSession(req.params.sessionId) });
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string }; Body: { toPhase?: string } }>(
    "/api/sessions/:sessionId/resume",
    async (req, reply) => {
      try {
        const to = (req.body?.toPhase ?? "scene_intro") as Parameters<typeof transitionPhase>[1];
        return reply.send({ session: await transitionPhase(req.params.sessionId, to) });
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Generic phase advance (validated by the state machine). Used by the Admin
  // studio to begin the scene and move into exploration.
  app.post<{ Params: { sessionId: string }; Body: { toPhase: string } }>(
    "/api/sessions/:sessionId/phase",
    async (req, reply) => {
      const to = req.body?.toPhase;
      if (!to) {
        return reply.code(400).send({ error: "bad_request", message: "toPhase is required" });
      }
      try {
        const session = await transitionPhase(
          req.params.sessionId,
          to as Parameters<typeof transitionPhase>[1],
        );
        return reply.send({ session });
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/end",
    async (req, reply) => {
      try {
        return reply.send({ session: await endSession(req.params.sessionId) });
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/recap",
    async (req, reply) => {
      try {
        const sessionId = req.params.sessionId;
        // Move into the recap phase if we can, then generate the summary.
        const session = await getSession(sessionId);
        if (session && session.phase !== "recap" && session.phase !== "ended") {
          try {
            await transitionPhase(sessionId, "recap");
          } catch {
            // If the current phase can't reach recap, still produce the summary.
          }
        }
        const recap = await writeRecap(sessionId);

        // Broadcast the recap to the table if any devices are connected.
        const hub = getActiveHub();
        if (hub) {
          const event = {
            type: "session.summary" as const,
            sessionId,
            seq: -1,
            ts: new Date().toISOString(),
            payload: { summary: recap.summary, nextHook: recap.nextHook },
          };
          hub.broadcastToSession(sessionId, event);
          hub.broadcastToCentral(sessionId, event);
        }
        return reply.send({ summary: recap });
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );
}
