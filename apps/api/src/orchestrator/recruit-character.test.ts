/**
 * Character recruitment (campaign-scoped reuse).
 *
 * A hero created in one session of a campaign can be recruited into another
 * session of the same campaign: control passes to the recruiting participant,
 * the persistent sheet is reused, and a fresh per-session instance is spawned.
 * Gated on DATABASE_URL.
 */

import { afterAll, describe, expect, it } from "vitest";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  createSession,
  joinSession,
  listRecruitableCharacters,
  recruitCharacter,
  selectCharacter,
  startSession,
} from "./session-service.js";
import { listCharactersForSession } from "../persistence/sessions.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

d("Character recruitment — campaign-scoped reuse", () => {
  afterAll(async () => {
    await closePool();
  });

  it("recruits an existing campaign hero into a new session", async () => {
    const campaign = await createCampaign(
      "00000000-0000-0000-0000-000000000002",
      "Reunion Night",
    );
    const adventureId = await ensureAshesAdventure(campaign.id);

    // Session 1: create a hero the normal way.
    const s1 = await startSession((await createSession(adventureId)).id);
    const join1 = await joinSession({
      roomCode: s1.roomCode,
      nickname: "Thorn",
      deviceType: "iphone",
    });
    const hero = await selectCharacter({
      sessionId: s1.id,
      participantId: join1.participant.id,
      archetypeKey: "bladebound_guardian",
      name: "Thorn the Bold",
    });

    // Session 2 in the SAME campaign: a player recruits the existing hero.
    const s2 = await startSession((await createSession(adventureId)).id);
    const join2 = await joinSession({
      roomCode: s2.roomCode,
      nickname: "Player Two",
      deviceType: "iphone",
    });

    // The campaign roster is offered to the recruiting session.
    const available = await listRecruitableCharacters(s2.id);
    expect(available.map((c) => c.id)).toContain(hero.id);

    const recruited = await recruitCharacter({
      sessionId: s2.id,
      participantId: join2.participant.id,
      characterId: hero.id,
    });
    // Same persistent sheet — reused, not recreated.
    expect(recruited.id).toBe(hero.id);
    expect(recruited.name).toBe("Thorn the Bold");
    expect(recruited.campaignId).toBe(hero.campaignId);

    // The recruited hero now appears in session 2's roster at full HP.
    const roster2 = await listCharactersForSession(s2.id);
    const inRoster = roster2.find((c) => c.id === hero.id);
    expect(inRoster).toBeDefined();
    expect(inRoster!.maxHp).toBe(hero.maxHp);
  });
});
