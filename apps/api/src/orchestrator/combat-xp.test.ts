/**
 * XP reward curve for defeated foes (pure — no DB).
 */

import { describe, expect, it } from "vitest";
import { creatureXpReward } from "./combat-service.js";

describe("combat — creatureXpReward", () => {
  it("scales with a foe's max HP", () => {
    expect(creatureXpReward(9)).toBe(36);
    expect(creatureXpReward(12)).toBe(48);
    expect(creatureXpReward(28)).toBe(112);
  });

  it("tougher foes are worth more", () => {
    expect(creatureXpReward(30)).toBeGreaterThan(creatureXpReward(10));
  });

  it("applies a floor so trivial foes still reward something", () => {
    expect(creatureXpReward(1)).toBe(20);
    expect(creatureXpReward(0)).toBe(20);
  });
});
