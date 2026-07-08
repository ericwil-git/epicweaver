/**
 * Combat line formatting — the visible half of "reveal shallow" (§8.5).
 *
 * The engine always computes the full result; the presentation dial only
 * decides how much of it a given table sees. Family play gets warm, number-light
 * prose; expert play sees the roll math (attack total vs. defense). The rules
 * are identical across modes — only the wording changes.
 */

import type { AttackResult, PresentationMode } from "@epicweaver/shared-types";

/** Format a resolved attack for the combat log / narration per presentation mode. */
export function formatAttackLine(
  mode: PresentationMode,
  attackerName: string,
  targetName: string,
  res: AttackResult,
): string {
  if (!res.hit) {
    switch (mode) {
      case "family":
        return `${attackerName} swings at ${targetName} — but misses!`;
      case "expert":
        return `${attackerName} attacks ${targetName}: ${res.attackTotal} vs def ${res.targetDefense} — miss.`;
      default:
        return `${attackerName} attacks ${targetName} — a miss.`;
    }
  }

  const fell = res.targetDefeated ? ` ${targetName} falls!` : "";

  switch (mode) {
    case "family": {
      const flourish = res.critical ? " — a mighty blow!" : "!";
      return `${attackerName} strikes ${targetName} for ${res.damageRolled}${flourish}${fell}`;
    }
    case "expert": {
      const crit = res.critical ? " (crit!)" : "";
      return `${attackerName} hits ${targetName}: ${res.attackTotal} vs def ${res.targetDefense}${crit} → ${res.damageRolled} damage.${fell}`;
    }
    default: {
      const crit = res.critical ? " (critical!)" : "";
      return `${attackerName} hits ${targetName} for ${res.damageRolled}${crit}.${fell}`;
    }
  }
}
