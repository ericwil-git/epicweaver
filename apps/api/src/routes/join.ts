/**
 * Join and character-selection routes (§19.2).
 */

import type { FastifyInstance, FastifyReply } from "fastify";
import type {
  JoinRequest,
  JoinResponse,
  AvailableCharactersResponse,
  AwardExperienceRequest,
  CharacterDraftResponse,
  CharacterOptionsResponse,
  CharacterProgressionResponse,
  FinalizeCharacterDraftRequest,
  RecruitCharacterRequest,
  SelectCharacterRequest,
  SelectCharacterResponse,
  StartCharacterDraftRequest,
  UpdateCharacterDraftRequest,
  UpdateCharacterNameRequest,
} from "@epicweaver/shared-types";
import {
  joinSession,
  listRecruitableCharacters,
  recruitCharacter,
  selectCharacter,
  buildSnapshot,
  SessionError,
} from "../orchestrator/session-service.js";
import {
  finalizeDraft,
  getDraftStatus,
  listCharacterOptions,
  startDraft,
  updateDraft,
} from "../orchestrator/character-draft-service.js";
import {
  awardExperience,
  levelUp,
} from "../orchestrator/character-progression-service.js";
import { getActiveHub } from "../realtime/active-hub.js";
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

/**
 * Push the progression result to connected devices: a fresh snapshot so every
 * sheet reflects the new XP/level/HP, plus a level-up reveal on a level-up.
 */
async function broadcastProgression(
  sessionId: string,
  result: CharacterProgressionResponse,
): Promise<void> {
  const hub = getActiveHub();
  if (!hub) return;
  const snapshot = await buildSnapshot(sessionId);
  const ts = new Date().toISOString();
  const stateEvent = {
    type: "session.state" as const,
    sessionId,
    seq: -1,
    ts,
    payload: { snapshot: snapshot as unknown as Record<string, unknown> },
  };
  hub.broadcastToSession(sessionId, stateEvent);
  hub.broadcastToCentral(sessionId, stateEvent);
  if (result.leveledUp) {
    const levelEvent = {
      type: "character.leveled" as const,
      sessionId,
      seq: -1,
      ts,
      payload: {
        characterId: result.character.id,
        fromLevel: result.fromLevel,
        toLevel: result.toLevel,
        levelsGained: result.levelsGained,
        hpGain: result.hpGain,
      },
    };
    hub.broadcastToSession(sessionId, levelEvent);
    hub.broadcastToCentral(sessionId, levelEvent);
  }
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

  // ---- Character creation draft (guided/manual step-by-step build) ----

  // The catalogs a creation flow picks from.
  app.get<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/character-options",
    async (_req, reply) => {
      const options: CharacterOptionsResponse = listCharacterOptions();
      return reply.send(options);
    },
  );

  // Start (or fetch) this participant's draft.
  app.post<{ Params: { sessionId: string }; Body: StartCharacterDraftRequest }>(
    "/api/sessions/:sessionId/characters/draft",
    async (req, reply) => {
      const { participantId } = req.body;
      if (!participantId) {
        return reply.code(400).send({ error: "bad_request", message: "participantId required" });
      }
      try {
        const result = await startDraft(req.params.sessionId, participantId);
        const response: CharacterDraftResponse = result;
        return reply.code(201).send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Fetch the current draft.
  app.get<{ Params: { sessionId: string }; Querystring: { participantId?: string } }>(
    "/api/sessions/:sessionId/characters/draft",
    async (req, reply) => {
      const participantId = req.query.participantId;
      if (!participantId) {
        return reply.code(400).send({ error: "bad_request", message: "participantId required" });
      }
      try {
        const result = await getDraftStatus(req.params.sessionId, participantId);
        const response: CharacterDraftResponse = result;
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Apply a partial update (choose archetype, roll, assign, ancestry, picks, name).
  app.patch<{ Params: { sessionId: string }; Body: UpdateCharacterDraftRequest }>(
    "/api/sessions/:sessionId/characters/draft",
    async (req, reply) => {
      const { participantId, ...update } = req.body;
      if (!participantId) {
        return reply.code(400).send({ error: "bad_request", message: "participantId required" });
      }
      try {
        const result = await updateDraft(req.params.sessionId, participantId, update);
        const response: CharacterDraftResponse = result;
        return reply.send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Finalize the draft into a persisted character.
  app.post<{ Params: { sessionId: string }; Body: FinalizeCharacterDraftRequest }>(
    "/api/sessions/:sessionId/characters/draft/finalize",
    async (req, reply) => {
      const { participantId, name } = req.body;
      if (!participantId) {
        return reply.code(400).send({ error: "bad_request", message: "participantId required" });
      }
      try {
        const character = await finalizeDraft(req.params.sessionId, participantId, name);
        const response: SelectCharacterResponse = { character };
        return reply.code(201).send(response);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // ---- Progression (XP + leveling) ----

  // Grant XP to a character. Whether this levels them up depends on the
  // session's RulesProfile progression dial (xp vs. milestone).
  app.post<{
    Params: { sessionId: string; characterId: string };
    Body: AwardExperienceRequest;
  }>(
    "/api/sessions/:sessionId/characters/:characterId/xp",
    async (req, reply) => {
      const { amount } = req.body;
      if (typeof amount !== "number") {
        return reply.code(400).send({ error: "bad_request", message: "amount (number) required" });
      }
      try {
        const result: CharacterProgressionResponse = await awardExperience({
          sessionId: req.params.sessionId,
          characterId: req.params.characterId,
          amount,
        });
        await broadcastProgression(req.params.sessionId, result);
        return reply.send(result);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );

  // Explicitly bump a character up one level (a narrative milestone).
  app.post<{ Params: { sessionId: string; characterId: string } }>(
    "/api/sessions/:sessionId/characters/:characterId/level-up",
    async (req, reply) => {
      try {
        const result: CharacterProgressionResponse = await levelUp({
          sessionId: req.params.sessionId,
          characterId: req.params.characterId,
        });
        await broadcastProgression(req.params.sessionId, result);
        return reply.send(result);
      } catch (err) {
        return handleError(reply, err);
      }
    },
  );
}
