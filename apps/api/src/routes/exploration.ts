/**
 * Exploration routes (§12.7): use a support ability outside of combat.
 */

import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  ExplorationActionRequest,
  ExplorationActionResponse,
} from "@epicweaver/shared-types";
import { useExplorationAction } from "../orchestrator/exploration-service.js";
import { SessionError } from "../orchestrator/session-service.js";

function handleError(reply: FastifyReply, err: unknown) {
  if (err instanceof SessionError) {
    return reply
      .code(err.statusCode)
      .send({ error: "session_error", message: err.message });
  }
  throw err;
}

export async function explorationRoutes(app: FastifyInstance): Promise<void> {
  app.post<{
    Params: { sessionId: string };
    Body: ExplorationActionRequest;
  }>("/api/sessions/:sessionId/exploration/action", async (req, reply) => {
    const { actorId, ref, targetId } = req.body ?? ({} as ExplorationActionRequest);
    if (!actorId || !ref) {
      return reply
        .code(400)
        .send({ error: "bad_request", message: "actorId and ref are required" });
    }
    try {
      const { outcome } = await useExplorationAction({
        sessionId: req.params.sessionId,
        actorId,
        ref,
        targetId,
      });
      const response: ExplorationActionResponse = { outcome };
      return reply.send(response);
    } catch (err) {
      return handleError(reply, err);
    }
  });
}
