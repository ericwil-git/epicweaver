/**
 * Combat-command parser (§8.5 slice 3) — pure keyword mapping + a DB-gated
 * integration check that a typed utterance resolves through useAction.
 */

import { afterAll, describe, expect, it } from "vitest";
import type { AbilityDef, InventoryItem } from "@epicweaver/shared-types";
import { parseCombatCommand, type RosterActor } from "./combat-command.js";

const ability = (
  id: string,
  name: string,
  effect: AbilityDef["effect"],
): AbilityDef => ({ id, name, slot: "primary", description: "", effect });

const weapon = (
  id: string,
  name: string,
  slot: "primary" | "secondary",
  range: "melee" | "ranged",
  damage: string,
): InventoryItem => ({
  id,
  name,
  quantity: 1,
  equipped: true,
  weaponSlot: slot,
  range,
  damage,
});

const FOES: RosterActor[] = [
  { actorId: "hound", name: "Gloom Hound", kind: "creature", defeated: false },
  { actorId: "brute", name: "Ember-touched Brute", kind: "creature", defeated: false },
  { actorId: "scout", name: "Ash Scout", kind: "creature", defeated: false },
];

const ranger = {
  id: "ranger1",
  abilities: [
    ability("precision_strike", "Precision Strike", {
      kind: "attack",
      target: "enemy",
      amount: "3d6+2",
      toHitBonus: 2,
    }),
    ability("hunters_mark", "Hunter's Mark", undefined), // passive — never usable
  ],
  inventory: [
    weapon("longbow", "Yew Longbow", "primary", "ranged", "1d8+2"),
    weapon("hunting_sword", "Hunting Sword", "secondary", "melee", "1d6+1"),
  ],
};

const warden = {
  id: "wynn",
  abilities: [
    ability("mend_wounds", "Mend Wounds", {
      kind: "heal",
      target: "ally",
      amount: "2d6+3",
    }),
    ability("snaring_vines", "Snaring Vines", {
      kind: "buff",
      target: "enemy",
      condition: "staggered",
      durationRounds: 2,
    }),
  ],
  inventory: [
    weapon("wardens_stave", "Warden's Stave", "primary", "melee", "1d8+1"),
    weapon("warden_sling", "Sling", "secondary", "ranged", "1d4"),
  ],
};

const guardian = {
  id: "bran",
  abilities: [
    ability("shield_break", "Shield Break", {
      kind: "attack",
      target: "enemy",
      amount: "1d10+4",
      toHitBonus: 1,
    }),
    ability("guardians_vow", "Guardian's Vow", {
      kind: "buff",
      target: "ally",
      condition: "guarded",
      durationRounds: 2,
    }),
  ],
  inventory: [
    weapon("warded_blade", "Warded Blade", "primary", "melee", "1d10+2"),
    weapon("watch_crossbow", "Watch Crossbow", "secondary", "ranged", "1d6"),
  ],
};

const PARTY: RosterActor[] = [
  { actorId: "wynn", name: "Wynn", kind: "character", defeated: false },
  { actorId: "bran", name: "Bran", kind: "character", defeated: false },
];

describe("parseCombatCommand", () => {
  it("maps a named ability + named foe", () => {
    expect(
      parseCombatCommand("I use Precision Strike on the Gloom Hound", ranger, FOES),
    ).toEqual({ type: "action", kind: "ability", ref: "precision_strike", targetId: "hound" });
  });

  it("maps a named weapon + named foe (secondary crossbow)", () => {
    expect(
      parseCombatCommand("shoot the brute with my crossbow", guardian, FOES),
    ).toEqual({ type: "action", kind: "weapon", ref: "watch_crossbow", targetId: "brute" });
  });

  it("a ranged verb picks the ranged weapon", () => {
    expect(parseCombatCommand("fire at the ash scout", ranger, FOES)).toEqual({
      type: "action",
      kind: "weapon",
      ref: "longbow",
      targetId: "scout",
    });
  });

  it("a melee verb picks the melee weapon", () => {
    expect(parseCombatCommand("slash the hound", ranger, FOES)).toEqual({
      type: "action",
      kind: "weapon",
      ref: "hunting_sword",
      targetId: "hound",
    });
  });

  it("a generic attack uses the default primary (no ref)", () => {
    expect(parseCombatCommand("attack the scout", guardian, FOES)).toEqual({
      type: "action",
      kind: "weapon",
      targetId: "scout",
    });
  });

  it("attacks the sole foe when none is named", () => {
    const one = [FOES[0]!];
    expect(parseCombatCommand("attack", guardian, one)).toEqual({
      type: "action",
      kind: "weapon",
      targetId: "hound",
    });
  });

  it("asks which foe when the target is ambiguous", () => {
    const r = parseCombatCommand("attack", guardian, FOES);
    expect(r.type).toBe("clarify");
    if (r.type === "clarify") expect(r.message).toContain("Gloom Hound");
  });

  it("heals a named ally", () => {
    expect(parseCombatCommand("mend Bran", warden, PARTY)).toEqual({
      type: "action",
      kind: "ability",
      ref: "mend_wounds",
      targetId: "bran",
    });
  });

  it("defaults a heal with no named ally to the caster", () => {
    expect(parseCombatCommand("heal", warden, PARTY)).toEqual({
      type: "action",
      kind: "ability",
      ref: "mend_wounds",
      targetId: "wynn",
    });
  });

  it("a guard verb applies a buff to the caster by default", () => {
    expect(parseCombatCommand("guard myself", guardian, PARTY)).toEqual({
      type: "action",
      kind: "ability",
      ref: "guardians_vow",
      targetId: "bran",
    });
  });

  it("a guard verb can protect a named ally", () => {
    expect(parseCombatCommand("protect Wynn", guardian, PARTY)).toEqual({
      type: "action",
      kind: "ability",
      ref: "guardians_vow",
      targetId: "wynn",
    });
  });

  it("a named buff ability targets the named ally", () => {
    expect(
      parseCombatCommand("use Guardian's Vow on Wynn", guardian, PARTY),
    ).toEqual({
      type: "action",
      kind: "ability",
      ref: "guardians_vow",
      targetId: "wynn",
    });
  });

  it("a debuff verb afflicts a named foe", () => {
    expect(parseCombatCommand("snare the Gloom Hound", warden, FOES)).toEqual({
      type: "action",
      kind: "ability",
      ref: "snaring_vines",
      targetId: "hound",
    });
  });

  it("a named debuff ability targets the named foe", () => {
    expect(
      parseCombatCommand("use Snaring Vines on the Ash Scout", warden, FOES),
    ).toEqual({
      type: "action",
      kind: "ability",
      ref: "snaring_vines",
      targetId: "scout",
    });
  });

  it("returns none for a non-combat utterance", () => {
    expect(parseCombatCommand("I search the room for traps", ranger, FOES)).toEqual({
      type: "none",
    });
  });

  it("never selects a passive ability", () => {
    // Hunter's Mark has no effect; 'mark the hound' isn't a usable action here.
    expect(parseCombatCommand("mark the hound", ranger, FOES)).toEqual({
      type: "none",
    });
  });
});

