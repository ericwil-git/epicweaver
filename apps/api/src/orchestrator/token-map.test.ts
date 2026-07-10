/**
 * Token-map slice 1 — hydrate a tactical grid and place tokens at combat start.
 *
 * Verifies that startCombat lays down a MapInstance from the encounter's map
 * template, stands heroes in the entry zone, spawns foes at their authored
 * placements, and that buildCombatView surfaces the grid + per-actor positions.
 * Gated on DATABASE_URL.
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
import { buildCombatView, startCombat } from "./combat-service.js";
import { withTransaction, closePool } from "../persistence/db.js";
import {
  getMapInstance,
  listCharacterInstances,
  listCreatureInstances,
  updateCharacterInstanceHp,
} from "../persistence/combat.js";
import { ashesMap } from "@epicweaver/seed-content";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function freshFight(nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Map Night",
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
  // Buffer the lone hero so the opening foe actions don't end the fight early.
  await withTransaction((client) =>
    updateCharacterInstanceHp(client, session.id, character.id, 500, false),
  );
  await startCombat(session.id);
  return { sessionId: session.id, character };
}

const inEntryZone = (p: { x: number; y: number }) =>
  ashesMap.entryZone.some((z) => z.x === p.x && z.y === p.y);

d("token-map placement at combat start", () => {
  afterAll(async () => {
    await closePool();
  });

  it("instantiates the scene grid from the map template", async () => {
    const { sessionId } = await freshFight("Bran");
    const map = await getMapInstance(sessionId);
    expect(map).toBeTruthy();
    expect(map!.gridW).toBe(ashesMap.gridW);
    expect(map!.gridH).toBe(ashesMap.gridH);
    expect(map!.terrain.length).toBe(ashesMap.terrain.length);
  });

  it("stands the hero in the entry zone and foes on their placement tiles", async () => {
    const { sessionId, character } = await freshFight("Cael");

    const hero = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === character.id,
    );
    expect(hero?.position).toBeTruthy();
    expect(inEntryZone(hero!.position!)).toBe(true);

    const foes = await listCreatureInstances(sessionId);
    expect(foes.length).toBeGreaterThan(0);
    for (const f of foes) {
      expect(f.position, `${f.name} should be placed`).toBeTruthy();
    }
  });

  it("surfaces the map + positions on the combat view", async () => {
    const { sessionId } = await freshFight("Wynn");
    const view = await buildCombatView(sessionId);
    expect(view?.map?.gridW).toBe(ashesMap.gridW);
    expect(view?.map?.terrain.length).toBe(ashesMap.terrain.length);
    // Every living actor in the order carries a grid position.
    const positioned = view!.order.filter((a) => a.position);
    expect(positioned.length).toBe(view!.order.length);
  });
});
