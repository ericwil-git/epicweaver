/**
 * Exploration support actions — heals and self/ally wards used outside combat.
 *
 * Verifies a hero can, during exploration (no active combat), heal a per-session
 * instance and raise a scene-duration ward, and that combat-only actions (attacks,
 * enemy debuffs) and in-combat use are rejected. Gated on DATABASE_URL.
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
import { useExplorationAction } from "./exploration-service.js";
import { startCombat } from "./combat-service.js";
import { withTransaction, closePool } from "../persistence/db.js";
import {
  listCharacterInstances,
  updateCharacterInstanceHp,
} from "../persistence/combat.js";
import type { AbilityDef, Character } from "@epicweaver/shared-types";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

/** Fresh session with one hero, parked in exploration (no combat). */
async function exploringHero(archetypeKey: string, nick: string): Promise<{
  sessionId: string;
  character: Character;
}> {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Exploration Night",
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
  return { sessionId: session.id, character };
}

const findEffect = (c: Character, pred: (a: AbilityDef) => boolean) =>
  c.abilities.find(pred);

d("useExplorationAction", () => {
  afterAll(async () => {
    await closePool();
  });

  it("heals a wounded hero's instance out of combat", async () => {
    const { sessionId, character } = await exploringHero("warden", "Wynn");
    const heal = findEffect(character, (a) => a.effect?.kind === "heal");
    expect(heal, "warden should have a heal ability").toBeTruthy();

    // Wound the instance by exactly 1 so the (clamped) heal restores exactly 1.
    await withTransaction((client) =>
      updateCharacterInstanceHp(
        client,
        sessionId,
        character.id,
        character.maxHp - 1,
        false,
      ),
    );

    const { outcome } = await useExplorationAction({
      sessionId,
      actorId: character.id,
      ref: heal!.id,
    });
    expect(outcome.kind).toBe("heal");
    expect(outcome.healed).toBe(1);

    const inst = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === character.id,
    );
    expect(inst?.currentHp).toBe(character.maxHp);
  });

  it("raises a self ward (scene-duration condition) out of combat", async () => {
    const { sessionId, character } = await exploringHero("guardian", "Bran");
    const buff = findEffect(
      character,
      (a) => a.effect?.kind === "buff" && a.effect.target !== "enemy",
    );
    expect(buff, "guardian should have a self/ally buff").toBeTruthy();

    const { outcome } = await useExplorationAction({
      sessionId,
      actorId: character.id,
      ref: buff!.id,
    });
    expect(outcome.kind).toBe("buff");
    expect(outcome.condition).toBeTruthy();

    const inst = (await listCharacterInstances(sessionId)).find(
      (i) => i.characterId === character.id,
    );
    expect(inst?.conditions.some((c) => c.condition === outcome.condition)).toBe(
      true,
    );
  });

  it("rejects an attack ability outside combat", async () => {
    const { sessionId, character } = await exploringHero("guardian", "Cael");
    const atk = findEffect(character, (a) => a.effect?.kind === "attack");
    expect(atk, "guardian should have an attack ability").toBeTruthy();
    await expect(
      useExplorationAction({ sessionId, actorId: character.id, ref: atk!.id }),
    ).rejects.toThrow(/combat/i);
  });

  it("rejects support use during active combat", async () => {
    const { sessionId, character } = await exploringHero("warden", "Wren");
    const heal = findEffect(character, (a) => a.effect?.kind === "heal");
    // Buffer HP so the opening foe actions don't defeat the lone hero.
    await withTransaction((client) =>
      updateCharacterInstanceHp(client, sessionId, character.id, 500, false),
    );
    await startCombat(sessionId);
    await expect(
      useExplorationAction({ sessionId, actorId: character.id, ref: heal!.id }),
    ).rejects.toThrow(/fight/i);
  });
});
