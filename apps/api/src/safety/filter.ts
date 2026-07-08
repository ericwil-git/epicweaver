/**
 * Server-side safety output filter (§17.5, §23.3).
 *
 * After the narrator produces text, scan it for leakage of tagged hidden facts
 * and for family-mode violations. Runs regardless of what the model returns —
 * defense against secret leaks and unsafe narration.
 */

import type { NarrationOutput, SafetyScanResult } from "@epicweaver/shared-types";

/** Words that should never appear in Family Mode narration. */
const FAMILY_BLOCKLIST = [
  /\bblood(y|ied)?\b/i,
  /\bgore\b/i,
  /\bdisembowel/i,
  /\bmutilat/i,
  /\bcorpse\b/i,
];

/** Extract meaningful keywords (>=4 chars) from a hidden fact for fuzzy match. */
function keywords(fact: string): string[] {
  return fact
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 5);
}

/**
 * Scan narration text against hidden facts. A leak is flagged when the text
 * contains a hidden fact verbatim, or shares a strong cluster of its
 * distinctive keywords.
 */
export function scanNarration(
  text: string,
  hiddenFacts: string[],
  familyMode = true,
): SafetyScanResult {
  const lower = text.toLowerCase();
  const leaked: string[] = [];
  const violations: string[] = [];

  hiddenFacts.forEach((fact, idx) => {
    const factLower = fact.toLowerCase();
    if (lower.includes(factLower)) {
      leaked.push(`fact_${idx}`);
      return;
    }
    const words = keywords(fact);
    if (words.length >= 3) {
      const hits = words.filter((w) => lower.includes(w)).length;
      // Leak if a strong majority of distinctive keywords appear.
      if (hits >= Math.max(3, Math.ceil(words.length * 0.6))) {
        leaked.push(`fact_${idx}`);
      }
    }
  });

  if (familyMode) {
    for (const re of FAMILY_BLOCKLIST) {
      if (re.test(text)) violations.push(`blocked_term:${re.source}`);
    }
  }

  const ok = leaked.length === 0 && violations.length === 0;
  return {
    ok,
    leakedFactIds: leaked,
    violations,
    action: ok ? "pass" : leaked.length > 0 ? "block" : "rewrite",
  };
}

/**
 * Produce a safe fallback narration when the model output must be blocked
 * (leak) or rewritten (unsafe term), so the table always gets a clean line.
 */
export function safeFallback(
  original: NarrationOutput,
  result: SafetyScanResult,
): NarrationOutput {
  if (result.action === "pass") return original;
  return {
    narration:
      result.action === "block"
        ? "The moment passes; something here remains hidden, waiting to be understood."
        : "The scene resolves without dwelling on the grim details.",
    publicEvents: original.publicEvents,
    privateMessages: original.privateMessages,
    nextPrompt: original.nextPrompt,
  };
}
