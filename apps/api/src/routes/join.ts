/**
 * Join and character-selection routes (§19.2).
 */

import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  JoinRequest,
  JoinResponse,
  AvailableCharactersResponse,
  RecruitCharacterRequest,
  SelectCharacterRequest,
  SelectCharacterResponse,
  UpdateCharacterNameRequest,
} from "@epicweaver/shared-types";
import {
  joinSession,
  listRecruitableCharacters,
  recruitCharacter,
  selectCharacter,
  SessionError,
} from "../orchestrator/session-service.js";
import {
  getCharacter,
  updateCharacterName,
} from "../persistence/sessions.js";

function handleError(reply: FastifyReply, err: unknown) {
  if (err instanceof SessionError) {
    return reply.code(err.statusCode).send({ error: "session_error", message: err.message });
  }
  throw err;
}

export async function joinRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: JoinRequest }>("/api/join", async (req, reply) => {
    const { roomCode, nickname, deviceType, clientId } = req.body;
    if (!roomCode || !nickname || !deviceType) {
      return reply.code(400).send({ error: "bad_request", message: "roomCode, nickname, deviceType required" });
    }
    try {
      const result = await joinSession({ roomCode, nickname, deviceType, clientId });
      const response: JoinResponse = {
        sessionId: result.session.id,
        participant: result.participant,
      };
      return reply.code(201).send(response);
    } catch (err) {
      return handleError(reply, err);
    }
  });

  app.post<{ Params: { sessionId: string }; Body: SelectCharacterRequest }>(
    "/api/sessions/:sessionId/characters/select",
    async (req, reply) => {
      const { participantId, archetypeKey, name } = req.body;
      if (!participantId || !archetypeKey || !name) {
        return reply.code(400).send({ error: "bad_request", message: "participantId, archetypeKey, name required" });
      }
      try {
        const character = await selectCharacter({
          sessionId: req.params.sessionId,
          participantId,
          archetypeKey,
          name,
        });
        const response: SelectCharacterResponse = { character };
        return reply.code(201).send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // The campaign's roster of existing heroes a participant can recruit.
  app.get<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/characters/available",
    async (req, reply) => {
      try {
        const characters = await listRecruitableCharacters(req.params.sessionId);
        const response: AvailableCharactersResponse = { characters };
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Recruit an existing campaign character into this session (reuse a hero).
  app.post<{ Params: { sessionId: string }; Body: RecruitCharacterRequest }>(
    "/api/sessions/:sessionId/characters/recruit",
    async (req, reply) => {
      const { participantId, characterId } = req.body;
      if (!participantId || !characterId) {
        return reply.code(400).send({ error: "bad_request", message: "participantId, characterId required" });
      }
      try {
        const character = await recruitCharacter({
          sessionId: req.params.sessionId,
          participantId,
          characterId,
        });
        const response: SelectCharacterResponse = { character };
        return reply.code(201).send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  app.get<{ Params: { characterId: string } }>(
    "/api/characters/:characterId",
    async (req, reply) => {
      const character = await getCharacter(req.params.characterId);
      if (!character) {
        return reply.code(404).send({ error: "not_found", message: "Character not found" });
      }
      return reply.send({ character });
    },
  );

  app.post<{ Params: { characterId: string }; Body: UpdateCharacterNameRequest }>(
    "/api/characters/:characterId/update-name",
    async (req, reply) => {
      const { name } = req.body;
      if (!name) {
        return reply.code(400).send({ error: "bad_request", message: "name is required" });
      }
      const character = await updateCharacterName(req.params.characterId, name);
      if (!character) {
        return reply.code(404).send({ error: "not_found", message: "Character not found" });
      }
      return reply.send({ character });
    },
  );
}
