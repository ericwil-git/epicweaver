/**
 * Session lifecycle orchestration (Phase 2).
 *
 * Every phase transition is validated by the phase machine and recorded as a
 * game_event, so the event log fully reconstructs session state.
 */

import {
  ashesArchetypes,
  ashesWorld,
} from "@epicweaver/seed-content";
import type {
  Character,
  ParticipantSession,
  Session,
  SessionPhase,
  SessionSnapshot,
  WorldView,
} from "@epicweaver/shared-types";
import { withTransaction } from "../persistence/db.js";
import { appendEvent, replayEvents } from "../persistence/event-log.js";
import { generateRoomCode } from "../persistence/room-code.js";
import {
  getAdventureMeta,
  getParticipantByClient,
  getCharacter,
  getSession,
  getSessionByRoomCode,
  assignCharacterToPlayer,
  insertCharacter,
  insertParticipant,
  insertPlayer,
  insertSession,
  listCampaignCharacters,
  listCharactersForSession,
  listParticipants,
  getSessionLocationKey,
  updateSessionPhase,
} from "../persistence/sessions.js";
import { assertTransition, PhaseError } from "./phase-machine.js";
import { ensureCharacterInstance } from "../persistence/combat.js";
import { getActiveHub } from "../realtime/active-hub.js";
import { makeEphemeralEvent } from "../realtime/envelope.js";

export class SessionError extends Error {
  override readonly name = "SessionError";
  constructor(
    message: string,    readonly statusCode = 400,
  ) {
    super(message);
  }
}

/** Create a session for an adventure with a unique room code, phase=created. */
export async function createSession(adventureId: string): Promise<Session> {
  return withTransaction(async (client) => {
    // Retry room-code generation on the rare unique collision.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const roomCode = generateRoomCode();
      const existing = await getSessionByRoomCode(roomCode);
      if (!existing) {
        const session = await insertSession(client, adventureId, roomCode);
        await appendEvent(client, session.id, "session.created", {
          adventureId,
          roomCode,
        });
        return session;
      }
    }
    throw new SessionError("Could not allocate a unique room code", 500);
  });
}

/** Advance a session to a new phase, validating and logging the transition. */
export async function transitionPhase(
  sessionId: string,
  to: SessionPhase,
): Promise<Session> {
  const { updated, previousPhase } = await withTransaction(async (client) => {
    const session = await getSession(sessionId);
    if (!session) throw new SessionError("Session not found", 404);
    try {
      assertTransition(session.phase, to);
    } catch (err) {
      if (err instanceof PhaseError) throw new SessionError(err.message, 409);
      throw err;
    }
    const status =
      to === "ended" ? "ended" : to === "paused" ? "paused" : "active";
    const result = await updateSessionPhase(client, sessionId, to, status);
    await appendEvent(client, sessionId, "session.phase", {
      phase: to,
      previousPhase: session.phase,
    });
    return { updated: result, previousPhase: session.phase };
  });

  // Notify every connected device so the phase (and any phase-gated UI) updates
  // live, without needing a manual refresh.
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("session.phase", sessionId, {
      phase: to,
      previousPhase,
    }),
  );

  // Entering exploration lays down the scene's tactical grid (idempotent) so the
  // party can move around and reveal fog before any fight breaks out.
  if (to === "exploration_turn") {
    const { ensureSceneMap } = await import("./combat-service.js");
    await ensureSceneMap(sessionId).catch(() => {
      /* scene grid is best-effort; never block the phase change */
    });
  }

  return updated;
}

export async function startSession(sessionId: string): Promise<Session> {
  return transitionPhase(sessionId, "lobby");
}

export async function pauseSession(sessionId: string): Promise<Session> {
  return transitionPhase(sessionId, "paused");
}

export async function endSession(sessionId: string): Promise<Session> {
  return transitionPhase(sessionId, "ended");
}

export interface JoinResult {
  session: Session;
  participant: ParticipantSession;
}

