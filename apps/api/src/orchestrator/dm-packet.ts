/**
 * RuntimeDMPacket compiler (§17.1).
 *
 * Compiles the per-turn packet from persisted state. Hidden facts are sourced
 * from the seed adventure secret and tagged so the safety layer can detect
 * leakage in public narration.
 */

import { ashesEncounter, hiddenFacts } from "@epicweaver/seed-content";
import type { RuntimeDMPacket, Uuid } from "@epicweaver/shared-types";
import { getSession, listCharactersForSession } from "../persistence/sessions.js";
import { replayEvents } from "../persistence/event-log.js";

export async function compileRuntimeDMPacket(
  sessionId: string,
  latestUtterance?: { participantId: Uuid; character: string; text: string },
): Promise<RuntimeDMPacket> {
  const session = await getSession(sessionId);
  if (!session) throw new Error("Session not found");
  const characters = await listCharactersForSession(sessionId);
  const events = await replayEvents(sessionId, Math.max(0, session.lastSeq - 8));

  const activeActorId = characters[0]?.id ?? null;

  return {
    adventureSummary:
      "Ashes of the Old Watch — failing wards on the Ashen Reach frontier.",
    tone: "family_adventure",
    safety: { gore: "low", horror: "low", characterDeath: "always_stabilize" },
    currentScene: {
      id: session.currentSceneId ?? "scene_intro",
      title: "The Ashen Reach",
      mapInstanceId: null,
    },
    sessionPhase: session.phase,
    activeActorId,
    playerCharacters: characters.map((c) => ({
      id: c.id,
      name: c.name,
      archetype: c.archetype,
      currentHp: c.currentHp,
      defense: c.defense,
      position: null,
      conditions: [],
    })),
    activeNPCs: [],
    knownFacts: ["The villagers fear the ash-cloaked raiders."],
    hiddenFacts: hiddenFacts(),
    mapState: { gridW: 12, gridH: 10, revealed: [] },
    openQuests: [ashesEncounter.clue],
    recentSummary: events.map((e) => e.type).join(", "),
    pendingConsequences: [],
    improvisationBoundaries: [
      "May invent minor NPCs and flavor.",
      "May NOT alter the sealed-cache secret or safety settings.",
    ],
    latestUtterances: latestUtterance ? [latestUtterance] : [],
  };
}
