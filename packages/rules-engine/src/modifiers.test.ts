import { describe, expect, it } from "vitest";
import type { Modifier } from "@epicweaver/shared-types";
import { resolveStat, toModifiers } from "./modifiers.js";

describe("modifiers", () => {
  it("treats a plain number as a single untyped modifier", () => {
    const parts = toModifiers(9);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toEqual({ source: "base", type: "untyped", value: 9 });
  });

  it("resolves a plain number to itself", () => {
    expect(resolveStat(7).total).toBe(7);
  });

  it("sums a granular modifier list and keeps the parts", () => {
    const mods: Modifier[] = [
      { source: "base", type: "proficiency", value: 3 },
      { source: "Dexterity", type: "ability", value: 2 },
      { source: "Elf", type: "ancestry", value: 1 },
      { source: "Magic Dagger", type: "item", value: 3 },
    ];
    const resolved = resolveStat(mods);
    expect(resolved.total).toBe(9);
    expect(resolved.parts).toHaveLength(4);
    expect(resolved.parts).toBe(mods);
  });

  it("handles negative (debuff) modifiers", () => {
    const resolved = resolveStat([
      { source: "base", type: "base", value: 5 },
      { source: "Frightened", type: "status", value: -2 },
    ]);
    expect(resolved.total).toBe(3);
  });

  it("resolves an empty modifier list to zero", () => {
    expect(resolveStat([]).total).toBe(0);
  });
});