/** Join a session by room code, creating a player + participant record. */
export async function joinSession(args: {
  roomCode: string;
  nickname: string;
  deviceType: "iphone" | "central" | "laptop";
  clientId?: string;
}): Promise<JoinResult> {
  const session = await getSessionByRoomCode(args.roomCode.toUpperCase());
  if (!session) throw new SessionError("Room not found", 404);
  if (session.status === "ended") {
    throw new SessionError("Session has ended", 409);
  }

  const adventure = await getAdventureMeta(session.adventureId);
  if (!adventure) throw new SessionError("Adventure not found", 404);

  // Reuse the existing participant for a returning device so refreshes and
  // reconnects don't create duplicates.
  const existing = args.clientId
    ? await getParticipantByClient(session.id, args.clientId)
    : null;

  return withTransaction(async (client) => {
    let participant = existing;
    if (!participant) {
      const campaignId = await resolveCampaignId(session.adventureId);
      const playerId = await insertPlayer(client, campaignId, args.nickname);
      participant = await insertParticipant(client, {
        sessionId: session.id,
        playerId,
        deviceType: args.deviceType,
        clientId: args.clientId,
      });
      await appendEvent(client, session.id, "participant.joined", {
        participantId: participant.id,
        nickname: args.nickname,
        deviceType: args.deviceType,
      });
    }

    // Move lobby → character_select on the first player join.
    let current = session;
    if (session.phase === "lobby" && args.deviceType === "iphone") {
      current = await updateSessionPhase(
        client,
        session.id,
        "character_select",
        "active",
      );
      await appendEvent(client, session.id, "session.phase", {
        phase: "character_select",
        previousPhase: "lobby",
      });
    }

    return { session: current, participant };
  });
}

/** Select a starter archetype, creating the character for the participant. */
export async function selectCharacter(args: {
  sessionId: string;
  participantId: string;
  archetypeKey: string;
  name: string;
}): Promise<Character> {
  const archetype = ashesArchetypes.find((a) => a.key === args.archetypeKey);
  if (!archetype) throw new SessionError("Unknown archetype", 400);

  const participants = await listParticipants(args.sessionId);
  const participant = participants.find((p) => p.id === args.participantId);
  if (!participant) throw new SessionError("Participant not found", 404);

  const campaignId = await resolveCampaignId(
    (await getSession(args.sessionId))!.adventureId,
  );

  return withTransaction(async (client) => {
    const character = await insertCharacter(client, {
      playerId: participant.playerId,
      campaignId,
      name: args.name,
      archetype: archetype.name,
      attributes: archetype.attributes,
      skills: {},
      maxHp: archetype.maxHp,
      currentHp: archetype.maxHp,
      defense: archetype.defense,
      movement: archetype.movement,
      abilities: archetype.abilities,
      inventory: archetype.inventory ?? [],
      level: 1,
    });
    await appendEvent(client, args.sessionId, "character.selected", {
      participantId: participant.id,
      characterId: character.id,
      archetype: archetype.key,
    });
    // Give the character a per-session runtime instance at full HP. Combat
    // mutates this instance; the persistent sheet stays pristine.
    await ensureCharacterInstance(client, {
      sessionId: args.sessionId,
      characterId: character.id,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
    });
    return character;
  });
}

/**
 * The campaign's roster of existing characters a participant may recruit into
 * this session (reuse scope = campaign).
 */
export async function listRecruitableCharacters(
  sessionId: string,
): Promise<Character[]> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);
  const campaignId = await resolveCampaignId(session.adventureId);
  return listCampaignCharacters(campaignId);
}

/**
 * Recruit an existing campaign character into this session: hand control to the
 * requesting participant and give the hero a fresh per-session instance at full
 * HP. The persistent sheet (attributes, gear, level) is reused as-is.
 */
