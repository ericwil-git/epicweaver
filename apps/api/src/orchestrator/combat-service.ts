/**
 * Combat orchestration (§12.4): start an encounter, roll initiative, and walk
 * the turn order. The rules-engine owns the dice and ordering; this service
 * persists combat_state and broadcasts live updates to every device.
 *
 * Slice 1 tracks round + whose-turn only; per-turn action economy (primary /
 * minor / reaction / movement) and attack resolution arrive in later slices.
 */

import type {
  CombatActorView,
  CombatView,
  SessionPhase,
  TokenKind,
  TurnOrderEntry,
  Uuid,
} from "@epicweaver/shared-types";
import {
  CryptoRng,
  advanceTurn as advanceTurnOrder,
  rollInitiative,
  type InitiativeActor,
} from "@epicweaver/rules-engine";
import { withTransaction } from "../persistence/db.js";
import { appendEvent } from "../persistence/event-log.js";
import {
  getSession,
  listCharactersForSession,
  updateSessionPhase,
} from "../persistence/sessions.js";
import {
  clearCreatureInstances,
  deactivateCombat,
  getCombatState,
  listCreatureInstances,
  listEnemyTemplates,
  spawnCreatureInstance,
  startCombatState,
  updateActiveTurn,
} from "../persistence/combat.js";
import { getActiveHub } from "../realtime/active-hub.js";
import { makeEphemeralEvent } from "../realtime/envelope.js";
import { SessionError } from "./session-service.js";

/** Cap how many seeded enemies join a single encounter in Family Mode. */
const MAX_ENEMIES = 3;

/**
 * Build the client-facing combat view by resolving each turn-order entry to a
 * display name + HP from the live characters and creature instances.
 */
export async function buildCombatView(
  sessionId: string,
): Promise<CombatView | null> {
  const combat = await getCombatState(sessionId);
  if (!combat) return null;

  const [characters, creatures] = await Promise.all([
    listCharactersForSession(sessionId),
    listCreatureInstances(sessionId),
  ]);
  const byId = new Map<
    string,
    { name: string; currentHp: number; maxHp: number; defeated: boolean }
  >();
  for (const c of characters) {
    byId.set(c.id, {
      name: c.name,
      currentHp: c.currentHp,
      maxHp: c.maxHp,
      defeated: c.currentHp <= 0,
    });
  }
  for (const cr of creatures) {
    byId.set(cr.id, {
      name: cr.name,
      currentHp: cr.currentHp,
      maxHp: cr.maxHp,
      defeated: cr.defeated,
    });
  }

  const order: CombatActorView[] = combat.turnOrder.map((e) => {
    const info = byId.get(e.actorId);
    return {
      actorId: e.actorId,
      name: info?.name ?? "Unknown",
      kind: e.actorKind,
      initiative: e.initiative,
      currentHp: info?.currentHp ?? 0,
      maxHp: info?.maxHp ?? 0,
      defeated: info?.defeated ?? false,
    };
  });

  return {
    active: combat.active,
    round: combat.round,
    activeActorId: combat.activeActorId,
    order,
  };
}

/** Broadcast the full combat view to every device via an ephemeral state diff. */
function broadcastCombat(sessionId: string, combat: CombatView): void {
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("state.diff", sessionId, {
      changes: [
        {
          entity: "combat",
          id: sessionId,
          version: Date.now(),
          fields: combat as unknown as Record<string, unknown>,
        },
      ],
    }),
  );
}

function broadcastTurn(
  sessionId: string,
  activeActorId: Uuid,
  round: number,
): void {
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("turn.change", sessionId, {
      activeActorId,
      round,
      legalActions: [],
    }),
  );
}

function broadcastPhase(
  sessionId: string,
  phase: "combat_turn" | "exploration_turn",
  previousPhase: SessionPhase,
): void {
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("session.phase", sessionId, {
      phase,
      previousPhase,
    }),
  );
}

/**
 * Start combat: gather the party + seeded enemies, roll initiative, persist the
 * turn order, and move the session into the combat_turn phase.
 */
