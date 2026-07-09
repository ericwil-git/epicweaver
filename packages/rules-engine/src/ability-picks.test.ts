import { describe, expect, it } from "vitest";
import type { AbilityChoiceGroup } from "@epicweaver/shared-types";
import {
  autoPickAbilities,
  grantedAbilities,
  resolveAbilityChoices,
  validateAbilityPick,
} from "./ability-picks.js";

const spellGroup: AbilityChoiceGroup = {
  id: "spells",
  label: "Starting Spells",
  pick: 2,
  options: [
    { id: "a", name: "A", slot: "primary", description: "", kind: "spell" },
    { id: "b", name: "B", slot: "minor", description: "", kind: "spell" },
    { id: "c", name: "C", slot: "reaction", description: "", kind: "spell" },
    { id: "d", name: "D", slot: "minor", description: "", kind: "spell" },
  ],
};

describe("ability-picks — validateAbilityPick", () => {
  it("returns the chosen options in authored order", () => {
    const picked = validateAbilityPick(spellGroup, ["c", "a"]);
    expect(picked.map((o) => o.id)).toEqual(["a", "c"]);
  });

  it("rejects the wrong number of picks", () => {
    expect(() => validateAbilityPick(spellGroup, ["a"])).toThrow(/exactly 2/);
    expect(() => validateAbilityPick(spellGroup, ["a", "b", "c"])).toThrow(/exactly 2/);
  });

  it("rejects an unknown option id", () => {
    expect(() => validateAbilityPick(spellGroup, ["a", "z"])).toThrow(/no option "z"/);
  });

  it("rejects duplicate selections", () => {
    expect(() => validateAbilityPick(spellGroup, ["a", "a"])).toThrow(/duplicate/);
  });
});

describe("ability-picks — autoPickAbilities (guided default)", () => {
  it("takes the first N options in authored order", () => {
    expect(autoPickAbilities(spellGroup).map((o) => o.id)).toEqual(["a", "b"]);
  });

  it("never asks for more than the pool holds", () => {
    const tiny: AbilityChoiceGroup = { ...spellGroup, pick: 9 };
    expect(autoPickAbilities(tiny)).toHaveLength(spellGroup.options.length);
  });
});

describe("ability-picks — resolveAbilityChoices", () => {
  const techGroup: AbilityChoiceGroup = {
    id: "tech",
    label: "Techniques",
    pick: 1,
    options: [
      { id: "t1", name: "T1", slot: "minor", description: "" },
      { id: "t2", name: "T2", slot: "minor", description: "" },
    ],
  };

  it("validates supplied selections and auto-picks the rest", () => {
    const chosen = resolveAbilityChoices([spellGroup, techGroup], { spells: ["b", "d"] });
    // spells honored (authored order b,d), tech auto-picked (first = t1)
    expect(chosen.map((o) => o.id)).toEqual(["b", "d", "t1"]);
  });

  it("auto-picks all groups when no selections are given", () => {
    const chosen = resolveAbilityChoices([spellGroup, techGroup]);
    expect(chosen.map((o) => o.id)).toEqual(["a", "b", "t1"]);
  });

  it("propagates a bad selection", () => {
    expect(() => resolveAbilityChoices([spellGroup], { spells: ["a"] })).toThrow(/exactly 2/);
  });
});

describe("ability-picks — grantedAbilities", () => {
  const archetype = {
    abilities: [
      { id: "sig1", name: "Signature One", slot: "primary" as const, description: "" },
      { id: "sig2", name: "Signature Two", slot: "minor" as const, description: "" },
    ],
    abilityChoices: [spellGroup],
  };

  it("merges signatures then chosen options", () => {
    const all = grantedAbilities(archetype, { spells: ["a", "c"] });
    expect(all.map((o) => o.id)).toEqual(["sig1", "sig2", "a", "c"]);
  });

  it("guided-resolves when no selections are given", () => {
    const all = grantedAbilities(archetype);
    expect(all.map((o) => o.id)).toEqual(["sig1", "sig2", "a", "b"]);
  });

  it("de-duplicates by id so a signature is never added twice", () => {
    const overlap = {
      abilities: [{ id: "a", name: "Signature A", slot: "primary" as const, description: "" }],
      abilityChoices: [spellGroup],
    };
    const all = grantedAbilities(overlap, { spells: ["a", "b"] });
    // "a" already granted as a signature; only "b" is appended.
    expect(all.map((o) => o.id)).toEqual(["a", "b"]);
    expect(all.filter((o) => o.id === "a")).toHaveLength(1);
  });

  it("works for an archetype with no choice groups", () => {
    const plain = { abilities: archetype.abilities };
    expect(grantedAbilities(plain).map((o) => o.id)).toEqual(["sig1", "sig2"]);
  });
});