export async function recruitCharacter(args: {
  sessionId: string;
  participantId: string;
  characterId: string;
}): Promise<Character> {
  const session = await getSession(args.sessionId);
  if (!session) throw new SessionError("Session not found", 404);

  const participants = await listParticipants(args.sessionId);
  const participant = participants.find((p) => p.id === args.participantId);
  if (!participant) throw new SessionError("Participant not found", 404);

  const character = await getCharacter(args.characterId);
  if (!character) throw new SessionError("Character not found", 404);

  const campaignId = await resolveCampaignId(session.adventureId);
  if (character.campaignId !== campaignId) {
    // Reuse is campaign-scoped: a hero belongs to its campaign's roster.
    throw new SessionError("Character is not in this campaign", 403);
  }

  return withTransaction(async (client) => {
    const recruited = await assignCharacterToPlayer(
      client,
      character.id,
      participant.playerId,
    );
    if (!recruited) throw new SessionError("Character not found", 404);
    await appendEvent(client, args.sessionId, "character.recruited", {
      participantId: participant.id,
      characterId: recruited.id,
    });
    // Fresh per-session instance at full HP (injuries reset each session).
    await ensureCharacterInstance(client, {
      sessionId: args.sessionId,
      characterId: recruited.id,
      currentHp: recruited.maxHp,
      maxHp: recruited.maxHp,
    });
    return recruited;
  });
}

/** Build a full snapshot for a (re)joining participant (§16.4 session.state). */
/** Project the world graph for clients, marking the party's current location. */
export function worldViewFor(currentKey: string): WorldView {
  return {
    currentKey,
    locations: ashesWorld.locations.map((l) => ({
      key: l.key,
      name: l.name,
      blurb: l.blurb,
      connections: l.connections,
      current: l.key === currentKey,
    })),
  };
}

export async function buildSnapshot(
  sessionId: string,
): Promise<SessionSnapshot> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);
  const adventure = await getAdventureMeta(session.adventureId);
  if (!adventure) throw new SessionError("Adventure not found", 404);
  const [participants, characters] = await Promise.all([
    listParticipants(sessionId),
    listCharactersForSession(sessionId),
  ]);
  const { buildCombatView } = await import("./combat-service.js");
  const combat = await buildCombatView(sessionId);
  const { resolveRulesProfile } = await import("./rules-profile.js");
  const profile = resolveRulesProfile(sessionId);

  // Overlay per-session runtime state (live HP + conditions + tile) onto the
  // persistent sheets so support heals/buffs and grid position are visible even
  // when no combat view is active (exploration).
  const { listCharacterInstances, getMapInstance } = await import(
    "../persistence/combat.js"
  );
  const [instances, mapInstance, locationKey] = await Promise.all([
    listCharacterInstances(sessionId),
    getMapInstance(sessionId),
    getSessionLocationKey(sessionId),
  ]);
  const instByChar = new Map(instances.map((i) => [i.characterId, i] as const));
  const overlaidCharacters = characters.map((c) => {
    const inst = instByChar.get(c.id);
    return inst
      ? {
          ...c,
          currentHp: inst.currentHp,
          conditions: inst.conditions,
          ...(inst.position ? { position: inst.position } : {}),
        }
      : c;
  });

  return {
    session,
    adventure: {
      id: adventure.id,
      title: adventure.title,
      tone: adventure.tone as SessionSnapshot["adventure"]["tone"],
    },
    safety: adventure.safetyProfile as unknown as SessionSnapshot["safety"],
    participants,
    characters: overlaidCharacters,
    combat,
    ...(mapInstance
      ? {
          map: {
            gridW: mapInstance.gridW,
            gridH: mapInstance.gridH,
            terrain: mapInstance.terrain,
            revealed: mapInstance.revealed,
          },
        }
      : {}),
    world: worldViewFor(locationKey ?? ashesWorld.start),
    currentSceneId: session.currentSceneId,
    lastSeq: session.lastSeq,
    rules: {
      presentation: profile.presentation,
      progression: profile.progression,
    },
  };
}

/** Replay events for resync (§16.5). */
export async function resync(sessionId: string, lastSeq: number) {
  return replayEvents(sessionId, lastSeq);
}

async function resolveCampaignId(adventureId: string): Promise<string> {
  const { queryOne } = await import("../persistence/db.js");
  const row = await queryOne<{ campaign_id: string }>(
    `select campaign_id from adventure where id = $1`,
    [adventureId],
  );
  if (!row) throw new SessionError("Adventure not found", 404);
  return row.campaign_id;
}

export { resolveCampaignId };
