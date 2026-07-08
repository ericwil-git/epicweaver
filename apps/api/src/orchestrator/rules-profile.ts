/**
 * Resolves the active {@link RulesProfile} for a session — the single knob that
 * tunes difficulty and complexity exposure without code changes (§8.5).
 *
 * The profile is not yet persisted per session. For now it defaults to the
 * neutral Standard profile (identical to prior behavior) and can be overridden
 * globally via the EPICWEAVER_RULES_PROFILE env var ("family" | "standard"),
 * giving a real no-code dial today. A per-session/adventure source can replace
 * this resolver later without touching callers.
 */

import {
  FAMILY_RULES_PROFILE,
  STANDARD_RULES_PROFILE,
  type RulesProfile,
} from "@epicweaver/shared-types";

export function resolveRulesProfile(_sessionId: string): RulesProfile {
  const key = (process.env.EPICWEAVER_RULES_PROFILE ?? "").trim().toLowerCase();
  if (key === "family") return FAMILY_RULES_PROFILE;
  return STANDARD_RULES_PROFILE;
}
