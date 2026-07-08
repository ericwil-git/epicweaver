/**
 * Slice 1 — Initiative & turn tracker (§12.4).
 *
 * Drives a session to exploration, starts combat, and verifies the turn order,
 * round advance on wrap, and combat teardown. Gated on DATABASE_URL.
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
import {
  advanceCombatTurn,
  endCombat,
  startCombat,
} from "./combat-service.js";
import { getSession } from "../persistence/sessions.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

d("Combat — initiative & turn tracker", () => {
  afterAll(async () => {
    await closePool();
  });

  it("starts combat, advances turns, and ends", async () => {
    const campaign = await createCampaign(
      "00000000-0000-0000-0000-000000000001",
      "Combat Night",
    );
    const adventureId = await ensureAshesAdventure(campaign.id);
    const session = await createSession(adventureId);
    const started = await startSession(session.id);

    const join1 = await joinSession({
      roomCode: started.roomCode,
      nickname: "Thorn",
      deviceType: "iphone",
    });
    const join2 = await joinSession({
      roomCode: started.roomCode,
      nickname: "Mira",
      deviceType: "iphone",
    });
    await selectCharacter({
      sessionId: session.id,
      participantId: join1.participant.id,
      archetypeKey: "bladebound_guardian",
      name: "Thorn",
    });
    await selectCharacter({
      sessionId: session.id,
      participantId: join2.participant.id,
      archetypeKey: "ember_adept",
      name: "Mira",
    });
    await transitionPhase(session.id, "scene_intro");
    await transitionPhase(session.id, "exploration_turn");

    // Start combat: both heroes plus seeded enemies enter initiative.
    const combat = await startCombat(session.id);
    expect(combat.active).toBe(true);
    expect(combat.round).toBe(1);
    expect(combat.order.length).toBeGreaterThanOrEqual(2);
    // Turn order is sorted by initiative, high to low.
    for (let i = 1; i < combat.order.length; i += 1) {
      expect(combat.order[i - 1]!.initiative).toBeGreaterThanOrEqual(
        combat.order[i]!.initiative,
      );
    }
    // Both heroes are present in the order.
    const heroNames = combat.order
      .filter((a) => a.kind === "character")
      .map((a) => a.name)
      .sort();
    expect(heroNames).toEqual(["Mira", "Thorn"]);
    // Session moved into the combat_turn phase.
    expect((await getSession(session.id))!.phase).toBe("combat_turn");
    // The first actor in the order is active.
    expect(combat.activeActorId).toBe(combat.order[0]!.actorId);

    // Advancing through the whole order once returns to the top and bumps round.
    let view = combat;
    for (let i = 0; i < combat.order.length; i += 1) {
      view = await advanceCombatTurn(session.id);
    }
    expect(view.round).toBe(2);
    expect(view.activeActorId).toBe(combat.order[0]!.actorId);

    // End combat returns to exploration.
    const ended = await endCombat(session.id);
    expect(ended.active).toBe(false);
    expect((await getSession(session.id))!.phase).toBe("exploration_turn");
  });
});
