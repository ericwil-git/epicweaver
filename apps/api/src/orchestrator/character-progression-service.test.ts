/**
 * Character progression — awarding XP and milestone level-ups.
 *
 * Exercises both RulesProfile dials via EPICWEAVER_RULES_PROFILE:
 *   - "standard" (xp): XP totals drive level-ups and HP gains.
 *   - "family" (milestone): XP accrues but only explicit level-ups change level.
 * Gated on DATABASE_URL.
 */

import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  createSession,
  joinSession,
  selectCharacter,
  startSession,
} from "./session-service.js";
import { awardExperience, levelUp } from "./character-progression-service.js";
import { getCharacter } from "../persistence/sessions.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function makeHero() {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000002",
    "Leveling Night",
  );
  const adventureId = await ensureAshesAdventure(campaign.id);
  const session = await startSession((await createSession(adventureId)).id);
  const join = await joinSession({
    roomCode: session.roomCode,
    nickname: "Grognak",
    deviceType: "iphone",
  });
  const hero = await selectCharacter({
    sessionId: session.id,
    participantId: join.participant.id,
    archetypeKey: "guardian",
    name: "Grognak the Green",
  });
  return { sessionId: session.id, hero };
}

d("Character progression — XP and leveling", () => {
  const prevProfile = process.env.EPICWEAVER_RULES_PROFILE;

  afterEach(() => {
    if (prevProfile === undefined) delete process.env.EPICWEAVER_RULES_PROFILE;
    else process.env.EPICWEAVER_RULES_PROFILE = prevProfile;
  });

  afterAll(async () => {
    await closePool();
  });

  it("levels up on the xp dial and bumps HP", async () => {
    process.env.EPICWEAVER_RULES_PROFILE = "standard";
    const { sessionId, hero } = await makeHero();
    expect(hero.level).toBe(1);
    expect(hero.experience ?? 0).toBe(0);

    // 100 XP == level 2 threshold on the default curve.
    const result = await awardExperience({
      sessionId,
      characterId: hero.id,
      amount: 100,
    });
    expect(result.leveledUp).toBe(true);
    expect(result.fromLevel).toBe(1);
    expect(result.toLevel).toBe(2);
    expect(result.levelsGained).toBe(1);
    expect(result.hpGain).toBe(5);
    expect(result.character.level).toBe(2);
    expect(result.character.experience).toBe(100);
    expect(result.character.maxHp).toBe(hero.maxHp + 5);
    expect(result.character.currentHp).toBe(hero.currentHp + 5);
    expect(result.progress.level).toBe(2);

    // Persisted.
    const persisted = await getCharacter(hero.id);
    expect(persisted!.level).toBe(2);
    expect(persisted!.experience).toBe(100);
    expect(persisted!.maxHp).toBe(hero.maxHp + 5);

    // A smaller grant that doesn't cross the next threshold: no level change.
    const again = await awardExperience({
      sessionId,
      characterId: hero.id,
      amount: 50,
    });
    expect(again.leveledUp).toBe(false);
    expect(again.character.level).toBe(2);
    expect(again.character.experience).toBe(150);
    expect(again.character.maxHp).toBe(hero.maxHp + 5);
  });

  it("accrues XP without leveling on the milestone dial, then levels up explicitly", async () => {
    process.env.EPICWEAVER_RULES_PROFILE = "family";
    const { sessionId, hero } = await makeHero();

    // XP accrues but level does not move under the milestone dial.
    const grant = await awardExperience({
      sessionId,
      characterId: hero.id,
      amount: 100,
    });
    expect(grant.leveledUp).toBe(false);
    expect(grant.character.level).toBe(1);
    expect(grant.character.experience).toBe(100);
    expect(grant.character.maxHp).toBe(hero.maxHp);

    // Explicit milestone level-up bumps one level and HP.
    const bump = await levelUp({ sessionId, characterId: hero.id });
    expect(bump.leveledUp).toBe(true);
    expect(bump.character.level).toBe(2);
    expect(bump.hpGain).toBe(5);
    expect(bump.character.maxHp).toBe(hero.maxHp + 5);
    // XP stays consistent with the new level (>= level-2 threshold).
    expect(bump.character.experience).toBeGreaterThanOrEqual(100);
  });
});
