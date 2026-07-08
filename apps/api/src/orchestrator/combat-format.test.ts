import { describe, expect, it } from "vitest";
import type { AttackResult } from "@epicweaver/shared-types";
import { formatAttackLine } from "./combat-format.js";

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
