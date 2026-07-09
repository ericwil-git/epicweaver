import type { ReactNode } from "react";

/**
 * Vector crest artwork for archetypes and ancestries.
 *
 * These SVG badges replace the emoji placeholders and are the graphically-rich
 * seam of the creation flow: crisp at any size, on-palette, and easy to evolve
 * into fuller illustrations (gradients, texture, animation) without touching the
 * Carousel or CharacterCreator — swap what an emblem returns.
 */

function Badge({ accent, children }: { accent: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" className="emblem-svg" aria-hidden focusable="false">
      <circle cx="32" cy="32" r="30" fill="#211712" stroke={accent} strokeWidth="2.5" />
      <circle cx="32" cy="25" r="26" fill="#ffffff" opacity="0.05" />
      {children}
    </svg>
  );
}

// --- Archetype crests -------------------------------------------------------

const ARCHETYPE_ICON: Record<string, () => ReactNode> = {
  guardian: () => (
    <>
      <path
        d="M32 15 L47 20 V32 C47 41 40 47 32 51 C24 47 17 41 17 32 V20 Z"
        fill="#e8a04c"
        opacity="0.92"
      />
      <path
        d="M32 22 V44 M23 31 H41"
        stroke="#211712"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </>
  ),
  ember_adept: () => (
    <>
      <path
        d="M32 15 C36 24 45 26 40 37 C38 43 34 45 32 50 C30 45 25 43 23 37 C21 31 27 31 27 24 C29 27 30 20 32 15 Z"
        fill="#f0743a"
      />
      <path
        d="M32 30 C34 34 37 36 34 41 C33 44 31 45 31 47 C30 44 28 43 28 40 C28 36 31 35 32 30 Z"
        fill="#ffd7a0"
      />
    </>
  ),
  frost_adept: () => (
    <g stroke="#7db8e8" strokeWidth="2.4" strokeLinecap="round" fill="none">
      <path d="M32 16 V48 M18.5 24 L45.5 40 M45.5 24 L18.5 40" />
      <path d="M32 21 l-3 3 M32 21 l3 3 M32 43 l-3 -3 M32 43 l3 -3" />
      <path d="M22 26 v4 M22 26 h4 M42 38 v-4 M42 38 h-4" />
      <path d="M42 26 v4 M42 26 h-4 M22 38 v-4 M22 38 h4" />
    </g>
  ),
  ranger: () => (
    <>
      <path d="M25 15 C37 21 37 43 25 49" fill="none" stroke="#8fb56b" strokeWidth="3" strokeLinecap="round" />
      <path d="M25 15 V49" stroke="#8fb56b" strokeWidth="1.4" />
      <path d="M19 32 H45" stroke="#f3e8dc" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M45 32 l-6 -3 M45 32 l-6 3" stroke="#f3e8dc" strokeWidth="2.4" strokeLinecap="round" fill="none" />
    </>
  ),
  shadow_scout: () => (
    <>
      <path
        d="M41 15 a17 17 0 1 0 0 34 a13.5 13.5 0 1 1 0 -34 Z"
        fill="#9a86c4"
        opacity="0.55"
      />
      <path d="M30 18 L34 26 L34 43 L26 43 L26 26 Z" fill="#dfe6ee" />
      <path d="M22 43 H38" stroke="#9a86c4" strokeWidth="3" strokeLinecap="round" />
      <circle cx="30" cy="48" r="2.2" fill="#9a86c4" />
    </>
  ),
  rogue: () => (
    <>
      <path
        d="M19 27 C24 22 40 22 45 27 C47 31 44 37 38 38 C34 38 34 34 32 34 C30 34 30 38 26 38 C20 37 17 31 19 27 Z"
        fill="#c98b5a"
      />
      <ellipse cx="26" cy="30" rx="3.2" ry="2.2" fill="#211712" />
      <ellipse cx="38" cy="30" rx="3.2" ry="2.2" fill="#211712" />
    </>
  ),
  warden: () => (
    <>
      <path d="M32 15 C43 20 45 37 32 50 C19 37 21 20 32 15 Z" fill="#6bbf7a" />
      <path d="M32 20 V45" stroke="#1c3a24" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M32 28 l6 -3 M32 34 l-6 -3 M32 40 l6 -3"
        stroke="#1c3a24"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </>
  ),
};

