/**
 * Slice 1+2 — Initiative, turn tracker, and attack resolution (§12.4, §12.6).
 *
 * Drives a session to exploration, starts combat, then has heroes attack until
 * combat resolves (victory or defeat) — verifying damage, enemy auto-turns, and
 * teardown. Gated on DATABASE_URL.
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
import { attack, startCombat } from "./combat-service.js";
import { getCharacter, getSession } from "../persistence/sessions.js";
import { closePool } from "../persistence/db.js";
import type { CombatView } from "@epicweaver/shared-types";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

d("Combat — initiative, turns, and attacks", () => {
  afterAll(async () => {
    await closePool();
  });

  it("starts combat, resolves attacks, and ends", async () => {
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

    // Start combat: heroes + seeded enemies, initiative rolled, first hero active.
    let view: CombatView = await startCombat(session.id);
    expect(view.active).toBe(true);
    expect(view.order.length).toBeGreaterThanOrEqual(2);
    // We always hand the initiative to a living hero.
    const active = view.order.find((a) => a.actorId === view.activeActorId);
    expect(active?.kind).toBe("character");
    // Both heroes are present in the order.
    const heroNames = view.order
      .filter((a) => a.kind === "character")
      .map((a) => a.name)
      .sort();
    expect(heroNames).toEqual(["Mira", "Thorn"]);
    expect((await getSession(session.id))!.phase).toBe("combat_turn");

    // Heroes keep attacking the first living foe until combat resolves.
    for (let i = 0; i < 100 && view.active; i += 1) {
      const attacker = view.activeActorId;
      const foe = view.order.find((a) => a.kind === "creature" && !a.defeated);
      if (!attacker || !foe) break;
      const res = await attack(session.id, attacker, foe.actorId);
      // Every attack reports a concrete outcome for the attacker.
      expect(typeof res.outcome.damage).toBe("number");
      expect(res.outcome.targetName.length).toBeGreaterThan(0);
      view = res.combat;
    }

    // Combat resolved (someone won) and the session returned to exploration.
    expect(view.active).toBe(false);
    expect((await getSession(session.id))!.phase).toBe("exploration_turn");
    const allFoesDown = view.order
      .filter((a) => a.kind === "creature")
      .every((a) => a.defeated);
    const allHeroesDown = view.order
      .filter((a) => a.kind === "character")
      .every((a) => a.defeated);
    expect(allFoesDown || allHeroesDown).toBe(true);

    // The persistent character sheet is never scarred by combat: HP lives on
    // the per-session instance, so every hero's sheet stays at full HP even
    // if their instance was wounded or downed during the fight.
    const heroIds = view.order
      .filter((a) => a.kind === "character")
      .map((a) => a.actorId);
    for (const heroId of heroIds) {
      const sheet = await getCharacter(heroId);
      expect(sheet).not.toBeNull();
      expect(sheet!.currentHp).toBe(sheet!.maxHp);
    }
  });
});
