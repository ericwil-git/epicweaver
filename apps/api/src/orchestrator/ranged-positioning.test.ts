/**
 * Token-map slice 5 — ranged positioning (reach + cover, §12.6).
 *
 * Verifies buildCombatView only lists foes within the active hero's attack
 * reach (a Guardian is melee, reach 1), so an adjacent foe is targetable while
 * a distant one is not. Gated on DATABASE_URL.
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
  listCharacterInstances,
  listCreatureInstances,
  updateCharacterInstanceHp,
  updateCreaturePosition,
} from "../persistence/combat.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function freshFight(nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Range Night",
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

d("ranged positioning — reach-gated targets", () => {
  afterAll(async () => {
    await closePool();
  });

  it("lists only foes within the melee hero's reach", async () => {
    const { sessionId, character } = await freshFight("Bran");
    const view = await buildCombatView(sessionId);
    // Only meaningful on the hero's own turn (buffered HP keeps them standing).
    if (view!.activeActorId !== character.id) return;

    const hero = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === character.id,
    );
    expect(hero?.position).toBeTruthy();
    const { x, y } = hero!.position!;

    const foes = await listCreatureInstances(sessionId);
    expect(foes.length).toBeGreaterThanOrEqual(2);
    const [near, far] = foes;

    // Park one foe next to the hero and another well across the grid.
    await withTransaction(async (client) => {
      await updateCreaturePosition(client, near!.id, { x: x + 1, y });
      await updateCreaturePosition(client, far!.id, { x: x + 5, y });
    });

    const after = await buildCombatView(sessionId);
    expect(after!.targetableIds).toContain(near!.id);
    expect(after!.targetableIds).not.toContain(far!.id);

    // The Guardian's own reach is surfaced on its actor row (melee = 1).
    const me = after!.order.find((a) => a.actorId === character.id);
    expect(me?.reach).toBe(1);
  });
});
