import { describe, it, expect } from "vitest";
import { SeededRng } from "./rng.js";
import { resolveStabilization } from "./downing.js";

describe("resolveStabilization", () => {
  it("always stabilizes in Family Mode regardless of roll (§12.8)", () => {
    for (let seed = 0; seed < 50; seed += 1) {
      const result = resolveStabilization(new SeededRng(seed), {
        enduranceBonus: -5,
        deathRule: "always_stabilize",
      });
      expect(result).toBe("stable");
    }
  });

  it("never returns dead under unconscious_risk", () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const result = resolveStabilization(new SeededRng(seed), {
        enduranceBonus: -5,
        deathRule: "unconscious_risk",
      });
      expect(result).not.toBe("dead");
    }
  });

  it("can return dead under permadeath on a failed check", () => {
    let sawDead = false;
    for (let seed = 0; seed < 200 && !sawDead; seed += 1) {
      const result = resolveStabilization(new SeededRng(seed), {
        enduranceBonus: -10,
        deathRule: "permadeath",
      });
      if (result === "dead") sawDead = true;
    }
    expect(sawDead).toBe(true);
  });
});
