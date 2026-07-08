/**
 * Phase 8 — End-to-end MVP playthrough (§7.3 golden path, §26 acceptance).
 *
 * Drives a complete "Ashes of the Old Watch" session from lobby to recap and
 * verifies save/resume via event-log replay. This is the executable demo script
 * and test checklist. Gated on DATABASE_URL.
 */

import { afterAll, describe, expect, it } from "vitest";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  buildSnapshot,
  createSession,
  joinSession,
  pauseSession,
  selectCharacter,
  startSession,
  transitionPhase,
} from "../orchestrator/session-service.js";
import { runUtteranceTurn } from "../orchestrator/turn-loop.js";
import { writeRecap } from "../orchestrator/recap.js";
import {
  isHumanDmActive,
  createApprovalRequest,
  resolveDecision,
  undoLastEvent,
  type ProposedOutcome,
} from "../orchestrator/dm-review.js";
import { updateParticipantRole, getSession } from "../persistence/sessions.js";
import { replayEvents } from "../persistence/event-log.js";
import { withTransaction, closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

d("Ashes of the Old Watch — full playthrough", () => {
  afterAll(async () => {
    await closePool();
  });

  it("plays from lobby to recap and reconstructs state on resume", async () => {
    // 1. Admin creates the campaign + adventure + session.
    const campaign = await createCampaign("00000000-0000-0000-0000-000000000001", "Family Night");
    const adventureId = await ensureAshesAdventure(campaign.id);
    const session = await createSession(adventureId);
    expect(session.phase).toBe("created");

    // 2. Start the session — the lobby opens with a room code.
    const started = await startSession(session.id);
    expect(started.phase).toBe("lobby");
    expect(started.roomCode).toHaveLength(6);

    // 3. Two players join from phones (lobby → character_select).
    const join1 = await joinSession({ roomCode: started.roomCode, nickname: "Thorn", deviceType: "iphone" });
    const join2 = await joinSession({ roomCode: started.roomCode, nickname: "Mira", deviceType: "iphone" });
    expect((await getSession(session.id))!.phase).toBe("character_select");

    // 4. Each player selects a starter archetype.
    const thorn = await selectCharacter({
      sessionId: session.id,
      participantId: join1.participant.id,
      archetypeKey: "bladebound_guardian",
      name: "Thorn",
    });
    const mira = await selectCharacter({
      sessionId: session.id,
      participantId: join2.participant.id,
      archetypeKey: "ember_adept",
      name: "Mira",
    });
    expect(thorn.maxHp).toBe(30);
    expect(mira.archetype).toBe("Ember Adept");

    // 5. The scene opens and the party enters exploration.
    await transitionPhase(session.id, "scene_intro");
    await transitionPhase(session.id, "exploration_turn");

    // 6. A player acts; the engine resolves a check and the AI narrates.
    const turn1 = await runUtteranceTurn(session.id, join1.participant.id, "I inspect the glowing cache for hidden runes");
    expect(turn1.check).not.toBeNull();
    expect(turn1.narration.length).toBeGreaterThan(0);
    // The sealed-cache secret must never surface in narration.
    expect(turn1.narration.toLowerCase()).not.toContain("ember-spirit");

    // 7. The parent flips into Human-DM mode and reviews the next outcome.
    await withTransaction((c) => updateParticipantRole(c, join1.participant.id, "human_dm"));
    expect(await isHumanDmActive(session.id)).toBe(true);
    const proposed: ProposedOutcome = {
      narration: "Mira's ember flickers as she studies the wards.",
      publicEvents: ["Mira studies the wards."],
      nextPrompt: "Thorn, you're up.",
      check: null,
    };
    const decisionId = await createApprovalRequest(session.id, proposed);
    const ruled = await resolveDecision(session.id, decisionId, "approve");
    expect(ruled.outcome?.narration).toContain("Mira");

    // 8. The parent can undo the last beat (compensating event).
    const undo = await undoLastEvent(session.id);
    expect(undo.undoneType).not.toBeNull();

    // 9. Pause and resume — state is preserved.
    const paused = await pauseSession(session.id);
    expect(paused.phase).toBe("paused");
    await transitionPhase(session.id, "exploration_turn");

    // 10. Wrap up: the recap writer produces a summary + next hook.
    const recap = await writeRecap(session.id);
    expect(recap.summary).toContain("Ashes of the Old Watch");
    expect(recap.nextHook.length).toBeGreaterThan(0);

    // 11. Save/resume: the event log fully replays, and a fresh snapshot
    //     reflects the persisted party + adventure.
    const events = await replayEvents(session.id, 0);
    const types = events.map((e) => e.type);
    expect(types).toContain("session.created");
    expect(types).toContain("character.selected");
    expect(types).toContain("check.resolved");
    expect(types).toContain("dm.decision");
    expect(types).toContain("event.undone");
    expect(types).toContain("session.summary");

    const snapshot = await buildSnapshot(session.id);
    expect(snapshot.adventure.title).toBe("Ashes of the Old Watch");
    expect(snapshot.characters.map((c) => c.name).sort()).toEqual(["Mira", "Thorn"]);
    expect(snapshot.lastSeq).toBe(events[events.length - 1]!.seq);
  });
});
