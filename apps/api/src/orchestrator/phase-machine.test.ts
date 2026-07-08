import { describe, it, expect } from "vitest";
import {
  canTransition,
  isCommandAllowed,
  assertTransition,
  PhaseError,
} from "./phase-machine.js";

describe("phase machine transitions (§11)", () => {
  it("allows the golden-path progression", () => {
    expect(canTransition("created", "lobby")).toBe(true);
    expect(canTransition("lobby", "character_select")).toBe(true);
    expect(canTransition("character_select", "scene_intro")).toBe(true);
    expect(canTransition("scene_intro", "exploration_turn")).toBe(true);
    expect(canTransition("exploration_turn", "roll_pending")).toBe(true);
    expect(canTransition("exploration_turn", "combat_start")).toBe(true);
    expect(canTransition("combat_start", "combat_turn")).toBe(true);
    expect(canTransition("combat_turn", "recap")).toBe(true);
    expect(canTransition("recap", "ended")).toBe(true);
  });

  it("rejects illegal jumps", () => {
    expect(canTransition("created", "combat_turn")).toBe(false);
    expect(canTransition("lobby", "recap")).toBe(false);
    expect(canTransition("ended", "lobby")).toBe(false);
  });

  it("can pause from most active phases and resume", () => {
    expect(canTransition("exploration_turn", "paused")).toBe(true);
    expect(canTransition("combat_turn", "paused")).toBe(true);
    expect(canTransition("paused", "combat_turn")).toBe(true);
  });

  it("assertTransition throws PhaseError on illegal moves", () => {
    expect(() => assertTransition("lobby", "recap")).toThrow(PhaseError);
    expect(() => assertTransition("created", "lobby")).not.toThrow();
  });
});

describe("command gating per phase (§11.2)", () => {
  it("only accepts roll.submit while roll_pending", () => {
    expect(isCommandAllowed("roll_pending", "roll.submit")).toBe(true);
    expect(isCommandAllowed("roll_pending", "player.action")).toBe(false);
  });

  it("accepts join during lobby but not combat actions", () => {
    expect(isCommandAllowed("lobby", "session.join")).toBe(true);
    expect(isCommandAllowed("lobby", "token.move")).toBe(false);
  });

  it("accepts dm.decision only during human_dm_review", () => {
    expect(isCommandAllowed("human_dm_review", "dm.decision")).toBe(true);
    expect(isCommandAllowed("combat_turn", "dm.decision")).toBe(false);
  });

  it("accepts resume only while paused", () => {
    expect(isCommandAllowed("paused", "session.resume")).toBe(true);
    expect(isCommandAllowed("exploration_turn", "session.resume")).toBe(false);
  });
});
