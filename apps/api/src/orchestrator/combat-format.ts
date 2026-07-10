/**
 * Combat line formatting — the visible half of "reveal shallow" (§8.5).
 *
 * The engine always computes the full result; the presentation dial only
 * decides how much of it a given table sees. Family play gets warm, number-light
 * prose; expert play sees the roll math (attack total vs. defense). The rules
 * are identical across modes — only the wording changes.
 */

import type {
  AttackResult,
  ConditionName,
  Modifier,
  PresentationMode,
} from "@epicweaver/shared-types";

/** Render an attack-bonus breakdown, e.g. "+3 Proficiency +2 Might +1 Warded Blade". */
function formatBonus(parts: Modifier[]): string {
  return parts
    .map((m) => `${m.value >= 0 ? "+" : ""}${m.value} ${m.source}`)
    .join(" ");
}

/**
 * Expert-mode "to-hit" phrase. When the attacker's bonus is composed of more
 * than one typed source (heroes: proficiency + ability + gear), show the full
 * breakdown: "d20 15 +3 Proficiency +2 Might +1 Warded Blade = 18". Otherwise
 * (creatures: a single flat bonus) just show the total.
 */
function expertToHit(res: AttackResult, attackerParts?: Modifier[]): string {
  if (attackerParts && attackerParts.length > 1) {
    return `d20 ${res.attackRoll.kept} ${formatBonus(attackerParts)} = ${res.attackTotal}`;
  }
  return `${res.attackTotal}`;
}

/**
 * Format a resolved attack for the combat log / narration per presentation mode.
 * `attackerParts` (the attacker's typed attack-bonus modifiers) is only used by
 * expert mode to surface the full breakdown; other modes ignore it.
 */
export function formatAttackLine(
  mode: PresentationMode,
  attackerName: string,
  targetName: string,
  res: AttackResult,
  attackerParts?: Modifier[],
  action?: string,
): string {
  // When a named action is used (ability/spell/named weapon), lead with it so
  // the log reads "Thorn uses Precision Strike — …".
  const verb = action ? `uses ${action} and ` : "";
  if (!res.hit) {
    switch (mode) {
      case "family":
        return `${attackerName} ${verb}swings at ${targetName} — but misses!`;
      case "expert":
        return `${attackerName} ${action ? `uses ${action} on` : "attacks"} ${targetName}: ${expertToHit(res, attackerParts)} vs def ${res.targetDefense} — miss.`;
      default:
        return `${attackerName} ${action ? `uses ${action} on` : "attacks"} ${targetName} — a miss.`;
    }
  }

  const fell = res.targetDefeated ? ` ${targetName} falls!` : "";

  switch (mode) {
    case "family": {
      const flourish = res.critical ? " — a mighty blow!" : "!";
      return `${attackerName} ${verb}strikes ${targetName} for ${res.damageRolled}${flourish}${fell}`;
    }
    case "expert": {
      const crit = res.critical ? " (crit!)" : "";
      const lead = action ? `uses ${action} on` : "hits";
      return `${attackerName} ${lead} ${targetName}: ${expertToHit(res, attackerParts)} vs def ${res.targetDefense}${crit} → ${res.damageRolled} damage.${fell}`;
    }
    default: {
      const crit = res.critical ? " (critical!)" : "";
      return `${attackerName} ${verb}hits ${targetName} for ${res.damageRolled}${crit}.${fell}`;
    }
  }
}

/** Format a self-heal per presentation mode. */
export function formatHealLine(
  mode: PresentationMode,
  actorName: string,
  action: string,
  healed: number,
  targetName?: string,
): string {
  const onTarget =
    targetName && targetName !== actorName ? ` on ${targetName}` : "";
  if (healed <= 0) {
    return mode === "expert"
      ? `${actorName} uses ${action}${onTarget}: already at full health.`
      : `${actorName} uses ${action}${onTarget}, but no wounds to mend.`;
  }
  switch (mode) {
    case "family":
      return `${actorName} uses ${action}${onTarget} and mends ${healed} HP!`;
    case "expert":
      return `${actorName} uses ${action}${onTarget}: heals ${healed} HP.`;
    default:
      return `${actorName} uses ${action}${onTarget}, restoring ${healed} HP.`;
  }
}

