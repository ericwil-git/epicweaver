import { describe, expect, it } from "vitest";
import {
  DRAFT_STEPS,
  draftRemainingSteps,
  isDraftComplete,
  nextDraftStep,
} from "./character-draft.js";

describe("character-draft — step machine", () => {
  it("orders the steps canonically, ending at review", () => {
    expect(DRAFT_STEPS).toEqual([
      "archetype",
      "attributes",
      "abilities",
      "ancestry",
      "name",
      "review",
    ]);
  });

  it("nextDraftStep returns the first unsatisfied step", () => {
    expect(nextDraftStep({})).toBe("archetype");
    expect(nextDraftStep({ archetype: true })).toBe("attributes");
    expect(nextDraftStep({ archetype: true, attributes: true })).toBe("abilities");
    expect(
      nextDraftStep({
        archetype: true,
        attributes: true,
        abilities: true,
        ancestry: true,
      }),
    ).toBe("name");
  });

  it("nextDraftStep returns review once everything is satisfied", () => {
    expect(
      nextDraftStep({
        archetype: true,
        attributes: true,
        abilities: true,
        ancestry: true,
        name: true,
      }),
    ).toBe("review");
  });

  it("skips satisfied steps even when a later one is filled out of order", () => {
    // ancestry chosen before attributes → still asks for attributes next.
    expect(nextDraftStep({ archetype: true, ancestry: true })).toBe("attributes");
  });

  it("draftRemainingSteps lists the unsatisfied steps in order (no review)", () => {
    expect(draftRemainingSteps({ archetype: true, attributes: true })).toEqual([
      "abilities",
      "ancestry",
      "name",
    ]);
    expect(
      draftRemainingSteps({
        archetype: true,
        attributes: true,
        abilities: true,
        ancestry: true,
        name: true,
      }),
    ).toEqual([]);
  });

  it("isDraftComplete only when every pre-review step is satisfied", () => {
    expect(isDraftComplete({})).toBe(false);
    expect(
      isDraftComplete({
        archetype: true,
        attributes: true,
        abilities: true,
        ancestry: true,
      }),
    ).toBe(false);
    expect(
      isDraftComplete({
        archetype: true,
        attributes: true,
        abilities: true,
        ancestry: true,
        name: true,
      }),
    ).toBe(true);
  });
});
