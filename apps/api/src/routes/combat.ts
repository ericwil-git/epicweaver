/**
 * Combat routes (§12.4): start an encounter, advance the turn, end combat.
 */

import type { FastifyInstance, FastifyReply } from "fastify";
import type { CombatActionResponse } from "@epicweaver/shared-types";
import {
  advanceCombatTurn,
  endCombat,
  startCombat,
} from "../orchestrator/combat-service.js";
import { SessionError } from "../orchestrator/session-service.js";

function handleError(reply: FastifyReply, err: unknown) {
  if (err instanceof SessionError) {
    return reply
      .code(err.statusCode)
      .send({ error: "session_error", message: err.message });
  }
  throw err;
}

export async function combatRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/combat/start",
    async (req, reply) => {
      try {
        const combat = await startCombat(req.params.sessionId);
        const response: CombatActionResponse = { combat };
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/combat/next",
    async (req, reply) => {
      try {
        const combat = await advanceCombatTurn(req.params.sessionId);
        const response: CombatActionResponse = { combat };
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/combat/end",
    async (req, reply) => {
      try {
        const combat = await endCombat(req.params.sessionId);
        const response: CombatActionResponse = { combat };
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );
}
