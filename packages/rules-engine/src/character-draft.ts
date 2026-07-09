/**
 * Character draft — the step ordering behind guided/manual creation (§22).
 *
 * "Build deep, reveal shallow": the deep building blocks live in
 * `character-build.ts` (roll/assign/ancestry) and `ability-picks.ts` (spells).
 * This module owns only the *ordering* — which step is next and whether the
 * draft is ready to finalize — and stays content-agnostic: the caller decides
 * which steps are satisfied (it holds the archetype/ancestry catalogs) and asks
 * here for the next step. Pure and deterministic.
 */

import type { DraftStep } from "@epicweaver/shared-types";

/** The canonical creation order. "review" is the terminal, finalize-ready step. */
export const DRAFT_STEPS: readonly DraftStep[] = [
  "archetype",
  "attributes",
  "abilities",
  "ancestry",
  "name",
  "review",
] as const;

type Satisfied = Partial<Record<DraftStep, boolean>>;

/** The first step not yet satisfied, or "review" when everything is done. */
export function nextDraftStep(satisfied: Satisfied): DraftStep {
  for (const step of DRAFT_STEPS) {
    if (step === "review") return "review";
    if (!satisfied[step]) return step;
  }
  return "review";
}

/** The still-unsatisfied steps, in order (excludes the terminal "review"). */
export function draftRemainingSteps(satisfied: Satisfied): DraftStep[] {
  return DRAFT_STEPS.filter((s) => s !== "review" && !satisfied[s]);
}

/** True once every step before "review" is satisfied (ready to finalize). */
export function isDraftComplete(satisfied: Satisfied): boolean {
  return DRAFT_STEPS.every((s) => s === "review" || satisfied[s] === true);
}
