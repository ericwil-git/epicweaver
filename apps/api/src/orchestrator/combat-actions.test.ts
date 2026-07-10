/**
 * Generalized combat actions — weapons and abilities/spells (Slice 1).
 *
 * Verifies that a hero can, on their turn, use a named weapon or a granted
 * ability: attacks resolve like a strike (with the action's damage + to-hit),
 * heals restore the caster's HP (capped at max), and abilities without a
 * combat effect are rejected. Gated on DATABASE_URL.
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
import { startCombat, useAction } from "./combat-service.js";
import { advanceCombatTurn } from "./combat-service.js";
import { withTransaction, closePool } from "../persistence/db.js";
import {
  listCharacterInstances,
  listCreatureInstances,
  updateCharacterInstanceHp,
  updateCreatureConditions,
} from "../persistence/combat.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

/** Spin up a fresh session with one hero, drive to combat, return handles. */
async function freshFight(archetypeKey: string, nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Action Night",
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
    archetypeKey,
    name: nick,
  });
  await transitionPhase(session.id, "scene_intro");
  await transitionPhase(session.id, "exploration_turn");
  // Combat is lethal to a lone hero; buffer their HP so the fight
  // deterministically opens on their turn rather than a defeat during the
  // opening foe actions.
  await withTransaction((client) =>
    updateCharacterInstanceHp(client, session.id, character.id, 500, false),
  );
  const view = await startCombat(session.id);
  const foe = view.order.find((a) => a.kind === "creature" && !a.defeated);
  return { sessionId: session.id, characterId: character.id, foeId: foe?.actorId };
}

d("Combat actions — weapons & abilities", () => {
  afterAll(async () => {
    await closePool();
  });

  it("uses a named ability (Shield Break) as an attack on a foe", async () => {
    const { sessionId, characterId, foeId } = await freshFight("guardian", "Bran");
    expect(foeId).toBeTruthy();
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "ability",
      ref: "shield_break",
      targetId: foeId,
    });
    expect(outcome.kind).toBe("attack");
    expect(outcome.actionName).toBe("Shield Break");
    expect(typeof outcome.damage).toBe("number");
    expect(outcome.targetName.length).toBeGreaterThan(0);
  });

  it("uses a specific wielded weapon by id", async () => {
    const { sessionId, characterId, foeId } = await freshFight("guardian", "Cael");
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "weapon",
      ref: "warded_blade",
      targetId: foeId,
    });
    expect(outcome.kind).toBe("attack");
    expect(outcome.actionName).toBe("Warded Blade");
    expect(typeof outcome.damage).toBe("number");
  });

  it("uses the secondary weapon by id", async () => {
    const { sessionId, characterId, foeId } = await freshFight("guardian", "Gair");
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "weapon",
      ref: "watch_crossbow",
      targetId: foeId,
    });
    expect(outcome.kind).toBe("attack");
    expect(outcome.actionName).toBe("Watch Crossbow");
    expect(typeof outcome.damage).toBe("number");
  });

  it("uses the default weapon when no ref is given", async () => {
    const { sessionId, characterId, foeId } = await freshFight("guardian", "Dara");
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "weapon",
      targetId: foeId,
    });
    expect(outcome.kind).toBe("attack");
    expect(outcome.actionName).toBe("attack");
  });

  it("rejects an ability with no combat effect", async () => {
    // Cunning Action is authored without an `effect`, so it isn't a usable action.
    const { sessionId, characterId, foeId } = await freshFight("rogue", "Eda");
    await expect(
      useAction({
        sessionId,
        attackerId: characterId,
        kind: "ability",
        ref: "cunning_action",
        targetId: foeId,
      }),
    ).rejects.toThrow(/combat action/);
  });

  it("applies a defensive buff (Guardian's Vow → guarded) to the caster", async () => {
    const { sessionId, characterId } = await freshFight("guardian", "Gar");
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "ability",
      ref: "guardians_vow",
      targetId: characterId,
    });
    expect(outcome.kind).toBe("buff");
    expect(outcome.actionName).toBe("Guardian's Vow");
    expect(outcome.condition).toBe("guarded");
    expect(outcome.targetName).toBe("Gar");
    // The condition is persisted on the caster's per-session instance.
    const inst = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === characterId,
    )!;
    expect(inst.conditions.some((c) => c.condition === "guarded")).toBe(true);
  });

  it("afflicts a foe with a debuff (Snaring Vines → staggered)", async () => {
    const { sessionId, characterId, foeId } = await freshFight("warden", "Ivy");
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "ability",
      ref: "snaring_vines",
      targetId: foeId,
    });
    expect(outcome.kind).toBe("debuff");
    expect(outcome.actionName).toBe("Snaring Vines");
    expect(outcome.condition).toBe("staggered");
    // The condition is persisted on the foe's creature instance.
    const foe = (await listCreatureInstances(sessionId)).find((c) => c.id === foeId)!;
    expect(foe.conditions.some((c) => c.condition === "staggered")).toBe(true);
  });

  it("bleeding deals damage at the start of the afflicted foe's turn", async () => {
    const { sessionId, foeId } = await freshFight("guardian", "Jax");
    // Afflict a foe with bleeding directly, then pass the hero's turn so the
    // round comes around to the foe (its bleed ticks at its own turn start).
    await withTransaction((client) =>
      updateCreatureConditions(client, foeId!, [
        { condition: "bleeding", remainingRounds: 2, tickDamage: 2 },
      ]),
    );
    const before = (await listCreatureInstances(sessionId)).find((c) => c.id === foeId)!;
    await advanceCombatTurn(sessionId);
    const after = (await listCreatureInstances(sessionId)).find((c) => c.id === foeId)!;
    // Foes never damage each other, so the only change to this foe's HP is its
    // own bleed (the hero is HP-buffered and can't be reached to skew it).
    expect(after.currentHp).toBe(before.currentHp - 2);
    expect(
      after.conditions.find((c) => c.condition === "bleeding")?.remainingRounds,
    ).toBe(1);
  });

  it("heals the caster with a heal ability, capped at max HP", async () => {
    const { sessionId, characterId } = await freshFight("warden", "Fenn");
    // Read the warden's per-session instance and pin it to max-1 so the heal is
    // capped to exactly 1 point (mend heals 2d6+3 ≥ 5, so min(1, roll) === 1).
    const before = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === characterId,
    )!;
    await withTransaction((client) =>
      updateCharacterInstanceHp(
        client,
        sessionId,
        characterId,
        before.maxHp - 1,
        false,
      ),
    );
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "ability",
      ref: "mend_wounds",
    });
    expect(outcome.kind).toBe("heal");
    expect(outcome.actionName).toBe("Mend Wounds");
    expect(outcome.healed).toBe(1);
  });

  it("heals a chosen ally by targetId (routes to that instance)", async () => {
    const { sessionId, characterId } = await freshFight("warden", "Isolde");
    // Wound the warden and heal via an explicit targetId — mend_wounds now
    // targets an ally, so it must resolve the target from the roster rather
    // than defaulting to the caster's implicit id.
    const before = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === characterId,
    )!;
    await withTransaction((client) =>
      updateCharacterInstanceHp(
        client,
        sessionId,
        characterId,
        before.maxHp - 4,
        false,
      ),
    );
    const { outcome } = await useAction({
      sessionId,
      attackerId: characterId,
      kind: "ability",
      ref: "mend_wounds",
      targetId: characterId,
    });
    expect(outcome.kind).toBe("heal");
    expect(outcome.targetName).toBe("Isolde");
    expect(outcome.healed).toBe(4);
  });
});
