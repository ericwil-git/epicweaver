/**
 * Combat routes (§12.4): start an encounter, advance the turn, end combat.
 */

import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  CombatActionResponse,
  MoveTokenRequest,
  UseActionRequest,
  UseActionResponse,
} from "@epicweaver/shared-types";
import {
  advanceCombatTurn,
  attack,
  endCombat,
  moveToken,
  startCombat,
  useAction,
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

  app.post<{
    Params: { sessionId: string };
    Body: MoveTokenRequest;
  }>("/api/sessions/:sessionId/combat/move", async (req, reply) => {
    const { actorId, to } = req.body ?? ({} as MoveTokenRequest);
    if (!actorId || !to || typeof to.x !== "number" || typeof to.y !== "number") {
      return reply
        .code(400)
        .send({ error: "bad_request", message: "actorId and to{x,y} are required" });
    }
    try {
      const combat = await moveToken({ sessionId: req.params.sessionId, actorId, to });
      const response: CombatActionResponse = { combat };
      return reply.send(response);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post<{
    Params: { sessionId: string };
    Body: { attackerId: string; targetId: string };
  }>("/api/sessions/:sessionId/combat/attack", async (req, reply) => {
    const { attackerId, targetId } = req.body ?? {};
    if (!attackerId || !targetId) {
      return reply
        .code(400)
        .send({ error: "bad_request", message: "attackerId and targetId are required" });
    }
    try {
      const { combat, outcome } = await attack(
        req.params.sessionId,
        attackerId,
        targetId,
      );
      const response: CombatActionResponse = { combat, result: outcome };
      return reply.send(response);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post<{
    Params: { sessionId: string };
    Body: UseActionRequest;
  }>("/api/sessions/:sessionId/combat/action", async (req, reply) => {
    const { attackerId, kind, ref, targetId } = req.body ?? {};
    if (!attackerId || (kind !== "weapon" && kind !== "ability")) {
      return reply.code(400).send({
        error: "bad_request",
        message: "attackerId and kind ('weapon'|'ability') are required",
      });
    }
    try {
      const { combat, outcome } = await useAction({
        sessionId: req.params.sessionId,
        attackerId,
        kind,
        ref,
        targetId,
      });
      const response: UseActionResponse = { combat, outcome };
      return reply.send(response);
    } catch (err) {
      return handleError(reply, err);
    }
  });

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