/** Human label + short mechanical detail for a condition. */
const CONDITION_INFO: Record<ConditionName, { label: string; detail: string }> = {
  guarded: { label: "guarded", detail: "defense +2" },
  staggered: { label: "staggered", detail: "-2 to rolls" },
  slowed: { label: "slowed", detail: "reduced movement" },
  weakened: { label: "weakened", detail: "weaker strikes" },
  bleeding: { label: "bleeding", detail: "damage each turn" },
  frightened: { label: "frightened", detail: "shaken" },
  prone: { label: "prone", detail: "knocked down" },
  hidden: { label: "hidden", detail: "unseen" },
};

/** Format the line for a buff/ward being applied to a target. */
export function formatBuffLine(
  mode: PresentationMode,
  actorName: string,
  action: string,
  condition: ConditionName,
  targetName?: string,
): string {
  const info = CONDITION_INFO[condition];
  const self = !targetName || targetName === actorName;
  const who = self ? "" : ` ${targetName}`;
  switch (mode) {
    case "family":
      return self
        ? `${actorName} uses ${action} and stands ready!`
        : `${actorName} uses ${action} to shield${who}!`;
    case "expert":
      return `${actorName} uses ${action}${self ? "" : ` on${who}`}: grants ${info.label} (${info.detail}).`;
    default:
      return self
        ? `${actorName} uses ${action}, becoming ${info.label}.`
        : `${actorName} uses ${action}, granting${who} the ${info.label} ward.`;
  }
}

/** Format the line for a condition fading from an actor. */
export function formatConditionFadeLine(
  mode: PresentationMode,
  actorName: string,
  condition: ConditionName,
): string {
  const info = CONDITION_INFO[condition];
  return mode === "family"
    ? `${actorName} is no longer ${info.label}.`
    : `The ${info.label} effect fades from ${actorName}.`;
}

/** Format the start-of-turn ongoing-damage line for a condition like bleeding. */
export function formatConditionTickLine(
  mode: PresentationMode,
  actorName: string,
  damage: number,
): string {
  switch (mode) {
    case "family":
      return `${actorName} is hurt by their wounds (${damage}).`;
    case "expert":
      return `${actorName} takes ${damage} bleeding damage (start of turn).`;
    default:
      return `${actorName} bleeds for ${damage} damage.`;
  }
}

/**
 * Format the line for a debuff/affliction landing on a foe. `onHit` marks it as
 * a rider on a landed strike (appended after the attack line) vs. a standalone
 * hex; the wording stays punchy in family mode and mechanical in expert mode.
 */
export function formatDebuffLine(
  mode: PresentationMode,
  actorName: string,
  action: string,
  condition: ConditionName,
  targetName: string,
  onHit: boolean,
): string {
  const info = CONDITION_INFO[condition];
  if (onHit) {
    return mode === "expert"
      ? `→ ${targetName} is ${info.label} (${info.detail}).`
      : `${targetName} is ${info.label}!`;
  }
  switch (mode) {
    case "family":
      return `${actorName} uses ${action} — ${targetName} is ${info.label}!`;
    case "expert":
      return `${actorName} uses ${action} on ${targetName}: applies ${info.label} (${info.detail}).`;
    default:
      return `${actorName} uses ${action}, leaving ${targetName} ${info.label}.`;
  }
}

/**
 * Format the closing line of an encounter per presentation mode. Family play
 * keeps it warm and stakes-light ("knocked out", not slain); expert play is
 * terse and mechanical.
 */
export function formatOutcomeLine(
  mode: PresentationMode,
  outcome: "victory" | "defeat",
): string {
  if (outcome === "victory") {
    switch (mode) {
      case "family":
        return "The heroes win the day — victory!";
      case "expert":
        return "All foes down. Victory — combat ends.";
      default:
        return "The foes are defeated — victory!";
    }
  }
  switch (mode) {
    case "family":
      return "The heroes are knocked out… but the story goes on.";
    case "expert":
      return "All heroes down. The party is defeated.";
    default:
      return "The party has fallen…";
  }
}
