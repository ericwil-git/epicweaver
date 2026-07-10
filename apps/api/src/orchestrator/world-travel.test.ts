/**
 * Token-map slice 4 — world/scene-graph travel.
 *
 * Verifies the party starts at the world's start location, can travel to a
 * directly-connected location (swapping the tactical grid + placing heroes at
 * its entry), and that non-adjacent travel and travel during a fight are
 * rejected. Gated on DATABASE_URL.
 */

import { afterAll, describe, expect, it } from "vitest";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  buildSnapshot,
  createSession,
  joinSession,
  selectCharacter,
  startSession,
  transitionPhase,
} from "./session-service.js";
import { startCombat, travel } from "./combat-service.js";
import { withTransaction, closePool } from "../persistence/db.js";
import {
  getMapInstance,
  listCharacterInstances,
  updateCharacterInstanceHp,
} from "../persistence/combat.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function party(nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "World Night",
  );
  const adventureId = await ensureAshesAdventure(campaign.id);
  const session = await createSession(adventureId);
  const started = await startSession(session.id);
  const join = await joinSession({
    roomCode: started.roomCode,
    nickname: nick,
    deviceType: "iphone",
  });
  const character = await selectCharacter({
    sessionId: session.id,
    participantId: join.participant.id,
    archetypeKey: "guardian",
    name: nick,
  });
  await transitionPhase(session.id, "scene_intro");
  await transitionPhase(session.id, "exploration_turn");
  return { sessionId: session.id, character };
}

const heroPos = async (sessionId: string, characterId: string) =>
  (await listCharacterInstances(sessionId)).find(
    (i) => i.characterId === characterId,
  )?.position ?? null;

d("world/scene-graph travel", () => {
  afterAll(async () => {
    await closePool();
  });

  it("starts at the world's start location (the watchtower)", async () => {
    const { sessionId } = await party("Bran");
    const snap = await buildSnapshot(sessionId);
    expect(snap.world?.currentKey).toBe("watchtower");
    const here = snap.world?.locations.find((l) => l.current);
    expect(here?.key).toBe("watchtower");
    expect(here?.connections).toContain("old_road");
  });

  it("travels to a connected location and re-places heroes at its entry", async () => {
    const { sessionId, character } = await party("Cael");
    const world = await travel(sessionId, "old_road");
    expect(world.currentKey).toBe("old_road");

    const map = await getMapInstance(sessionId);
    expect(map).toBeTruthy();
    // The Old Road's entry zone starts at the west edge (x = 0).
    const pos = await heroPos(sessionId, character.id);
    expect(pos?.x).toBe(0);
    // Fog was seeded on arrival.
    expect(map!.revealed.length).toBeGreaterThan(0);
  });

  it("rejects travel to a non-adjacent location", async () => {
    const { sessionId } = await party("Wynn");
    // The watchtower connects to old_road + cellar, NOT greenhollow.
    await expect(travel(sessionId, "greenhollow")).rejects.toThrow(
      /travel there/i,
    );
  });

  it("blocks travel during an active fight", async () => {
    const { sessionId, character } = await party("Wren");
    await withTransaction((client) =>
      updateCharacterInstanceHp(client, sessionId, character.id, 500, false),
    );
    await startCombat(sessionId);
    await expect(travel(sessionId, "old_road")).rejects.toThrow(/fight/i);
  });
});