// --- Ancestry crests --------------------------------------------------------

const ANCESTRY_ICON: Record<string, () => ReactNode> = {
  human: () => (
    <>
      <circle cx="32" cy="25" r="7.5" fill="#e8a04c" />
      <path d="M19 47 C19 38 25 34 32 34 C39 34 45 38 45 47 Z" fill="#e8a04c" />
    </>
  ),
  high_elf: () => (
    <>
      <path
        d="M32 13 C33.5 26 38 30.5 51 32 C38 33.5 33.5 38 32 51 C30.5 38 26 33.5 13 32 C26 30.5 30.5 26 32 13 Z"
        fill="#d9c56a"
      />
      <circle cx="32" cy="32" r="3" fill="#fff4cf" />
    </>
  ),
  wood_elf: () => (
    <>
      <path d="M21 43 C21 28 34 19 47 19 C47 34 37 45 21 43 Z" fill="#6bbf7a" />
      <path d="M24 41 C31 34 41 26 45 22" stroke="#1c3a24" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </>
  ),
  dark_elf: () => (
    <>
      <path d="M40 15 a17 17 0 1 0 0 34 a13.5 13.5 0 1 1 0 -34 Z" fill="#8f7fc4" />
      <path d="M45 23 l1.3 3.4 3.4 1.3 -3.4 1.3 -1.3 3.4 -1.3 -3.4 -3.4 -1.3 3.4 -1.3 Z" fill="#d9c56a" />
    </>
  ),
  dwarf: () => (
    <>
      <rect x="21" y="19" width="22" height="10" rx="2.5" fill="#c98b5a" />
      <rect x="29.5" y="27" width="5" height="23" rx="2.5" fill="#8a6a4a" />
      <circle cx="26" cy="24" r="1.4" fill="#8a6a4a" />
      <circle cx="38" cy="24" r="1.4" fill="#8a6a4a" />
    </>
  ),
  hobbit: () => (
    <>
      <g fill="#9ec96b">
        <circle cx="25" cy="27" r="7.5" />
        <circle cx="39" cy="27" r="7.5" />
        <circle cx="32" cy="38" r="7.5" />
      </g>
      <path d="M32 40 V50" stroke="#6b8a3f" strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  pixie: () => (
    <>
      <g fill="#7db8e8" opacity="0.9">
        <path d="M32 33 C21 20 10 27 17 35 C10 42 21 47 32 34 Z" />
        <path d="M32 33 C43 20 54 27 47 35 C54 42 43 47 32 34 Z" />
      </g>
      <path d="M32 23 V45" stroke="#f3e8dc" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="32" cy="22" r="2.6" fill="#f3e8dc" />
    </>
  ),
};

const ARCHETYPE_ACCENT: Record<string, string> = {
  guardian: "#e8a04c",
  ember_adept: "#f0743a",
  frost_adept: "#7db8e8",
  ranger: "#8fb56b",
  shadow_scout: "#9a86c4",
  rogue: "#c98b5a",
  warden: "#6bbf7a",
};
const ANCESTRY_ACCENT: Record<string, string> = {
  human: "#e8a04c",
  high_elf: "#d9c56a",
  wood_elf: "#6bbf7a",
  dark_elf: "#8f7fc4",
  dwarf: "#c98b5a",
  hobbit: "#9ec96b",
  pixie: "#7db8e8",
};

export function ArchetypeEmblem({ k }: { k?: string }) {
  const icon = (k && ARCHETYPE_ICON[k]) || null;
  return (
    <Badge accent={(k && ARCHETYPE_ACCENT[k]) || "#e8a04c"}>
      {icon ? icon() : null}
    </Badge>
  );
}

export function AncestryEmblem({ k }: { k?: string }) {
  const icon = (k && ANCESTRY_ICON[k]) || null;
  return (
    <Badge accent={(k && ANCESTRY_ACCENT[k]) || "#e8a04c"}>
      {icon ? icon() : null}
    </Badge>
  );
}

/** The crest accent colour for a key — used to theme card glows per choice. */
export function archetypeAccent(k?: string): string {
  return (k && ARCHETYPE_ACCENT[k]) || "#e8a04c";
}
export function ancestryAccent(k?: string): string {
  return (k && ANCESTRY_ACCENT[k]) || "#e8a04c";
}
