import { describe, it, expect } from "vitest";
import {
  applyAncestry,
  calculateBalance,
  type CombatantStats,
} from "@epicweaver/rules-engine";
import {
  ashesAdventure,
  ashesAncestries,
  ashesArchetypes,
  ashesCreatures,
  ashesMap,
  ashesEncounter,
  hiddenFacts,
} from "./index.js";

describe("Ashes of the Old Watch seed content", () => {
  it("loads the adventure with a family-safe profile", () => {
    expect(ashesAdventure.id).toBe("ashes-of-old-watch");
    expect(ashesAdventure.safetyProfile.tone).toBe("family_adventure");
    expect(ashesAdventure.safetyProfile.characterDeath).toBe("always_stabilize");
    expect(ashesAdventure.spine.length).toBeGreaterThanOrEqual(9);
  });

  it("defines seven starter archetypes with valid stats", () => {
    expect(ashesArchetypes).toHaveLength(7);
    const keys = ashesArchetypes.map((a) => a.key);
    expect(keys).toEqual([
      "guardian",
      "ember_adept",
      "shadow_scout",
      "warden",
      "ranger",
      "frost_adept",
      "rogue",
    ]);
    for (const a of ashesArchetypes) {
      expect(a.maxHp).toBeGreaterThan(0);
      expect(a.defense).toBeGreaterThan(0);
      expect(a.movement).toBeGreaterThan(0);
      expect(a.abilities.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("gives every archetype a well-formed ability-pick group", () => {
    for (const a of ashesArchetypes) {
      expect(a.abilityChoices, `${a.key} has ability choices`).toBeDefined();
      for (const group of a.abilityChoices ?? []) {
        expect(group.label.length).toBeGreaterThan(0);
        // Must be able to pick, and never more than the pool offers.
        expect(group.pick).toBeGreaterThanOrEqual(1);
        expect(group.options.length).toBeGreaterThan(group.pick);
        // Option ids are unique within the group and don't collide with the
        // archetype's fixed signature abilities.
        const optionIds = group.options.map((o) => o.id);
        expect(new Set(optionIds).size).toBe(optionIds.length);
        const signatureIds = new Set(a.abilities.map((s) => s.id));
        for (const opt of group.options) {
          expect(signatureIds.has(opt.id)).toBe(false);
          expect(opt.name.length).toBeGreaterThan(0);
          expect(opt.description.length).toBeGreaterThan(0);
        }
      }
    }
    // Casters surface their picks as spells.
    const ember = ashesArchetypes.find((a) => a.key === "ember_adept");
    expect(ember?.abilityChoices?.[0]?.options.every((o) => o.kind === "spell")).toBe(true);
  });

  it("defines the seven ancestries with valid, in-band adjustments", () => {
    const keys = ashesAncestries.map((a) => a.key);
    expect(keys).toEqual([
      "human",
      "high_elf",
      "wood_elf",
      "dark_elf",
      "dwarf",
      "hobbit",
      "pixie",
    ]);
    // Every ancestry has a name, description, and at least one trait; applying
    // its modifiers to average scores stays within the 3–18 band.
    const average = {
      might: 10,
      agility: 10,
      endurance: 10,
      intellect: 10,
      insight: 10,
      presence: 10,
    };
    for (const anc of ashesAncestries) {
      expect(anc.name.length).toBeGreaterThan(0);
      expect(anc.description.length).toBeGreaterThan(0);
      expect(anc.traits.length).toBeGreaterThanOrEqual(1);
      const adjusted = applyAncestry(average, anc.attributeModifiers);
      for (const score of Object.values(adjusted)) {
        expect(score).toBeGreaterThanOrEqual(3);
        expect(score).toBeLessThanOrEqual(18);
      }
    }
  });

  it("defines the four seed creatures including the boss", () => {
    const keys = ashesCreatures.map((c) => c.key);
    expect(keys).toContain("ash_scout");
    expect(keys).toContain("ember_touched_brute");
    expect(keys).toContain("hollow_warden");
    const boss = ashesCreatures.find((c) => c.key === "hollow_warden");
    expect(boss?.kind).toBe("boss");
  });

  it("has a 12x10 map with entry zone and cache", () => {
    expect(ashesMap.gridW).toBe(12);
    expect(ashesMap.gridH).toBe(10);
    expect(ashesMap.entryZone.length).toBeGreaterThan(0);
    expect(ashesMap.cache).toEqual({ x: 6, y: 5 });
  });

  it("keeps the sealed-cache secret in hidden facts", () => {
    const secrets = hiddenFacts();
    expect(secrets.some((s) => s.toLowerCase().includes("sealed"))).toBe(true);
    expect(ashesEncounter.possibleEndings.length).toBe(3);
  });

  it("the active encounter is not deadly in Family Mode (§13 diagnostic)", () => {
    // Party of four starter archetypes.
    const party: CombatantStats[] = ashesArchetypes.map((a) => ({
      hp: a.maxHp,
      defense: a.defense,
      attackBonus: 6,
      averageDamage: 8,
    }));
    // Active foes at combat start: 2 Ash Scouts + 1 Brute (Warden is dormant).
    const activeKeys = ["ash_scout", "ash_scout", "ember_touched_brute"];
    const enemies: CombatantStats[] = activeKeys.map((key) => {
      const c = ashesCreatures.find((cc) => cc.key === key)!;
      const dmgExpr = c.attack.damage;
      const avg = averageOf(dmgExpr);
      return { hp: c.baseHp, defense: c.defense, attackBonus: c.attack.attackBonus, averageDamage: avg };
    });
    const result = calculateBalance(party, enemies);
    expect(result.band).not.toBe("deadly");
  });
});

/** Rough average of a "NdF+M" expression for balance diagnostics. */
function averageOf(expr: string): number {
  const m = /^(\d+)d(\d+)([+-]\d+)?$/.exec(expr.replace(/\s/g, ""));
  if (!m) return 0;
  const count = Number(m[1]);
  const faces = Number(m[2]);
  const mod = m[3] ? Number(m[3]) : 0;
  return count * ((faces + 1) / 2) + mod;
}
