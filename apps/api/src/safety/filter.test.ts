import { describe, it, expect } from "vitest";
import { scanNarration, safeFallback } from "./filter.js";

const SECRET = "The 'raiders' are wardens keeping a bound ember-spirit sealed; the cache must stay closed.";

describe("scanNarration hidden-fact protection (§17.5)", () => {
  it("passes clean narration", () => {
    const r = scanNarration("Thorn steps behind the fallen pillar, blade ready.", [SECRET]);
    expect(r.ok).toBe(true);
    expect(r.action).toBe("pass");
  });

  it("blocks verbatim secret leakage", () => {
    const r = scanNarration(`The truth spills out: ${SECRET}`, [SECRET]);
    expect(r.ok).toBe(false);
    expect(r.action).toBe("block");
    expect(r.leakedFactIds.length).toBeGreaterThan(0);
  });

  it("blocks fuzzy leakage that shares distinctive keywords", () => {
    const leaky = "You realize the raiders are actually wardens keeping the ember-spirit sealed inside the cache.";
    const r = scanNarration(leaky, [SECRET]);
    expect(r.ok).toBe(false);
    expect(r.action).toBe("block");
  });

  it("does not false-positive on a single shared common word", () => {
    const r = scanNarration("The cache glimmers faintly in the ashlight.", [SECRET]);
    expect(r.ok).toBe(true);
  });

  it("rewrites family-mode violations (gore)", () => {
    const r = scanNarration("Blood sprays as the corpse is disemboweled.", []);
    expect(r.ok).toBe(false);
    expect(r.action).toBe("rewrite");
    expect(r.violations.length).toBeGreaterThan(0);
  });
});

describe("safeFallback", () => {
  const base = {
    narration: "original",
    publicEvents: ["e"],
    privateMessages: [],
    nextPrompt: "Mira, you're up.",
  };

  it("returns original when passing", () => {
    const out = safeFallback(base, { ok: true, leakedFactIds: [], violations: [], action: "pass" });
    expect(out.narration).toBe("original");
  });

  it("replaces narration when blocked, preserving next prompt", () => {
    const out = safeFallback(base, { ok: false, leakedFactIds: ["fact_0"], violations: [], action: "block" });
    expect(out.narration).not.toBe("original");
    expect(out.nextPrompt).toBe("Mira, you're up.");
  });
});
