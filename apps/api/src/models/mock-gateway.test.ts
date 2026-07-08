import { describe, it, expect } from "vitest";
import type { RuntimeDMPacket } from "@epicweaver/shared-types";
import { MockModelGateway } from "./mock-gateway.js";

const packet: RuntimeDMPacket = {
  adventureSummary: "test",
  tone: "family_adventure",
  safety: { gore: "low", horror: "low", characterDeath: "always_stabilize" },
  currentScene: { id: "s1", title: "The Ashen Reach", mapInstanceId: null },
  sessionPhase: "exploration_turn",
  activeActorId: "char_thorn",
  playerCharacters: [
    { id: "char_thorn", name: "Thorn", archetype: "Bladebound Guardian", currentHp: 30, defense: 16, position: null, conditions: [] },
    { id: "char_mira", name: "Mira", archetype: "Ember Adept", currentHp: 20, defense: 12, position: null, conditions: [] },
  ],
  activeNPCs: [],
  knownFacts: [],
  hiddenFacts: ["the cache is a ward, not a lock"],
  mapState: { gridW: 12, gridH: 10, revealed: [] },
  openQuests: [],
  recentSummary: "",
  pendingConsequences: [],
  improvisationBoundaries: [],
  latestUtterances: [],
};

const gw = new MockModelGateway();

describe("MockModelGateway.parseIntent", () => {
  it("maps an inspect utterance to a requestCheck", async () => {
    const out = await gw.parseIntent({ packet, utterance: "I inspect the glowing cache" });
    expect(out.intentType).toBe("investigate");
    expect(out.proposedActions).toHaveLength(1);
    expect(out.proposedActions[0]!.tool).toBe("requestCheck");
  });

  it("maps a persuade utterance to a presence check", async () => {
    const out = await gw.parseIntent({ packet, utterance: "I try to convince the warden to stand down" });
    const args = out.proposedActions[0]!.args as { attribute: string };
    expect(args.attribute).toBe("presence");
  });

  it("requests clarification for an empty utterance", async () => {
    const out = await gw.parseIntent({ packet, utterance: "" });
    expect(out.requiresClarification).toBe(true);
    expect(out.proposedActions).toHaveLength(0);
  });

  it("maps an attack utterance to a might check", async () => {
    const out = await gw.parseIntent({ packet, utterance: "I attack the hollow warden" });
    expect(out.intentType).toBe("attack");
    const args = out.proposedActions[0]!.args as { attribute: string };
    expect(args.attribute).toBe("might");
  });

  it("treats freeform text as narrative with no mechanics", async () => {
    const out = await gw.parseIntent({ packet, utterance: "I whistle a tune and stroll onward" });
    expect(out.intentType).toBe("freeform");
    expect(out.proposedActions).toHaveLength(0);
  });
});

describe("MockModelGateway.narrate", () => {
  it("narrates a successful check and never emits hidden facts", async () => {
    const out = await gw.narrate({
      packet,
      confirmed: {
        kind: "check",
        actorName: "Thorn",
        outcome: "success",
        summary: "check success",
        publicDetail: "Thorn studies the runes.",
      },
    });
    expect(out.narration).toContain("Thorn");
    expect(out.narration.toLowerCase()).not.toContain("ward, not a lock");
    expect(out.nextPrompt).toContain("Mira");
  });

  it("narrates an attack with combat flavor, not a skill check", async () => {
    const out = await gw.narrate({
      packet,
      confirmed: {
        kind: "check",
        actorName: "Thorn",
        outcome: "success",
        summary: "attack success",
        publicDetail: "Thorn attacks.",
        flavor: "attack",
      },
    });
    expect(out.narration.toLowerCase()).toContain("attack");
    expect(out.narration).not.toContain("check");
  });
});

describe("MockModelGateway.writeRecap", () => {
  it("summarizes beats and offers a next hook", async () => {
    const out = await gw.writeRecap({ adventureTitle: "Ashes of the Old Watch", events: ["did a thing"] });
    expect(out.summary).toContain("Ashes of the Old Watch");
    expect(out.nextHook.length).toBeGreaterThan(0);
  });
});
