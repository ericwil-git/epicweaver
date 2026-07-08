/**
 * Deterministic mock model gateway (Phase 5).
 *
 * Interprets typed player utterances with simple keyword heuristics, proposes
 * engine tool calls, and templates family-safe narration from engine-confirmed
 * outcomes. Fully offline and reproducible — no external model required, so the
 * whole text loop is testable in CI.
 */

import type {
  AttributeName,
  DifficultyLabel,
  IntentParserOutput,
  NarrationOutput,
  RuntimeDMPacket,
} from "@epicweaver/shared-types";
import type { ConfirmedOutcome, ModelGateway, RecapInput } from "./gateway.js";

interface IntentRule {
  test: RegExp;
  intentType: string;
  attribute: AttributeName;
  skill?: string;
  difficulty: DifficultyLabel;
}

/** Maps common exploration verbs to a check the engine can resolve. */
const INTENT_RULES: IntentRule[] = [
  { test: /\b(attack|strike|hit|swing|slash|stab|shoot|fire|smite|bash)\b/, intentType: "attack", attribute: "might", skill: "melee", difficulty: "tough" },
  { test: /\b(inspect|examine|study|read|search|look)\b/, intentType: "investigate", attribute: "insight", skill: "perception", difficulty: "tough" },
  { test: /\b(sneak|hide|slip|creep)\b/, intentType: "stealth", attribute: "agility", skill: "stealth", difficulty: "tough" },
  { test: /\b(persuade|convince|talk|negotiate|calm)\b/, intentType: "persuade", attribute: "presence", skill: "persuasion", difficulty: "tough" },
  { test: /\b(climb|jump|lift|force|break|shove)\b/, intentType: "athletics", attribute: "might", skill: "athletics", difficulty: "tough" },
  { test: /\b(recall|know|arcana|rune|magic|lore)\b/, intentType: "lore", attribute: "intellect", skill: "arcana", difficulty: "tough" },
];

export class MockModelGateway implements ModelGateway {
  async parseIntent(input: {
    packet: RuntimeDMPacket;
    utterance: string;
  }): Promise<IntentParserOutput> {
    const text = input.utterance.toLowerCase();
    const actorId = input.packet.activeActorId ?? input.packet.playerCharacters[0]?.id ?? "unknown";

    const rule = INTENT_RULES.find((r) => r.test.test(text));
    if (rule) {
      return {
        actorId,
        intentType: rule.intentType,
        confidence: 0.9,
        requiresClarification: false,
        clarifyingQuestion: null,
        proposedActions: [
          {
            tool: "requestCheck",
            args: {
              actorId,
              attribute: rule.attribute,
              skill: rule.skill,
              difficulty: rule.difficulty,
            },
          },
        ],
      };
    }

    // Ambiguous or purely narrative utterance — no mechanics proposed.
    const ambiguous = text.trim().length < 3;
    return {
      actorId,
      intentType: ambiguous ? "unclear" : "freeform",
      confidence: ambiguous ? 0.3 : 0.6,
      requiresClarification: ambiguous,
      clarifyingQuestion: ambiguous ? "What would you like to do?" : null,
      proposedActions: [],
    };
  }

  async narrate(input: {
    packet: RuntimeDMPacket;
    confirmed: ConfirmedOutcome;
  }): Promise<NarrationOutput> {
    const { confirmed } = input;
    const nextActor = pickNextPrompt(input.packet, confirmed.actorName);

    let narration: string;
    switch (confirmed.kind) {
      case "check":
        narration =
          confirmed.flavor === "attack"
            ? narrateAttack(confirmed)
            : narrateCheck(confirmed);
        break;
      case "narration_only":
        narration = narrateFreeform(confirmed);
        break;
      default:
        narration = confirmed.publicDetail;
    }

    return {
      narration,
      publicEvents: [confirmed.publicDetail],
      privateMessages: [],
      nextPrompt: nextActor,
    };
  }

  async writeRecap(input: RecapInput): Promise<{ summary: string; nextHook: string }> {
    const beats = input.events.slice(-8);
    const summary =
      beats.length === 0
        ? `The heroes gathered for ${input.adventureTitle}, and the tale is just beginning.`
        : `In ${input.adventureTitle}, the party: ${beats.join("; ")}.`;
    return {
      summary,
      nextHook: "The wards still flicker on the Ashen Reach — another watchtower may already be failing.",
    };
  }
}

function narrateCheck(c: ConfirmedOutcome): string {
  const success = c.outcome === "success" || c.outcome === "critical_success";
  if (c.outcome === "critical_success") {
    return `${c.actorName} acts with uncanny skill — everything falls into place.`;
  }
  if (c.outcome === "critical_failure") {
    return `${c.actorName} tries, but it goes badly awry.`;
  }
  return success
    ? `${c.actorName} succeeds. ${c.publicDetail}`
    : `${c.actorName} falls short this time, but the moment isn't lost.`;
}

/** Rotating atmosphere so repeated freeform beats still read differently. */
const SCENE_FLAVORS = [
  "The Ashen Reach holds its breath.",
  "Dust drifts through the failing light.",
  "The old wards flicker, watchful.",
  "Somewhere in the ruin, something listens.",
  "Ash settles softly over the cold stones.",
];

/** Narrate a freeform (no-check) action so the table reflects what was done. */
function narrateFreeform(c: ConfirmedOutcome): string {
  const action = normalizeAction(c.playerAction);
  if (!action) {
    return `${c.actorName} considers the scene. ${c.publicDetail}`.trim();
  }
  const flavor = SCENE_FLAVORS[hashString(action) % SCENE_FLAVORS.length];
  return `${c.actorName} attempts to ${action}. ${flavor}`;
}

/** Turn a first-person player utterance into a base action clause. */
function normalizeAction(raw?: string): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  s = s.replace(/^(i['\u2019]?ll|i['\u2019]?m|i am|i will|we['\u2019]?ll|we|i|let['\u2019]?s)\s+/, "").trim();
  s = s.replace(/[.!?]+$/, "").trim();
  return s.length >= 2 ? s : null;
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Combat-flavored narration for an attack resolved via the dice engine. */
function narrateAttack(c: ConfirmedOutcome): string {
  if (c.outcome === "critical_success") {
    return `${c.actorName} strikes true — a devastating blow lands!`;
  }
  if (c.outcome === "critical_failure") {
    return `${c.actorName} swings wild and is thrown off balance.`;
  }
  const hit = c.outcome === "success";
  return hit
    ? `${c.actorName}'s attack connects — the blow bites home.`
    : `${c.actorName}'s strike glances away, doing no harm.`;
}

function pickNextPrompt(packet: RuntimeDMPacket, currentActor: string): string | null {
  const others = packet.playerCharacters.filter((p) => p.name !== currentActor);
  const next = others[0];
  return next ? `${next.name}, what do you do?` : null;
}
