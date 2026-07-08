import { describe, expect, it } from "vitest";
import type { AttackResult } from "@epicweaver/shared-types";
import { formatAttackLine, formatOutcomeLine } from "./combat-format.js";

function makeResult(overrides: Partial<AttackResult> = {}): AttackResult {
  return {
    attackerId: "a",
    targetId: "b",
    attackRoll: { rawFaces: [15], kept: 15, bias: "none", critical: null },
    attackTotal: 18,
    targetDefense: 13,
    cover: "none",
    hit: true,
    critical: false,
    damageRolled: 8,
    targetHpBefore: 12,
    targetHpAfter: 4,
    targetDefeated: false,
    ...overrides,
  };
}

describe("formatAttackLine", () => {
  it("family mode is warm and hides the roll math", () => {
    const line = formatAttackLine("family", "Thor", "Ash Scout", makeResult());
    expect(line).toBe("Thor strikes Ash Scout for 8!");
    expect(line).not.toContain("def");
    expect(line).not.toContain("18");
  });

  it("standard mode shows damage but not the attack roll", () => {
    const line = formatAttackLine("standard", "Thor", "Ash Scout", makeResult());
    expect(line).toBe("Thor hits Ash Scout for 8.");
  });

  it("expert mode reveals the attack total vs defense", () => {
    const line = formatAttackLine("expert", "Thor", "Ash Scout", makeResult());
    expect(line).toBe("Thor hits Ash Scout: 18 vs def 13 → 8 damage.");
  });

  it("expert mode shows the full attack-bonus breakdown when parts are supplied", () => {
    const parts = [
      { source: "Proficiency", type: "proficiency" as const, value: 3 },
      { source: "Might", type: "ability" as const, value: 2 },
      { source: "Warded Blade", type: "item" as const, value: 1 },
    ];
    // roll kept 15 + (3+2+1) = 21 total; use a result with attackTotal 21.
    const line = formatAttackLine(
      "expert",
      "Thor",
      "Ash Scout",
      makeResult({ attackTotal: 21 }),
      parts,
    );
    expect(line).toBe(
      "Thor hits Ash Scout: d20 15 +3 Proficiency +2 Might +1 Warded Blade = 21 vs def 13 → 8 damage.",
    );
  });

  it("expert mode omits the breakdown for a single flat bonus (creatures)", () => {
    const parts = [{ source: "base", type: "untyped" as const, value: 7 }];
    const line = formatAttackLine(
      "expert",
      "Ash Scout",
      "Thor",
      makeResult(),
      parts,
    );
    expect(line).toBe("Ash Scout hits Thor: 18 vs def 13 → 8 damage.");
  });

  it("family/standard modes ignore the attacker parts", () => {
    const parts = [
      { source: "Proficiency", type: "proficiency" as const, value: 3 },
      { source: "Might", type: "ability" as const, value: 2 },
    ];
    expect(formatAttackLine("family", "Thor", "Ash Scout", makeResult(), parts)).toBe(
      "Thor strikes Ash Scout for 8!",
    );
    expect(
      formatAttackLine("standard", "Thor", "Ash Scout", makeResult(), parts),
    ).toBe("Thor hits Ash Scout for 8.");
  });

  it("marks criticals per mode", () => {
    const crit = makeResult({ critical: true });
    expect(formatAttackLine("family", "Thor", "Ash Scout", crit)).toContain(
      "mighty blow",
    );
    expect(formatAttackLine("standard", "Thor", "Ash Scout", crit)).toContain(
      "(critical!)",
    );
    expect(formatAttackLine("expert", "Thor", "Ash Scout", crit)).toContain(
      "(crit!)",
    );
  });

  it("announces a defeated target", () => {
    const fell = makeResult({ targetDefeated: true, targetHpAfter: 0 });
    expect(formatAttackLine("family", "Thor", "Ash Scout", fell)).toContain(
      "Ash Scout falls!",
    );
    expect(formatAttackLine("standard", "Thor", "Ash Scout", fell)).toContain(
      "Ash Scout falls!",
    );
  });

  it("formats misses per mode", () => {
    const miss = makeResult({ hit: false, damageRolled: 0, targetHpAfter: 12 });
    expect(formatAttackLine("family", "Thor", "Ash Scout", miss)).toBe(
      "Thor swings at Ash Scout — but misses!",
    );
    expect(formatAttackLine("standard", "Thor", "Ash Scout", miss)).toBe(
      "Thor attacks Ash Scout — a miss.",
    );
    expect(formatAttackLine("expert", "Thor", "Ash Scout", miss)).toBe(
      "Thor attacks Ash Scout: 18 vs def 13 — miss.",
    );
  });
});

describe("formatOutcomeLine", () => {
  it("formats victory per mode", () => {
    expect(formatOutcomeLine("family", "victory")).toBe(
      "The heroes win the day — victory!",
    );
    expect(formatOutcomeLine("standard", "victory")).toBe(
      "The foes are defeated — victory!",
    );
    expect(formatOutcomeLine("expert", "victory")).toBe(
      "All foes down. Victory — combat ends.",
    );
  });

  it("formats defeat per mode — family stays kid-friendly", () => {
    expect(formatOutcomeLine("family", "defeat")).toBe(
      "The heroes are knocked out… but the story goes on.",
    );
    expect(formatOutcomeLine("standard", "defeat")).toBe(
      "The party has fallen…",
    );
    expect(formatOutcomeLine("expert", "defeat")).toBe(
      "All heroes down. The party is defeated.",
    );
  });
});

