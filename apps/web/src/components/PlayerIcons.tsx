/**
 * Player-shell tab glyphs (§20 phone terminal redesign).
 *
 * Refined inline-SVG line glyphs picked in design/player-ui-icons.html — gold
 * (`currentColor`) so they read on both the Grimoire (light) and Ember (dark)
 * themes. Final picks: Stats A · Spells A · Items A · Move D · Combat B · Hero A.
 */

type IconProps = { size?: number; className?: string };

const stroke = (size: number, children: React.ReactNode, className?: string) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const filled = (size: number, children: React.ReactNode, className?: string) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="currentColor"
    stroke="none"
    aria-hidden="true"
  >
    {children}
  </svg>
);

/** Stats — three bars (attributes). */
export const StatsIcon = ({ size = 24, className }: IconProps) =>
  stroke(
    size,
    <>
      <rect x="4" y="12" width="3.4" height="7" rx=".6" />
      <rect x="10.3" y="8" width="3.4" height="11" rx=".6" />
      <rect x="16.6" y="4" width="3.4" height="15" rx=".6" />
    </>,
    className,
  );

/** Spells — open spellbook (magic). */
export const SpellsIcon = ({ size = 24, className }: IconProps) =>
  stroke(
    size,
    <>
      <path d="M12 6.5C10 5 7 5 4.5 6.5V18C7 16.5 10 16.5 12 18c2-1.5 5-1.5 7.5 0V6.5C17 5 14 5 12 6.5Z" />
      <path d="M12 6.5V18" />
    </>,
    className,
  );

/** Items — treasure chest (inventory). */
export const ItemsIcon = ({ size = 24, className }: IconProps) =>
  stroke(
    size,
    <>
      <path d="M4 10v8.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10" />
      <path d="M3.2 10a8.8 3.8 0 0 1 17.6 0v.8H3.2z" />
      <path d="M4 13.5h16" />
      <rect x="11" y="12.2" width="2" height="3" rx=".5" />
    </>,
    className,
  );

/** Move — d-pad (movement). */
export const MoveIcon = ({ size = 24, className }: IconProps) =>
  stroke(
    size,
    <>
      <path d="M12 3.5 14 7h-4z" />
      <path d="M12 20.5 14 17h-4z" />
      <path d="M3.5 12 7 10v4z" />
      <path d="M20.5 12 17 10v4z" />
      <circle cx="12" cy="12" r="1.4" />
    </>,
    className,
  );

/** Combat — crossed spears (fight). Filled silhouette. */
export const CombatIcon = ({ size = 24, className }: IconProps) => {
  const spear = (
    <>
      <path d="M12 2 13.2 5.6 12 7.3 10.8 5.6Z" />
      <rect x="10.9" y="6.9" width="2.2" height="0.9" rx="0.3" />
      <rect x="11.4" y="7.6" width="1.2" height="12.7" rx="0.5" />
      <rect x="11.1" y="20" width="1.8" height="1.3" rx="0.4" />
    </>
  );
  return filled(
    size,
    <>
      <g transform="rotate(38 12 12)">{spear}</g>
      <g transform="rotate(-38 12 12)">{spear}</g>
    </>,
    className,
  );
};

/** Hero — bust (character). */
export const HeroIcon = ({ size = 24, className }: IconProps) =>
  stroke(
    size,
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 6 0 0 1 15 0" />
    </>,
    className,
  );

/** Sun / moon glyphs for the Grimoire ↔ Ember theme toggle. */
export const SunIcon = ({ size = 18, className }: IconProps) =>
  stroke(
    size,
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>,
    className,
  );

export const MoonIcon = ({ size = 18, className }: IconProps) =>
  stroke(
    size,
    <path d="M20 14.5A8 8 0 0 1 9.5 4 7 7 0 1 0 20 14.5Z" />,
    className,
  );

export type PlayerTab = "stats" | "spells" | "items" | "move" | "combat" | "hero";

export const TAB_ORDER: PlayerTab[] = [
  "stats",
  "spells",
  "items",
  "move",
  "combat",
  "hero",
];

export const TAB_META: Record<
  PlayerTab,
  { label: string; Icon: (p: IconProps) => React.ReactElement }
> = {
  stats: { label: "Stats", Icon: StatsIcon },
  spells: { label: "Spells", Icon: SpellsIcon },
  items: { label: "Items", Icon: ItemsIcon },
  move: { label: "Move", Icon: MoveIcon },
  combat: { label: "Combat", Icon: CombatIcon },
  hero: { label: "Hero", Icon: HeroIcon },
};