// ---- DB-gated integration: the utterance actually resolves through useAction ----
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import {
  createSession,
  joinSession,
  selectCharacter,
  startSession,
  transitionPhase,
} from "./session-service.js";
import { startCombat, resolveCombatCommand } from "./combat-service.js";
import { closePool, withTransaction } from "../persistence/db.js";
import { updateCharacterInstanceHp } from "../persistence/combat.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

async function setupFight(archetypeKey: string, nick: string) {
  const campaign = await createCampaign(
    "00000000-0000-0000-0000-000000000001",
    "Command Night",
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
  // Combat is lethal to a lone hero; buffer their HP so the fight opens on
  // their turn deterministically (not a defeat during the opening foe actions).
  await withTransaction((client) =>
    updateCharacterInstanceHp(client, session.id, character.id, 500, false),
  );
  const view = await startCombat(session.id);
  const foe = view.order.find((a) => a.kind === "creature" && !a.defeated)!;
  return { sessionId: session.id, participantId: join.participant.id, foe };
}

d("resolveCombatCommand — integration", () => {
  afterAll(async () => {
    await closePool();
  });

  it("resolves a typed attack on a named foe", async () => {
    const { sessionId, participantId, foe } = await setupFight("guardian", "Bran");
    const r = await resolveCombatCommand(
      sessionId,
      participantId,
      `attack the ${foe.name}`,
    );
    expect(r.handled).toBe(true);
    if (r.handled && r.kind === "resolved") {
      expect(r.outcome.kind).toBe("attack");
      expect(r.outcome.targetName).toBe(foe.name);
    } else {
      throw new Error(`expected resolved, got ${JSON.stringify(r)}`);
    }
  });

  it("resolves a typed secondary-weapon attack by name", async () => {
    const { sessionId, participantId, foe } = await setupFight("guardian", "Cade");
    const r = await resolveCombatCommand(
      sessionId,
      participantId,
      `shoot the ${foe.name} with my crossbow`,
    );
    expect(r.handled).toBe(true);
    if (r.handled && r.kind === "resolved") {
      expect(r.outcome.actionName).toBe("Watch Crossbow");
      expect(r.outcome.targetName).toBe(foe.name);
    } else {
      throw new Error(`expected resolved, got ${JSON.stringify(r)}`);
    }
  });

  it("falls through (handled=false) for a non-combat utterance", async () => {
    const { sessionId, participantId } = await setupFight("guardian", "Dena");
    const r = await resolveCombatCommand(
      sessionId,
      participantId,
      "I look around the ruined hall",
    );
    expect(r.handled).toBe(false);
  });

  it("resolves a typed self-heal", async () => {
    const { sessionId, participantId } = await setupFight("warden", "Wynn");
    const r = await resolveCombatCommand(sessionId, participantId, "mend myself");
    expect(r.handled).toBe(true);
    if (r.handled && r.kind === "resolved") {
      expect(r.outcome.kind).toBe("heal");
      expect(r.outcome.targetName).toBe("Wynn");
    } else {
      throw new Error(`expected resolved, got ${JSON.stringify(r)}`);
    }
  });
});
