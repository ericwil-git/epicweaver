/**
 * Deterministic combat-command parser (§8.5, combat slice 3).
 *
 * Turns a typed or spoken utterance made on the hero's turn — "I use Precision
 * Strike on the Gloom Hound", "shoot the brute with my crossbow", "attack the
 * scout", "mend Wynn" — into a concrete {@link CombatCommand} the engine can
 * execute via `useAction`. No LLM: this is keyword matching against the hero's
 * OWN weapons/abilities and the live roster, so mechanics stay authoritative and
 * predictable. Anything it can't map returns `{ type: "none" }`, which lets the
 * caller fall back to the freeform narrative loop.
 */

import type { AbilityDef, InventoryItem } from "@epicweaver/shared-types";

/** A roster row as the parser needs it (subset of the combat view). */
export interface RosterActor {
  actorId: string;
  name: string;
  kind: "creature" | "character" | string;
  defeated: boolean;
}

export interface ParserHero {
  id: string;
  inventory: InventoryItem[];
  abilities: AbilityDef[];
}

export type CombatCommand =
  | { type: "action"; kind: "weapon" | "ability"; ref?: string; targetId?: string }
  | { type: "clarify"; message: string }
  | { type: "none" };

const RANGED_VERBS = ["shoot", "fire", "loose", "snipe", "launch", "sling"];
const MELEE_VERBS = [
  "slash",
  "stab",
  "swing",
  "bash",
  "cleave",
  "smite",
  "chop",
  "thrust",
  "cut",
];
const ATTACK_VERBS = ["attack", "hit", "strike", "engage", "fight"];
const HEAL_VERBS = ["heal", "mend", "cure", "bandage", "restore", "patch"];
const GUARD_VERBS = ["guard", "protect", "ward", "shield", "defend", "brace", "cover"];
const DEBUFF_VERBS = ["snare", "hex", "hamper", "curse", "hinder", "ensnare", "tangle", "stagger"];

const isWeapon = (i: InventoryItem): boolean =>
  Boolean(i.equipped) && (Boolean(i.weaponSlot) || Boolean(i.damage));

/** Distinctive tokens of a name (words ≥3 letters), plus a de-pluralised form. */
function nameTokens(name: string): string[] {
  const words = name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3);
  const singular = words
    .filter((w) => w.endsWith("s") && w.length >= 4)
    .map((w) => w.slice(0, -1));
  return [...new Set([...words, ...singular])];
}

/** First roster actor whose name (or a distinctive word of it) appears in text. */
function matchTarget(text: string, actors: RosterActor[]): RosterActor | null {
  for (const a of actors) {
    if (text.includes(a.name.toLowerCase())) return a;
  }
  for (const a of actors) {
    if (nameTokens(a.name).some((t) => text.includes(t))) return a;
  }
  return null;
}

function pickWeapon(
  weapons: InventoryItem[],
  range: "melee" | "ranged",
): InventoryItem | undefined {
  return weapons.find((w) => w.range === range);
}

interface Chosen {
  kind: "weapon" | "ability";
  ref?: string;
  targetMode: "enemy" | "ally" | "self";
}

/**
 * Parse an utterance into a combat command for `hero` given the live `roster`.
 * Returns `{ type: "none" }` when the text isn't a recognizable combat action.
 */
export function parseCombatCommand(
  text: string,
  hero: ParserHero,
  roster: RosterActor[],
): CombatCommand {
  const lc = ` ${text.toLowerCase()} `;
  const has = (w: string): boolean => lc.includes(w);

  const abilities = hero.abilities.filter((a) => a.effect);
  const weapons = hero.inventory.filter(isWeapon);

  let chosen: Chosen | null = null;

  // 1. An ability/spell named outright ("use Precision Strike", "cast Frost Bolt").
  for (const a of abilities) {
    if (lc.includes(a.name.toLowerCase())) {
      chosen = { kind: "ability", ref: a.id, targetMode: a.effect!.target };
      break;
    }
  }

  // 2. A specific weapon named ("with my crossbow", "the warded blade").
  if (!chosen) {
    for (const w of weapons) {
      const named =
        lc.includes(w.name.toLowerCase()) ||
        nameTokens(w.name).some((t) => t.length >= 4 && has(t));
      if (named) {
        chosen = { kind: "weapon", ref: w.id, targetMode: "enemy" };
        break;
      }
    }
  }

  // 3. Verb-only intent → resolve to a weapon or heal ability.
  if (!chosen) {
    if (RANGED_VERBS.some(has)) {
      const w = pickWeapon(weapons, "ranged");
      chosen = w
        ? { kind: "weapon", ref: w.id, targetMode: "enemy" }
        : { kind: "weapon", targetMode: "enemy" };
    } else if (MELEE_VERBS.some(has)) {
      const w = pickWeapon(weapons, "melee");
      chosen = w
        ? { kind: "weapon", ref: w.id, targetMode: "enemy" }
        : { kind: "weapon", targetMode: "enemy" };
    } else if (ATTACK_VERBS.some(has)) {
      // Generic attack → the default primary weapon (no ref).
      chosen = { kind: "weapon", targetMode: "enemy" };
    } else if (HEAL_VERBS.some(has)) {
      const heal = abilities.find((a) => a.effect!.kind === "heal");
      if (heal) {
        chosen = { kind: "ability", ref: heal.id, targetMode: heal.effect!.target };
      }
    } else if (GUARD_VERBS.some(has)) {
      const buff = abilities.find(
        (a) => a.effect!.kind === "buff" && a.effect!.target !== "enemy",
      );
      if (buff) {
        chosen = { kind: "ability", ref: buff.id, targetMode: buff.effect!.target };
      }
    } else if (DEBUFF_VERBS.some(has)) {
      const debuff = abilities.find(
        (a) => a.effect!.kind === "buff" && a.effect!.target === "enemy",
      );
      if (debuff) {
        chosen = { kind: "ability", ref: debuff.id, targetMode: "enemy" };
      }
    }
  }

  if (!chosen) return { type: "none" };

  // ---- Resolve the target ----
  if (chosen.targetMode === "self") {
    return { type: "action", kind: chosen.kind, ref: chosen.ref, targetId: hero.id };
  }

  if (chosen.targetMode === "ally") {
    const allies = roster.filter((r) => r.kind === "character");
    const named = matchTarget(lc, allies);
    const targetId = named?.actorId ?? hero.id;
    return { type: "action", kind: chosen.kind, ref: chosen.ref, targetId };
  }

  // Enemy-targeted (attacks).
  const foes = roster.filter((r) => r.kind === "creature" && !r.defeated);
  if (foes.length === 0) {
    return { type: "clarify", message: "There are no foes left to strike." };
  }
  const named = matchTarget(lc, foes);
  if (named) {
    return { type: "action", kind: chosen.kind, ref: chosen.ref, targetId: named.actorId };
  }
  if (foes.length === 1) {
    return { type: "action", kind: chosen.kind, ref: chosen.ref, targetId: foes[0]!.actorId };
  }
  return {
    type: "clarify",
    message: `Which foe? ${foes.map((f) => f.name).join(", ")}.`,
  };
}
