/**
 * Character-creation draft flow (guided + manual), end to end.
 *
 * A participant builds a hero step by step — archetype, rolled+assigned
 * attributes, spell/ability picks, ancestry, name — then finalizes into a
 * persisted character with a full-HP session instance. Gated on DATABASE_URL.
 */

import { afterAll, describe, expect, it } from "vitest";
import { applyAncestry } from "@epicweaver/rules-engine";
import { ashesAncestries, ashesArchetypes } from "@epicweaver/seed-content";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import { createSession, joinSession, startSession } from "./session-service.js";
import {
  finalizeDraft,
  startDraft,
  updateDraft,
} from "./character-draft-service.js";
import { getDraft } from "../persistence/character-draft.js";
import { listCharacterInstances } from "../persistence/combat.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function freshSessionParticipant(nickname: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000003",
    "Draft Night",
  );
  const adventureId = await ensureAshesAdventure(campaign.id);
  const session = await startSession((await createSession(adventureId)).id);
  const join = await joinSession({
    roomCode: session.roomCode,
    nickname,
    deviceType: "iphone",
  });
  return { sessionId: session.id, participantId: join.participant.id };
}

d("Character-creation draft — manual build", () => {
  afterAll(async () => {
    await closePool();
  });

  it("assembles a hero step by step and finalizes it", async () => {
    const original = process.env.EPICWEAVER_RULES_PROFILE;
    process.env.EPICWEAVER_RULES_PROFILE = "standard"; // manual build
    try {
      const { sessionId, participantId } = await freshSessionParticipant("Builder");

      const started = await startDraft(sessionId, participantId);
      expect(started.status.step).toBe("archetype");
      expect(started.draft.mode).toBe("manual");

      // Archetype → attributes (roll then manual assign) → abilities → ancestry → name.
      await updateDraft(sessionId, participantId, { archetypeKey: "ember_adept" });
      const rolled = await updateDraft(sessionId, participantId, {
        rollMethodId: "standard_4d6",
        roll: true,
        rollSeed: 42,
      });
      // Manual mode: rolling leaves the pool unassigned.
      expect(rolled.draft.data.pool).toHaveLength(6);
      expect(rolled.draft.data.attributes).toBeUndefined();
      expect(rolled.status.step).toBe("attributes");

      const assigned = await updateDraft(sessionId, participantId, {
        assignmentOrder: [
          "intellect",
          "agility",
          "endurance",
          "insight",
          "presence",
          "might",
        ],
      });
      const assignedAttrs = assigned.draft.data.attributes!;
      expect(assigned.status.step).toBe("abilities");

      await updateDraft(sessionId, participantId, {
        abilitySelections: { ember_spells: ["flame_ward", "ember_sight"] },
      });
      const withAncestry = await updateDraft(sessionId, participantId, {
        ancestryKey: "high_elf",
      });
      expect(withAncestry.status.step).toBe("name");

      const named = await updateDraft(sessionId, participantId, {
        name: "Ithil the Bright",
      });
      expect(named.status.step).toBe("review");
      expect(named.status.complete).toBe(true);

      const character = await finalizeDraft(sessionId, participantId);

      // Ancestry adjustments applied on top of the assigned scores.
      const highElf = ashesAncestries.find((a) => a.key === "high_elf")!;
      expect(character.attributes).toEqual(
        applyAncestry(assignedAttrs, highElf.attributeModifiers),
      );
      // High Elf movement overrides the ember_adept default.
      const ember = ashesArchetypes.find((a) => a.key === "ember_adept")!;
      expect(character.movement).toBe(highElf.movement);
      expect(character.movement).not.toBe(ember.movement);

      // Fixed signature abilities plus the two chosen spells.
      const abilityIds = character.abilities.map((a) => a.id);
      expect(abilityIds).toEqual(
        expect.arrayContaining(["ember_bolt", "cinder_burst", "flame_ward", "ember_sight"]),
      );
      expect(character.name).toBe("Ithil the Bright");
      expect(character.currentHp).toBe(character.maxHp);

      // A full-HP session instance was spawned and the draft was consumed.
      const instances = await listCharacterInstances(sessionId);
      const inst = instances.find((i) => i.characterId === character.id);
      expect(inst?.currentHp).toBe(character.maxHp);
      expect(await getDraft(sessionId, participantId)).toBeNull();
    } finally {
      if (original === undefined) delete process.env.EPICWEAVER_RULES_PROFILE;
      else process.env.EPICWEAVER_RULES_PROFILE = original;
    }
  });
});

d("Character-creation draft — guided build", () => {
  afterAll(async () => {
    await closePool();
  });

  it("auto-resolves assignment and ability picks", async () => {
    const original = process.env.EPICWEAVER_RULES_PROFILE;
    process.env.EPICWEAVER_RULES_PROFILE = "family"; // guided build
    try {
      const { sessionId, participantId } = await freshSessionParticipant("Guided");

      const started = await startDraft(sessionId, participantId);
      expect(started.draft.mode).toBe("guided");

      await updateDraft(sessionId, participantId, { archetypeKey: "guardian" });
      // Guided: a single roll both rolls and assigns by archetype priority.
      const rolled = await updateDraft(sessionId, participantId, {
        rollMethodId: "standard_4d6",
        roll: true,
        rollSeed: 7,
      });
      expect(rolled.draft.data.attributes).toBeDefined();
      // Abilities auto-satisfied in guided mode; only ancestry + name remain.
      expect(rolled.status.remaining).toEqual(["ancestry", "name"]);

      await updateDraft(sessionId, participantId, { ancestryKey: "dwarf" });
      const character = await finalizeDraft(sessionId, participantId, "Durin");

      expect(character.name).toBe("Durin");
      // Guardian's fixed abilities plus the first-listed guided technique pick.
      const abilityIds = character.abilities.map((a) => a.id);
      expect(abilityIds).toEqual(
        expect.arrayContaining(["guardians_vow", "shield_break", "bulwark"]),
      );
      expect(await getDraft(sessionId, participantId)).toBeNull();
    } finally {
      if (original === undefined) delete process.env.EPICWEAVER_RULES_PROFILE;
      else process.env.EPICWEAVER_RULES_PROFILE = original;
    }
  });
});
