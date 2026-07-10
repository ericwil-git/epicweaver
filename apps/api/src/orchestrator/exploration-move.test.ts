/**
 * Token-map slice 3 — exploration movement + fog-of-war.
 *
 * Verifies that entering exploration lays down the scene grid (heroes placed +
 * fog seeded), that a hero can walk their token outside combat, and that moving
 * reveals fog around the new tile. Gated on DATABASE_URL.
 */

import { afterAll, describe, expect, it } from "vitest";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  createSession,
  joinSession,
  selectCharacter,
  startSession,
  transitionPhase,
} from "./session-service.js";
import { moveToken } from "./combat-service.js";
import { closePool } from "../persistence/db.js";
import {
  getMapInstance,
  listCharacterInstances,
} from "../persistence/combat.js";
import { ashesMap } from "@epicweaver/seed-content";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function exploringHero(nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Explore Grid Night",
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
  // Entering exploration triggers ensureSceneMap (map + placement + fog seed).
  await transitionPhase(session.id, "exploration_turn");
  return { sessionId: session.id, character };
}

const heroPos = async (sessionId: string, characterId: string) =>
  (await listCharacterInstances(sessionId)).find(
    (i) => i.characterId === characterId,
  )?.position ?? null;

d("exploration movement + fog", () => {
  afterAll(async () => {
    await closePool();
  });

  it("lays down the scene grid with heroes placed and fog seeded", async () => {
    const { sessionId, character } = await exploringHero("Bran");
    const map = await getMapInstance(sessionId);
    expect(map).toBeTruthy();
    expect(map!.gridW).toBe(ashesMap.gridW);
    expect(map!.revealed.length).toBeGreaterThan(0);

    const pos = await heroPos(sessionId, character.id);
    expect(pos).toBeTruthy();
    expect(
      ashesMap.entryZone.some((z) => z.x === pos!.x && z.y === pos!.y),
    ).toBe(true);
  });

  it("walks a hero outside combat and reveals fog around the new tile", async () => {
    const { sessionId, character } = await exploringHero("Cael");
    const from = await heroPos(sessionId, character.id);
    const to = { x: from!.x + 1, y: from!.y }; // one clear tile east

    const view = await moveToken({ sessionId, actorId: character.id, to });
    expect(view).toBeNull(); // no combat view during exploration

    const now = await heroPos(sessionId, character.id);
    expect(now).toEqual(to);

    const map = await getMapInstance(sessionId);
    expect(map!.revealed).toContain(`${to.x},${to.y}`);
  });
});
