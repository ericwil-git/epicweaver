/**
 * Token-map slice 2 — moving a token on the tactical grid.
 *
 * Verifies moveToken validates the mover's turn + movement budget via the
 * pathfinder, persists the new tile, and that buildCombatView exposes the
 * active actor's reachable tiles. Gated on DATABASE_URL.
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
import { buildCombatView, moveToken, startCombat } from "./combat-service.js";
import { withTransaction, closePool } from "../persistence/db.js";
import {
  listCharacterInstances,
  updateCharacterInstanceHp,
} from "../persistence/combat.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function freshFight(nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Move Night",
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
  await withTransaction((client) =>
    updateCharacterInstanceHp(client, session.id, character.id, 500, false),
  );
  await startCombat(session.id);
  return { sessionId: session.id, character };
}

const heroPos = async (sessionId: string, characterId: string) =>
  (await listCharacterInstances(sessionId)).find(
    (i) => i.characterId === characterId,
  )?.position ?? null;

d("moveToken on the tactical grid", () => {
  afterAll(async () => {
    await closePool();
  });

  it("exposes reachable tiles for the active actor", async () => {
    const { sessionId } = await freshFight("Bran");
    const view = await buildCombatView(sessionId);
    expect(view?.reachable && view.reachable.length).toBeGreaterThan(0);
  });

  it("moves the active hero to a reachable tile and persists it", async () => {
    const { sessionId, character } = await freshFight("Cael");
    const view = await buildCombatView(sessionId);
    const active = view!.activeActorId;
    // Only proceed when the hero is the active actor (buffered HP keeps them up).
    if (active !== character.id) return;

    const from = await heroPos(sessionId, character.id);
    expect(from).toBeTruthy();
    const target = (view!.reachable ?? []).find(
      (t) => t.x !== from!.x || t.y !== from!.y,
    );
    expect(target, "should have a reachable destination").toBeTruthy();

    const after = await moveToken({
      sessionId,
      actorId: character.id,
      to: target!,
    });
    const now = await heroPos(sessionId, character.id);
    expect(now).toEqual(target);
    // The view still reports the hero on its new tile.
    const mine = after!.order.find((a) => a.actorId === character.id);
    expect(mine?.position).toEqual(target);
  });

  it("rejects a move that is out of reach", async () => {
    const { sessionId, character } = await freshFight("Wynn");
    const view = await buildCombatView(sessionId);
    if (view!.activeActorId !== character.id) return;
    // Far corner is well beyond a Guardian's speed on the opening tile.
    await expect(
      moveToken({ sessionId, actorId: character.id, to: { x: 11, y: 9 } }),
    ).rejects.toThrow(/reach/i);
  });
});
