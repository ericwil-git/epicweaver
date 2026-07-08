/**
 * AI text-loop integration test (§17 acceptance, Phase 5).
 *
 * Drives a real utterance through the full pipeline against the DB: intent →
 * validated engine check → narration → safety scan → persisted events. Uses the
 * deterministic MockModelGateway. Gated on DATABASE_URL.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  createSession,
  joinSession,
  selectCharacter,
  startSession,
  transitionPhase,
} from "./session-service.js";
import { runUtteranceTurn } from "./turn-loop.js";
import { writeRecap } from "./recap.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

d("AI text loop", () => {
  let sessionId: string;
  let participantId: string;

  beforeAll(async () => {
    const campaign = await createCampaign("00000000-0000-0000-0000-000000000001", "Loop Test");
    const adventureId = await ensureAshesAdventure(campaign.id);
    const session = await createSession(adventureId);
    await startSession(session.id);
    sessionId = session.id;

    const join = await joinSession({ roomCode: session.roomCode, nickname: "Thorn", deviceType: "iphone" });
    participantId = join.participant.id;
    await selectCharacter({
      sessionId,
      participantId,
      archetypeKey: "bladebound_guardian",
      name: "Thorn",
    });
    // Advance into an exploration turn where utterances are legal.
    await transitionPhase(sessionId, "scene_intro");
    await transitionPhase(sessionId, "exploration_turn");
  });

  afterAll(async () => {
    await closePool();
  });

  it("resolves an exploration check and narrates the confirmed result", async () => {
    const result = await runUtteranceTurn(sessionId, participantId, "I inspect the glowing cache for runes");
    expect(result.check).not.toBeNull();
    expect(result.check!.total).toBeGreaterThan(0);
    expect(["success", "failure", "critical_success", "critical_failure"]).toContain(
      result.check!.outcome,
    );
    expect(result.narration).toContain("Thorn");
  });

  it("never leaks the sealed-cache secret in narration", async () => {
    for (let i = 0; i < 5; i += 1) {
      const result = await runUtteranceTurn(sessionId, participantId, "I recall the lore of the runes");
      expect(result.narration.toLowerCase()).not.toContain("ember-spirit");
      expect(result.narration.toLowerCase()).not.toContain("must stay closed");
    }
  });

  it("asks for clarification on an empty utterance without running mechanics", async () => {
    const result = await runUtteranceTurn(sessionId, participantId, "");
    expect(result.check).toBeNull();
    expect(result.clarification).not.toBeNull();
  });

  it("writes a family-safe recap with a next hook", async () => {
    const recap = await writeRecap(sessionId);
    expect(recap.summary).toContain("Ashes of the Old Watch");
    expect(recap.nextHook.length).toBeGreaterThan(0);
  });
});
