import type { ActiveCondition, ConditionName } from "@epicweaver/shared-types";

/** Icon, short label, and buff/debuff tone for each condition badge. */
const CONDITION_BADGE: Record<
  ConditionName,
  { icon: string; label: string; tone: "buff" | "debuff" }
> = {
  guarded: { icon: "🛡", label: "Guarded", tone: "buff" },
  hidden: { icon: "🌫", label: "Hidden", tone: "buff" },
  staggered: { icon: "💫", label: "Staggered", tone: "debuff" },
  frightened: { icon: "😱", label: "Frightened", tone: "debuff" },
  slowed: { icon: "🐌", label: "Slowed", tone: "debuff" },
  prone: { icon: "🔻", label: "Prone", tone: "debuff" },
  weakened: { icon: "💔", label: "Weakened", tone: "debuff" },
  bleeding: { icon: "🩸", label: "Bleeding", tone: "debuff" },
};

/**
 * Render a row of small chips for a combatant's active conditions. Compact mode
 * (turn rail, target buttons) shows just the icon; full mode adds the label.
 */
export function ConditionBadges({
  conditions,
  compact = false,
}: {
  conditions: ActiveCondition[] | undefined;
  compact?: boolean;
}) {
  if (!conditions || conditions.length === 0) return null;
  return (
    <span className="cond-badges">
      {conditions.map((c) => {
        const b = CONDITION_BADGE[c.condition];
        const rounds =
          c.remainingRounds != null ? `${b.label} · ${c.remainingRounds}r` : b.label;
        return (
          <span
            key={c.condition}
            className={`cond-badge ${b.tone}`}
            title={rounds}
            aria-label={rounds}
          >
            <span className="cond-icon">{b.icon}</span>
            {!compact && <span className="cond-label">{b.label}</span>}
            {!compact && c.remainingRounds != null && (
              <span className="cond-rounds">{c.remainingRounds}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}