export async function startCombat(sessionId: string): Promise<CombatView> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);

  const [characters, templates] = await Promise.all([
    listCharactersForSession(sessionId),
    listEnemyTemplates(session.adventureId),
  ]);
  if (characters.length === 0) {
    throw new SessionError("No characters to enter combat", 409);
  }

  const previousPhase = session.phase;
  const rng = new CryptoRng();

  await withTransaction(async (client) => {
    // Fresh encounter: clear any leftover creatures from a prior fight.
    await clearCreatureInstances(client, sessionId);

    const actors: InitiativeActor[] = characters.map((c) => ({
      actorId: c.id,
      actorKind: "character" as TokenKind,
      agility: c.attributes.agility ?? 0,
    }));

    for (const t of templates.slice(0, MAX_ENEMIES)) {
      const instanceId = await spawnCreatureInstance(client, {
        sessionId,
        templateId: t.id,
        currentHp: t.baseHp,
      });
      actors.push({
        actorId: instanceId,
        actorKind: "creature" as TokenKind,
        // Creatures have no Agility attribute; derive a proxy from movement so
        // nimbler foes tend to act sooner (§12.4 tiebreak still favors players).
        agility: Math.round(t.movement / 2),
      });
    }

    const turnOrder: TurnOrderEntry[] = rollInitiative(rng, actors);
    const activeActorId = turnOrder[0]?.actorId ?? null;

    await startCombatState(client, {
      sessionId,
      round: 1,
      turnOrder,
      activeActorId,
    });
    await updateSessionPhase(client, sessionId, "combat_turn", "active");
    await appendEvent(client, sessionId, "combat.started", {
      round: 1,
      turnOrder,
      activeActorId,
    });
  });

  const combat = await buildCombatView(sessionId);
  if (!combat) throw new SessionError("Failed to start combat", 500);

  broadcastPhase(sessionId, "combat_turn", previousPhase);
  broadcastCombat(sessionId, combat);
  if (combat.activeActorId) {
    broadcastTurn(sessionId, combat.activeActorId, combat.round);
  }
  return combat;
}

/**
 * Advance to the next actor, skipping defeated creatures and incrementing the
 * round when the order wraps.
 */
export async function advanceCombatTurn(
  sessionId: string,
): Promise<CombatView> {
  const combat = await getCombatState(sessionId);
  if (!combat || !combat.active) {
    throw new SessionError("No active combat", 409);
  }

  const creatures = await listCreatureInstances(sessionId);
  const defeated = new Set(
    creatures.filter((c) => c.defeated).map((c) => c.id),
  );

  // Step forward until we land on a living actor (or exhaust the order once).
  let currentId: Uuid | null = combat.activeActorId;
  let round = combat.round;
  let nextId = currentId;
  for (let i = 0; i < combat.turnOrder.length; i += 1) {
    const step = advanceTurnOrder(combat.turnOrder, currentId, round);
    round = step.round;
    nextId = step.activeActorId;
    currentId = step.activeActorId;
    if (!defeated.has(step.activeActorId)) break;
  }
  if (!nextId) throw new SessionError("Empty turn order", 500);

  await withTransaction(async (client) => {
    await updateActiveTurn(client, sessionId, nextId!, round);
    await appendEvent(client, sessionId, "turn.advanced", {
      activeActorId: nextId,
      round,
    });
  });

  const view = await buildCombatView(sessionId);
  if (!view) throw new SessionError("Failed to advance turn", 500);
  broadcastCombat(sessionId, view);
  broadcastTurn(sessionId, nextId, round);
  return view;
}

/** End combat and return the session to exploration. */
export async function endCombat(sessionId: string): Promise<CombatView> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);
  const combat = await getCombatState(sessionId);
  if (!combat) throw new SessionError("No combat to end", 409);

  const previousPhase = session.phase;
  await withTransaction(async (client) => {
    await deactivateCombat(client, sessionId);
    await updateSessionPhase(client, sessionId, "exploration_turn", "active");
    await appendEvent(client, sessionId, "combat.ended", {
      round: combat.round,
    });
  });

  const view = await buildCombatView(sessionId);
  if (!view) throw new SessionError("Failed to end combat", 500);
  broadcastPhase(sessionId, "exploration_turn", previousPhase);
  broadcastCombat(sessionId, view);
  return view;
}
