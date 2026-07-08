/**
 * Human-DM review + undo integration test (§8.3, §23.4, Phase 7).
 * Gated on DATABASE_URL.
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
import {
  createApprovalRequest,
  isHumanDmActive,
  resolveDecision,
  undoLastEvent,
  type ProposedOutcome,
} from "./dm-review.js";
import { runUtteranceTurn } from "./turn-loop.js";
import { updateParticipantRole } from "../persistence/sessions.js";
import { withTransaction } from "../persistence/db.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

d("Human-DM review", () => {
  let sessionId: string;
  let participantId: string;

  const proposed: ProposedOutcome = {
    narration: "Thorn falls short this time.",
    publicEvents: ["Thorn attempts a check."],
    nextPrompt: "Mira, you're up.",
    check: { rollId: "r1", raw: 7, total: 9, outcome: "failure", difficultyTarget: 14 },
  };

  beforeAll(async () => {
    const campaign = await createCampaign("00000000-0000-0000-0000-000000000001", "DM Test");
    const adventureId = await ensureAshesAdventure(campaign.id);
    const session = await createSession(adventureId);
    await startSession(session.id);
    sessionId = session.id;
    const join = await joinSession({ roomCode: session.roomCode, nickname: "Thorn", deviceType: "iphone" });
    participantId = join.participant.id;
    await selectCharacter({ sessionId, participantId, archetypeKey: "bladebound_guardian", name: "Thorn" });
    await transitionPhase(sessionId, "scene_intro");
    await transitionPhase(sessionId, "exploration_turn");
  });

  afterAll(async () => {
    await closePool();
  });

  it("detects an active Human-DM after a role toggle", async () => {
    expect(await isHumanDmActive(sessionId)).toBe(false);
    await withTransaction((c) => updateParticipantRole(c, participantId, "human_dm"));
    expect(await isHumanDmActive(sessionId)).toBe(true);
    // Restore for later tests.
    await withTransaction((c) => updateParticipantRole(c, participantId, "player"));
  });

  it("approve releases the original outcome", async () => {
    const id = await createApprovalRequest(sessionId, proposed);
    const r = await resolveDecision(sessionId, id, "approve");
    expect(r.verdict).toBe("approve");
    expect(r.outcome?.narration).toBe(proposed.narration);
  });

  it("override replaces the narration", async () => {
    const id = await createApprovalRequest(sessionId, proposed);
    const r = await resolveDecision(sessionId, id, "override", "gentler", {
      narration: "Thorn steadies and tries again next time.",
    });
    expect(r.verdict).toBe("override");
    expect(r.outcome?.narration).toContain("steadies");
  });

  it("soften rewrites failure language", async () => {
    const id = await createApprovalRequest(sessionId, proposed);
    const r = await resolveDecision(sessionId, id, "override", undefined, { soften: true });
    expect(r.outcome?.narration).not.toMatch(/falls short/i);
  });

  it("veto withholds the outcome from the table", async () => {
    const id = await createApprovalRequest(sessionId, proposed);
    const r = await resolveDecision(sessionId, id, "veto", "not this time");
    expect(r.verdict).toBe("veto");
    expect(r.outcome).toBeNull();
  });

  it("rejects resolving an already-resolved decision", async () => {
    const id = await createApprovalRequest(sessionId, proposed);
    await resolveDecision(sessionId, id, "approve");
    await expect(resolveDecision(sessionId, id, "veto")).rejects.toThrow();
  });

  it("undo appends a compensating event after a real turn", async () => {
    await runUtteranceTurn(sessionId, participantId, "I inspect the cache");
    const r = await undoLastEvent(sessionId);
    expect(r.undoneType).not.toBeNull();
    expect(r.description.length).toBeGreaterThan(0);
  });
});
