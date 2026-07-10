/**
 * Combat orchestration (§12.4, §12.6): start an encounter, roll initiative,
 * resolve attacks, and walk the turn order. The rules-engine owns all dice,
 * initiative, and attack math; this service persists state and broadcasts live
 * updates to every device.
 *
 * Slice 2 adds attack resolution: heroes attack a chosen foe on their turn;
 * enemy turns auto-resolve against the most-wounded hero; combat ends on
 * victory (all foes down) or defeat (all heroes down). One action per hero turn
 * (an attack passes the initiative); full TurnState action-economy enforcement
 * is still deferred.
 */

import type {
  ActiveCondition,
  AttackOutcome,
  AttackResult,
  CombatActionOutcome,
  CombatActorView,
  CombatView,
  ConditionName,
  CoverKind,
  GridPosition,
  RulesProfile,
  SessionPhase,
  StatValue,
  TokenKind,
  TurnOrderEntry,
  Uuid,
  WorldView,
} from "@epicweaver/shared-types";
import {
  CryptoRng,
  abilityModifier,
  advanceTurn as advanceTurnOrder,
  applyCondition,
  chebyshev,
  conditionAttackModifier,
  conditionDamageModifier,
  conditionDefenseBonus,
  coverAtTile,
  creatureStatsForTier,
  findPath,
  reachableTiles,
  resolveAttack,
  resolveStat,
  rollDamage,
  rollInitiative,
  tickEndOfTurn,
  tickStartOfTurn,
  tilesInRadius,
  toModifiers,
  type InitiativeActor,
} from "@epicweaver/rules-engine";
import { withTransaction } from "../persistence/db.js";
import type { PoolClient } from "pg";
import { appendEvent } from "../persistence/event-log.js";
import {
  getCharacter,
  getSession,
  getSessionLocationKey,
  listCharactersForSession,
  listParticipants,
  updateSessionLocation,
  updateSessionPhase,
} from "../persistence/sessions.js";
import {
  clearCreatureInstances,
  createMapInstance,
  deactivateCombat,
  ensureCharacterInstance,
  getCombatState,
  getMapInstance,
  listCharacterInstances,
  listCreatureInstances,
  listEnemyTemplates,
  spawnCreatureInstance,
  startCombatState,
  updateActiveTurn,
  updateCharacterInstanceConditions,
  updateCharacterInstanceHp,
  updateCharacterInstancePosition,
  updateCreatureConditions,
  updateCreatureHp,
  updateCreaturePosition,
  updateMapRevealed,
} from "../persistence/combat.js";
import { getActiveHub } from "../realtime/active-hub.js";
import { makeEphemeralEvent } from "../realtime/envelope.js";
import {
  formatAttackLine,
  formatBuffLine,
  formatConditionFadeLine,
  formatConditionTickLine,
  formatDebuffLine,
  formatHealLine,
  formatOutcomeLine,
} from "./combat-format.js";
import {
  equippedAttackModifiers,
  equippedDefenseModifiers,
  equippedWeaponDamage,
  equippedWeaponRange,
} from "./equipment.js";
import { heroAttackBonus, heroDamageExpr } from "./hero-attack.js";
import { resolveRulesProfile } from "./rules-profile.js";
import { SessionError, buildSnapshot, worldViewFor } from "./session-service.js";
import { awardExperience } from "./character-progression-service.js";
import { parseCombatCommand } from "./combat-command.js";
import {
  ashesCreatures,
  ashesEncounter,
  ashesWorld,
  type WorldLocation,
} from "@epicweaver/seed-content";

/** Fallback enemy cap when a profile omits one. */
const MAX_ENEMIES = 3;

/** XP a defeated foe is worth per point of its (scaled) max HP. */
const VICTORY_XP_PER_CREATURE_HP = 4;
/** Floor so even a trivial foe grants a small, satisfying reward. */
const MIN_CREATURE_XP = 20;

/**
 * XP a single foe is worth, scaled by its toughness. Using max HP means the
 * enemy-scaling dial (tier / hpMultiplier) automatically feeds progression:
 * beefier foes are worth more.
 */
export function creatureXpReward(maxHp: number): number {
  return Math.max(
    MIN_CREATURE_XP,
    Math.round(Math.max(0, maxHp) * VICTORY_XP_PER_CREATURE_HP),
  );
}

/** Shared RNG for initiative and attack rolls. */
const rng = new CryptoRng();

/** Chebyshev radius a hero "sees" (reveals) around its tile during exploration. */
const REVEAL_RADIUS = 2;

/** Attack reach in tiles: melee is adjacency; ranged weapons reach across the grid. */
const MELEE_REACH = 1;
const RANGED_RANGE = 6;

/** Grow a fog-of-war revealed set to include the discs around given centers. */
function mergeReveal(
  existing: string[],
  grid: { gridW: number; gridH: number },
  centers: GridPosition[],
): string[] {
  const set = new Set(existing);
  for (const c of centers) {
    for (const t of tilesInRadius(grid, c, REVEAL_RADIUS)) {
      set.add(`${t.x},${t.y}`);
    }
  }
  return [...set];
}

/** Push a fresh session snapshot to every device (exploration map + positions). */
async function broadcastSnapshot(sessionId: string): Promise<void> {
  const hub = getActiveHub();
  if (!hub) return;
  const snapshot = await buildSnapshot(sessionId);
  const event = {
    type: "session.state" as const,
    sessionId,
    seq: -1,
    ts: new Date().toISOString(),
    payload: { snapshot: snapshot as unknown as Record<string, unknown> },
  };
  hub.broadcastToSession(sessionId, event);
  hub.broadcastToCentral(sessionId, event);
}

/** The world location the party currently stands in (defaults to the start). */
async function currentLocation(sessionId: string): Promise<WorldLocation> {
  const key = (await getSessionLocationKey(sessionId)) ?? ashesWorld.start;
  return (
    ashesWorld.locations.find((l) => l.key === key) ??
    ashesWorld.locations.find((l) => l.key === ashesWorld.start)!
  );
}

/**
 * Create a location's tactical grid, stand the heroes in its entry zone, and
 * seed fog around them — one transaction. Shared by scene entry + travel.
 */
async function layScene(
  client: PoolClient,
  sessionId: string,
  location: WorldLocation,
  characters: { id: string; currentHp: number; maxHp: number }[],
): Promise<void> {
  await createMapInstance(client, {
    sessionId,
    gridW: location.map.gridW,
    gridH: location.map.gridH,
    terrain: location.map.terrain,
  });
  const grid = { gridW: location.map.gridW, gridH: location.map.gridH };
  const seen: GridPosition[] = [];
  for (const [i, c] of characters.entries()) {
    await ensureCharacterInstance(client, {
      sessionId,
      characterId: c.id,
      currentHp: c.currentHp,
      maxHp: c.maxHp,
    });
    const tile = location.map.entryZone[i % location.map.entryZone.length];
    if (tile) {
      await updateCharacterInstancePosition(client, sessionId, c.id, tile);
      seen.push(tile);
    }
  }
  await updateMapRevealed(client, sessionId, mergeReveal([], grid, seen));
}

/**
 * Lay down the current location's tactical grid for exploration: create the
 * MapInstance, stand heroes in the entry zone, and seed fog around them.
 * Idempotent — a no-op once a map exists, but a leftover map with no fog (e.g.
 * from a fight) gets re-fogged around current positions.
 */
export async function ensureSceneMap(sessionId: string): Promise<void> {
  const existing = await getMapInstance(sessionId);
  const characters = await listCharactersForSession(sessionId);
  if (characters.length === 0) return;
  const location = await currentLocation(sessionId);
  const grid = { gridW: location.map.gridW, gridH: location.map.gridH };

  if (existing) {
    if (existing.revealed.length > 0) return;
    const insts = await listCharacterInstances(sessionId);
    const centers = insts.filter((i) => i.position).map((i) => i.position!);
    if (centers.length === 0) return;
    await withTransaction((client) =>
      updateMapRevealed(client, sessionId, mergeReveal([], grid, centers)),
    );
    await broadcastSnapshot(sessionId);
    return;
  }

  await withTransaction((client) =>
    layScene(client, sessionId, location, characters),
  );
  await broadcastSnapshot(sessionId);
}

/**
 * Travel the party to a directly-connected world location: swap the tactical
 * grid, place the heroes at its entry, clear lingering foes, and narrate.
 * Blocked during an active fight.
 */
export async function travel(sessionId: string, to: string): Promise<WorldView> {
  const state = await getCombatState(sessionId);
  if (state?.active) {
    throw new SessionError("Finish the fight before you travel.", 409);
  }
  const here = await currentLocation(sessionId);
  if (here.key === to) return worldViewFor(here.key);
  if (!here.connections.includes(to)) {
    throw new SessionError("You can't travel there from here.", 409);
  }
  const target = ashesWorld.locations.find((l) => l.key === to);
  if (!target) throw new SessionError("Unknown location", 404);

  const characters = await listCharactersForSession(sessionId);
  await withTransaction(async (client) => {
    await updateSessionLocation(client, sessionId, target.key);
    await clearCreatureInstances(client, sessionId);
    await layScene(client, sessionId, target, characters);
    await appendEvent(client, sessionId, "party.traveled", {
      from: here.key,
      to: target.key,
    });
  });
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("notification", sessionId, {
      kind: "info",
      body: `The party travels to ${target.name}.`,
    }),
  );
  await broadcastSnapshot(sessionId);
  return worldViewFor(target.key);
}

interface Combatant {
  id: Uuid;
  kind: TokenKind;
  name: string;
  currentHp: number;
  maxHp: number;
  defense: number;
  /** Deep model: heroes carry typed modifiers; creatures a plain number. */
  attackBonus: StatValue;
  damageExpr: string;
  defeated: boolean;
  /** Active status effects (buffs/debuffs); creatures carry none for now. */
  conditions: ActiveCondition[];
  /** Tactical-grid tile the token holds (null before a map is laid). */
  position: GridPosition | null;
  /** Max attack distance in tiles: melee reach (1) or ranged weapon range. */
  reach: number;
}

async function loadRoster(sessionId: string): Promise<Map<string, Combatant>> {
  const [characters, creatures, charInstances] = await Promise.all([
    listCharactersForSession(sessionId),
    listCreatureInstances(sessionId),
    listCharacterInstances(sessionId),
  ]);
  const instByCharacter = new Map(
    charInstances.map((i) => [i.characterId, i]),
  );
  const roster = new Map<string, Combatant>();
  for (const c of characters) {
    // Attack, damage, and defense fold in equipped gear (deep item modifiers).
    const attackBonus: StatValue = [
      ...heroAttackBonus(c.attributes),
      ...equippedAttackModifiers(c.inventory),
    ];
    const defense =
      c.defense + resolveStat(equippedDefenseModifiers(c.inventory)).total;
    // Live HP comes from the per-session instance; the sheet stays pristine.
    const inst = instByCharacter.get(c.id);
    const currentHp = inst?.currentHp ?? c.currentHp;
    const maxHp = inst?.maxHp ?? c.maxHp;
    const conditions = inst?.conditions ?? [];
    roster.set(c.id, {
      id: c.id,
      kind: "character",
      name: c.name,
      currentHp,
      maxHp,
      // Active buffs (e.g. "guarded") fold into defense while they last.
      defense: defense + conditionDefenseBonus(conditions),
      attackBonus,
      damageExpr: equippedWeaponDamage(c.inventory) ?? heroDamageExpr(c.attributes),
      defeated: inst?.defeated ?? currentHp <= 0,
      conditions,
      position: inst?.position ?? null,
      // A ranged armament reaches across the grid; melee must be adjacent.
      reach: equippedWeaponRange(c.inventory) === "ranged" ? RANGED_RANGE : MELEE_REACH,
    });
  }
  for (const cr of creatures) {
    roster.set(cr.id, {
      id: cr.id,
      kind: "creature",
      name: cr.name,
      currentHp: cr.currentHp,
      maxHp: cr.maxHp,
      defense: cr.defense,
      attackBonus: cr.attackBonus,
      damageExpr: cr.damageExpr,
      defeated: cr.defeated,
      conditions: cr.conditions,
      position: cr.position ?? null,
      // Foes strike in melee for now (positioned enemy tactics come later).
      reach: MELEE_REACH,
    });
  }
  return roster;
}

const livingHeroes = (roster: Map<string, Combatant>) =>
  [...roster.values()].filter((c) => c.kind === "character" && !c.defeated);
const livingCreatures = (roster: Map<string, Combatant>) =>
  [...roster.values()].filter((c) => c.kind === "creature" && !c.defeated);

/**
 * Reward the party for winning an encounter: every hero who was in the fight
 * earns XP scaled by the foes they beat (tougher foes are worth more). Whether
 * that levels them up is the progression dial's call (handled by the progression
 * service, which also broadcasts sheet updates + level-up reveals). Best-effort:
 * a failed grant never blocks the victory.
 */
async function awardVictoryXp(
  sessionId: string,
  roster: Map<string, Combatant>,
): Promise<void> {
  const creatures = [...roster.values()].filter((c) => c.kind === "creature");
  const amount = creatures.reduce(
    (sum, c) => sum + creatureXpReward(c.maxHp),
    0,
  );
  if (amount <= 0) return;
  const heroes = [...roster.values()].filter((c) => c.kind === "character");
  for (const hero of heroes) {
    try {
      await awardExperience({ sessionId, characterId: hero.id, amount });
    } catch {
      /* a single failed grant shouldn't undo the win */
    }
  }
}

/**
 * Build the client-facing combat view by resolving each turn-order entry to a
 * display name + HP from the live characters and creature instances.
 */
export async function buildCombatView(
  sessionId: string,
): Promise<CombatView | null> {
  const combat = await getCombatState(sessionId);
  if (!combat) return null;

  const [characters, creatures, charInstances, mapInstance] = await Promise.all([
    listCharactersForSession(sessionId),
    listCreatureInstances(sessionId),
    listCharacterInstances(sessionId),
    getMapInstance(sessionId),
  ]);
  const instByCharacter = new Map(
    charInstances.map((i) => [i.characterId, i]),
  );
  const byId = new Map<
    string,
    {
      name: string;
      currentHp: number;
      maxHp: number;
      defeated: boolean;
      conditions: ActiveCondition[];
      position: GridPosition | null;
      reach: number;
    }
  >();
  for (const c of characters) {
    // Prefer the per-session instance's live HP over the pristine sheet.
    const inst = instByCharacter.get(c.id);
    const currentHp = inst?.currentHp ?? c.currentHp;
    byId.set(c.id, {
      name: c.name,
      currentHp,
      maxHp: inst?.maxHp ?? c.maxHp,
      defeated: inst?.defeated ?? currentHp <= 0,
      conditions: inst?.conditions ?? [],
      position: inst?.position ?? null,
      reach: equippedWeaponRange(c.inventory) === "ranged" ? RANGED_RANGE : MELEE_REACH,
    });
  }
  for (const cr of creatures) {
    byId.set(cr.id, {
      name: cr.name,
      currentHp: cr.currentHp,
      maxHp: cr.maxHp,
      defeated: cr.defeated,
      conditions: cr.conditions,
      position: cr.position ?? null,
      reach: MELEE_REACH,
    });
  }

  const coverFor = (pos: GridPosition | null): CoverKind =>
    mapInstance && pos ? coverAtTile(mapInstance, pos) : "none";

  const order: CombatActorView[] = combat.turnOrder.map((e) => {
    const info = byId.get(e.actorId);
    const cover = coverFor(info?.position ?? null);
    return {
      actorId: e.actorId,
      name: info?.name ?? "Unknown",
      kind: e.actorKind,
      initiative: e.initiative,
      currentHp: info?.currentHp ?? 0,
      maxHp: info?.maxHp ?? 0,
      defeated: info?.defeated ?? false,
      conditions: info?.conditions ?? [],
      ...(info?.position ? { position: info.position } : {}),
      ...(info ? { reach: info.reach } : {}),
      ...(cover !== "none" ? { cover } : {}),
    };
  });

  // Reachable tiles for the ACTIVE actor: what the current mover can step to,
  // honoring terrain cost + other tokens (the phone highlights these to move).
  let reachable: GridPosition[] | undefined;
  const activePos = combat.activeActorId
    ? byId.get(combat.activeActorId)?.position
    : null;
  if (mapInstance && combat.activeActorId && activePos) {
    const budget =
      creatures.find((c) => c.id === combat.activeActorId)?.movement ??
      characters.find((c) => c.id === combat.activeActorId)?.movement ??
      0;
    const blocked = [...byId.entries()]
      .filter(([id, v]) => id !== combat.activeActorId && !v.defeated && v.position)
      .map(([, v]) => v.position!);
    reachable = reachableTiles(
      { terrain: mapInstance.terrain, gridW: mapInstance.gridW, gridH: mapInstance.gridH },
      activePos,
      budget,
      blocked,
    );
  }

  // Foes the ACTIVE hero can strike this turn: living creatures within its
  // attack reach (Chebyshev). Positionless scenes leave this undefined so the
  // classic tap-any-foe flow still works.
  let targetableIds: Uuid[] | undefined;
  const activeInfo = combat.activeActorId ? byId.get(combat.activeActorId) : undefined;
  const activeEntry = combat.turnOrder.find((e) => e.actorId === combat.activeActorId);
  if (activeEntry?.actorKind === "character" && activeInfo?.position) {
    const here = activeInfo.position;
    targetableIds = creatures
      .filter((c) => !c.defeated && c.position)
      .filter((c) => chebyshev(here, c.position!) <= activeInfo.reach)
      .map((c) => c.id);
  }

  return {
    active: combat.active,
    round: combat.round,
    activeActorId: combat.activeActorId,
    order,
    ...(mapInstance
      ? {
          map: {
            gridW: mapInstance.gridW,
            gridH: mapInstance.gridH,
            terrain: mapInstance.terrain,
          },
        }
      : {}),
    ...(reachable ? { reachable } : {}),
    ...(targetableIds ? { targetableIds } : {}),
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

/** Broadcast a combat line: logged on every screen (and spoken at the table). */
function broadcastLine(sessionId: string, line: string): void {
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("notification", sessionId, { kind: "combat", body: line }),
  );
}

/** Resolve one attack, persist the damage, mutate the roster, and narrate. */
async function performAttack(
  sessionId: string,
  attacker: Combatant,
  target: Combatant,
  profile: RulesProfile,
  override?: {
    attackBonus?: StatValue;
    damageExpr?: string;
    actionLabel?: string;
    /** A condition applied to the (creature) target on a hit — an attack rider. */
    rider?: { condition: ConditionName; durationRounds: number | null };
  },
): Promise<AttackResult> {
  // Enemy scaling is the difficulty dial: only creatures (foes) are scaled;
  // hero attacks are never touched by the profile.
  const isEnemy = attacker.kind === "creature";
  const resolvedBonus = resolveStat(override?.attackBonus ?? attacker.attackBonus);
  // Conditions on the attacker (staggered/frightened/prone/hidden…) shift the
  // to-hit; applied here at roll time so an expired condition no longer bites.
  const rollPenalty = conditionAttackModifier(attacker.conditions);
  const attackBonus =
    (isEnemy
      ? resolvedBonus.total + profile.enemyScaling.toHitModifier
      : resolvedBonus.total) + rollPenalty;
  const damageMultiplier = isEnemy ? profile.enemyScaling.damageMultiplier : 1;

  // Cover the target enjoys from the tile it stands on raises its effective
  // Defense (partial +2, heavy +5 with a hindrance to the attacker) — §12.6.
  let cover: CoverKind = "none";
  if (target.position) {
    const map = await getMapInstance(sessionId);
    if (map) cover = coverAtTile(map, target.position);
  }

  const res = resolveAttack(rng, {
    attackerId: attacker.id,
    targetId: target.id,
    attackBonus,
    damageExpr: override?.damageExpr ?? attacker.damageExpr,
    targetDefense: target.defense,
    targetHp: target.currentHp,
    cover,
    damageMultiplier,
    // Weakened (and kin) soften the attacker's blows.
    flatDamageModifier: conditionDamageModifier(attacker.conditions),
  });

  await withTransaction(async (client) => {
    if (target.kind === "creature") {
      await updateCreatureHp(
        client,
        target.id,
        res.targetHpAfter,
        res.targetDefeated,
      );
    } else {
      await updateCharacterInstanceHp(
        client,
        sessionId,
        target.id,
        res.targetHpAfter,
        res.targetDefeated,
      );
    }
    await appendEvent(client, sessionId, "attack.resolved", {
      attackerId: attacker.id,
      targetId: target.id,
      hit: res.hit,
      critical: res.critical,
      damage: res.damageRolled,
      targetHpAfter: res.targetHpAfter,
      defeated: res.targetDefeated,
    });
  });

  target.currentHp = res.targetHpAfter;
  target.defeated = res.targetDefeated;

  broadcastLine(
    sessionId,
    formatAttackLine(
      profile.presentation,
      attacker.name,
      target.name,
      res,
      resolvedBonus.parts,
      override?.actionLabel,
    ),
  );

  // Attack rider: a hit that lands a status condition on a (surviving) foe.
  if (
    override?.rider &&
    res.hit &&
    !res.targetDefeated &&
    target.kind === "creature"
  ) {
    const next = applyCondition(
      target.conditions,
      override.rider.condition,
      override.rider.durationRounds,
      attacker.id,
    );
    target.conditions = next;
    await withTransaction((client) =>
      updateCreatureConditions(client, target.id, next),
    );
    broadcastLine(
      sessionId,
      formatDebuffLine(
        profile.presentation,
        attacker.name,
        override?.actionLabel ?? "the strike",
        override.rider.condition,
        target.name,
        true,
      ),
    );
  }

  const view = await buildCombatView(sessionId);
  if (view) broadcastCombat(sessionId, view);
  return res;
}

/**
 * Step forward from `cursor`, auto-resolving enemy attacks, until a living hero
 * is active or combat ends. Persists the active hero, broadcasts, and returns
 * the resulting view.
 */
async function resolveTurnsUntilHero(
  sessionId: string,
  cursor: Uuid | null,
  round: number,
  profile: RulesProfile,
): Promise<CombatView> {
  const combat = await getCombatState(sessionId);
  if (!combat) throw new SessionError("No combat state", 500);
  const order = combat.turnOrder;
  const roster = await loadRoster(sessionId);

  let current = cursor;
  let currentRound = round;

  for (let steps = 0; steps <= order.length; steps += 1) {
    const step = advanceTurnOrder(order, current, currentRound);
    currentRound = step.round;
    current = step.activeActorId;
    const actor = roster.get(current);
    if (!actor || actor.defeated) continue;

    // Start of this actor's turn: apply ongoing damage (bleeding), then tick
    // durations down and announce anything that has run out. Symmetric for
    // heroes and foes.
    await tickConditionsAtTurnStart(sessionId, actor, profile);
    if (actor.defeated) {
      // Bled out on their own turn. End combat if a whole side is down;
      // otherwise skip this actor and keep advancing.
      if (actor.kind === "creature" && livingCreatures(roster).length === 0) {
        const view = await endCombat(
          sessionId,
          formatOutcomeLine(profile.presentation, "victory"),
        );
        await awardVictoryXp(sessionId, roster);
        return view;
      }
      if (actor.kind === "character" && livingHeroes(roster).length === 0) {
        return endCombat(sessionId, formatOutcomeLine(profile.presentation, "defeat"));
      }
      continue;
    }

    if (actor.kind === "creature") {
      const targets = livingHeroes(roster);
      if (targets.length === 0) {
        return endCombat(sessionId, formatOutcomeLine(profile.presentation, "defeat"));
      }
      targets.sort((a, b) => a.currentHp - b.currentHp);
      await performAttack(sessionId, actor, targets[0]!, profile);
      if (livingHeroes(roster).length === 0) {
        return endCombat(sessionId, formatOutcomeLine(profile.presentation, "defeat"));
      }
      continue;
    }

    // Living hero — their turn begins.
    await withTransaction(async (client) => {
      await updateActiveTurn(client, sessionId, current!, currentRound);
      await appendEvent(client, sessionId, "turn.advanced", {
        activeActorId: current,
        round: currentRound,
      });
    });
    const view = await buildCombatView(sessionId);
    if (!view) throw new SessionError("Failed to advance turn", 500);
    broadcastCombat(sessionId, view);
    broadcastTurn(sessionId, current, currentRound);
    return view;
  }

  // No living hero found — end in defeat as a safety net.
  return endCombat(sessionId, formatOutcomeLine(profile.presentation, "defeat"));
}

/**
 * Apply an actor's start-of-turn condition effects: ongoing damage (bleeding),
 * then decrement durations and expire anything that has run out. Mutates the
 * combatant (HP / defeated / conditions) and persists + broadcasts.
 */
async function tickConditionsAtTurnStart(
  sessionId: string,
  actor: Combatant,
  profile: RulesProfile,
): Promise<void> {
  if (actor.conditions.length === 0) return;

  // 1. Ongoing damage (e.g. bleeding).
  const start = tickStartOfTurn(actor.conditions);
  if (start.damage > 0 && !actor.defeated) {
    const after = Math.max(0, actor.currentHp - start.damage);
    const defeated = after <= 0;
    await withTransaction(async (client) => {
      if (actor.kind === "creature") {
        await updateCreatureHp(client, actor.id, after, defeated);
      } else {
        await updateCharacterInstanceHp(client, sessionId, actor.id, after, defeated);
      }
    });
    actor.currentHp = after;
    actor.defeated = defeated;
    broadcastLine(
      sessionId,
      formatConditionTickLine(profile.presentation, actor.name, start.damage),
    );
    const view = await buildCombatView(sessionId);
    if (view) broadcastCombat(sessionId, view);
  }

  // 2. Duration decrement + expiry.
  const end = tickEndOfTurn(actor.conditions);
  await withTransaction((client) =>
    actor.kind === "creature"
      ? updateCreatureConditions(client, actor.id, end.conditions)
      : updateCharacterInstanceConditions(client, sessionId, actor.id, end.conditions),
  );
  actor.conditions = end.conditions;
  for (const expired of end.expired) {
    broadcastLine(
      sessionId,
      formatConditionFadeLine(profile.presentation, actor.name, expired),
    );
  }
}

/**
 * Start combat: gather the party + seeded enemies, roll initiative, persist the
 * turn order, and move the session into the combat_turn phase.
 */
export async function startCombat(sessionId: string): Promise<CombatView> {
  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);

  const profile = resolveRulesProfile(sessionId);
  const [characters, templates] = await Promise.all([
    listCharactersForSession(sessionId),
    listEnemyTemplates(session.adventureId),
  ]);
  if (characters.length === 0) {
    throw new SessionError("No characters to enter combat", 409);
  }

  const previousPhase = session.phase;

  // The fight happens at the party's current world location: its map + its
  // authored foes (falling back to the seed encounter if the location has none).
  const location = await currentLocation(sessionId);
  const placements = location.encounter?.placements ?? ashesEncounter.placements;

  // Resolve creature placements. Placements reference creature KEYS
  // ("ash_scout"); the DB stores templates by name, so bridge key → name (seed)
  // → template row. Dormant foes sit out the opener.
  const cap = profile.maxEnemies ?? MAX_ENEMIES;
  const templateByName = new Map(templates.map((t) => [t.name, t] as const));
  const nameByKey = new Map(ashesCreatures.map((c) => [c.key, c.name] as const));
  type SpawnEntry = { template: (typeof templates)[number]; position?: GridPosition };
  type PlacedEntry = { template: (typeof templates)[number]; position: GridPosition };
  const placed: PlacedEntry[] = placements
    .filter((p) => !p.dormant)
    .map((p) => {
      const name = nameByKey.get(p.templateId);
      const template = name ? templateByName.get(name) : undefined;
      return template ? { template, position: p.position } : null;
    })
    .filter((x): x is PlacedEntry => x !== null)
    .slice(0, cap);
  // Fall back to the flat set (positionless) if placements don't resolve.
  const spawnPlan: SpawnEntry[] =
    placed.length > 0
      ? placed
      : templates.slice(0, cap).map((template) => ({ template }));
  const entryZone = location.map.entryZone;

  await withTransaction(async (client) => {
    // Fresh encounter: clear leftover creatures and lay down the scene's grid.
    await clearCreatureInstances(client, sessionId);
    await createMapInstance(client, {
      sessionId,
      gridW: location.map.gridW,
      gridH: location.map.gridH,
      terrain: location.map.terrain,
    });

    // Ensure every hero has a per-session runtime instance (idempotent, so
    // injuries from an earlier encounter this session carry forward), then
    // stand them in the entry zone (cycling across the available entry tiles).
    for (const [i, c] of characters.entries()) {
      await ensureCharacterInstance(client, {
        sessionId,
        characterId: c.id,
        currentHp: c.currentHp,
        maxHp: c.maxHp,
      });
      const tile = entryZone[i % entryZone.length];
      if (tile) {
        await updateCharacterInstancePosition(client, sessionId, c.id, tile);
      }
    }

    const actors: InitiativeActor[] = characters.map((c) => ({
      actorId: c.id,
      actorKind: "character" as TokenKind,
      // Agility is a 3–18 score; initiative uses its modifier so heroes and
      // creatures (movement-derived proxy) sit on the same small scale.
      agility: abilityModifier(c.attributes.agility ?? 10),
    }));

    for (const { template: t, position } of spawnPlan) {
      // HP baseline: the template's own HP, or a tier baseline when the profile
      // sets one (buff/nerf a whole campaign by a single number). Then apply
      // the hpMultiplier dial. max_hp is persisted so the HP bar stays honest.
      const tierHp =
        profile.enemyScaling.tier != null
          ? creatureStatsForTier(profile.enemyScaling.tier).baseHp
          : t.baseHp;
      const scaledHp = Math.max(
        1,
        Math.round(tierHp * profile.enemyScaling.hpMultiplier),
      );
      const instanceId = await spawnCreatureInstance(client, {
        sessionId,
        templateId: t.id,
        currentHp: scaledHp,
        maxHp: scaledHp,
        position,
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

  broadcastPhase(sessionId, "combat_turn", previousPhase);
  // Position on the first living hero, auto-running any faster foes first.
  return resolveTurnsUntilHero(sessionId, null, 1, profile);
}

/** A hero attacks a chosen foe, then the initiative passes to the next hero. */
export async function attack(
  sessionId: string,
  attackerId: string,
  targetId: string,
): Promise<{ combat: CombatView; outcome: AttackOutcome }> {
  const state = await getCombatState(sessionId);
  if (!state || !state.active) throw new SessionError("No active combat", 409);
  if (state.activeActorId !== attackerId) {
    throw new SessionError("It is not that hero's turn", 409);
  }

  const roster = await loadRoster(sessionId);
  const attacker = roster.get(attackerId);
  if (!attacker || attacker.kind !== "character" || attacker.defeated) {
    throw new SessionError("Invalid attacker", 409);
  }
  const target = roster.get(targetId);
  if (!target || target.kind !== "creature" || target.defeated) {
    throw new SessionError("Invalid target", 409);
  }

  const profile = resolveRulesProfile(sessionId);
  const res = await performAttack(sessionId, attacker, target, profile);
  const outcome: AttackOutcome = {
    attackerName: attacker.name,
    targetName: target.name,
    hit: res.hit,
    critical: res.critical,
    damage: res.damageRolled,
    targetDefeated: res.targetDefeated,
  };

  const combat =
    livingCreatures(roster).length === 0
      ? await (async () => {
          const view = await endCombat(
            sessionId,
            formatOutcomeLine(profile.presentation, "victory"),
          );
          await awardVictoryXp(sessionId, roster);
          return view;
        })()
      : await resolveTurnsUntilHero(sessionId, attackerId, state.round, profile);
  return { combat, outcome };
}

/**
 * Move a token on the tactical grid. In combat this is the active actor's
 * repositioning; during exploration any hero can walk their own token. Either
 * way the destination must be reachable within the mover's movement budget
 * (terrain cost + other tokens block the path). Movement reveals fog around the
 * new tile (exploration) and does NOT end a combat turn.
 */
export async function moveToken(input: {
  sessionId: string;
  actorId: string;
  to: GridPosition;
}): Promise<CombatView | null> {
  const { sessionId, actorId, to } = input;
  const state = await getCombatState(sessionId);
  const inCombat = Boolean(state?.active);
  if (inCombat && state!.activeActorId !== actorId) {
    throw new SessionError("It is not that token's turn", 409);
  }
  const map = await getMapInstance(sessionId);
  if (!map) throw new SessionError("No tactical map for this scene", 409);

  const [creatures, charInstances, characters] = await Promise.all([
    listCreatureInstances(sessionId),
    listCharacterInstances(sessionId),
    listCharactersForSession(sessionId),
  ]);

  // Resolve the mover: creature or character, with its position + speed.
  let from: GridPosition | null = null;
  let budget = 0;
  let kind: "creature" | "character";
  const creature = creatures.find((c) => c.id === actorId);
  if (creature) {
    if (!inCombat) throw new SessionError("Foes only move in combat", 409);
    from = creature.position;
    budget = creature.movement;
    kind = "creature";
  } else {
    const inst = charInstances.find((i) => i.characterId === actorId);
    const sheet = characters.find((c) => c.id === actorId);
    if (!inst || !sheet) throw new SessionError("Unknown token", 409);
    from = inst.position;
    budget = sheet.movement;
    kind = "character";
  }
  if (!from) throw new SessionError("Token has no position yet", 409);

  // Everyone else (living) blocks the path and the destination tile.
  const blocked: GridPosition[] = [
    ...creatures
      .filter((c) => c.id !== actorId && !c.defeated && c.position)
      .map((c) => c.position!),
    ...charInstances
      .filter((i) => i.characterId !== actorId && !i.defeated && i.position)
      .map((i) => i.position!),
  ];

  const path = findPath(
    { terrain: map.terrain, gridW: map.gridW, gridH: map.gridH },
    from,
    to,
    budget,
    blocked,
  );
  if (!path.reachable) {
    throw new SessionError("That tile is out of reach.", 409);
  }

  // Reveal fog around the hero's new tile during exploration.
  const revealed =
    kind === "character"
      ? mergeReveal(map.revealed, { gridW: map.gridW, gridH: map.gridH }, [to])
      : map.revealed;

  await withTransaction(async (client) => {
    if (kind === "creature") {
      await updateCreaturePosition(client, actorId, to);
    } else {
      await updateCharacterInstancePosition(client, sessionId, actorId, to);
      if (revealed.length !== map.revealed.length) {
        await updateMapRevealed(client, sessionId, revealed);
      }
    }
    await appendEvent(client, sessionId, "token.moved", {
      actorId,
      from,
      to,
      cost: path.cost,
    });
  });

  if (inCombat) {
    const view = await buildCombatView(sessionId);
    if (view) broadcastCombat(sessionId, view);
    return view;
  }
  // Exploration: no combat view — push a fresh snapshot so surfaces update.
  await broadcastSnapshot(sessionId);
  return null;
}

/**
 * Use an action on your turn: a weapon (default or a specific wielded weapon),
 * or a granted ability/spell. Attacks target a foe and resolve like a normal
 * strike (with the action's damage + to-hit); heals restore the caster's HP.
 * One action ends the turn, just like a basic attack.
 */
export async function useAction(input: {
  sessionId: string;
  attackerId: string;
  kind: "weapon" | "ability";
  ref?: string;
  targetId?: string;
}): Promise<{ combat: CombatView; outcome: CombatActionOutcome }> {
  const { sessionId, attackerId } = input;
  const state = await getCombatState(sessionId);
  if (!state || !state.active) throw new SessionError("No active combat", 409);
  if (state.activeActorId !== attackerId) {
    throw new SessionError("It is not that hero's turn", 409);
  }

  const roster = await loadRoster(sessionId);
  const attacker = roster.get(attackerId);
  if (!attacker || attacker.kind !== "character" || attacker.defeated) {
    throw new SessionError("Invalid attacker", 409);
  }
  const character = await getCharacter(attackerId);
  if (!character) throw new SessionError("Character not found", 404);

  const profile = resolveRulesProfile(sessionId);

  // ---- Resolve which action this is (weapon / ability) into a common shape ----
  let label: string | undefined; // undefined = the plain default weapon
  let effectKind: "attack" | "heal" | "buff" = "attack";
  let attackBonus: StatValue = attacker.attackBonus;
  let damageExpr = attacker.damageExpr;
  let healExpr = "1d6";
  let healTargetMode: "ally" | "self" = "self";
  let buffCondition: ConditionName | undefined;
  let buffDuration: number | null = null;
  let buffTargetMode: "enemy" | "ally" | "self" = "self";
  let attackRider: { condition: ConditionName; durationRounds: number | null } | undefined;

  if (input.kind === "weapon") {
    if (input.ref) {
      const item = (character.inventory ?? []).find(
        (i) => i.id === input.ref && i.equipped,
      );
      if (!item) throw new SessionError("Weapon not available", 400);
      attackBonus = [
        ...heroAttackBonus(character.attributes),
        ...(item.attackModifiers ?? []),
      ];
      damageExpr = item.damage ?? heroDamageExpr(character.attributes);
      label = item.name;
    }
  } else {
    const ability = (character.abilities ?? []).find((a) => a.id === input.ref);
    if (!ability) throw new SessionError("Ability not found", 404);
    if (!ability.effect) {
      throw new SessionError(
        `${ability.name} can't be used as a combat action`,
        400,
      );
    }
    label = ability.name;
    effectKind = ability.effect.kind;
    if (effectKind === "attack") {
      const bonus = ability.effect.toHitBonus ?? 0;
      attackBonus =
        bonus !== 0
          ? [
              ...toModifiers(attacker.attackBonus),
              { source: ability.name, type: "circumstance", value: bonus },
            ]
          : attacker.attackBonus;
      damageExpr = ability.effect.amount ?? attacker.damageExpr;
      // An attack that also inflicts a status on hit (e.g. Shield Break → staggered).
      if (ability.effect.condition) {
        attackRider = {
          condition: ability.effect.condition,
          durationRounds: ability.effect.durationRounds ?? null,
        };
      }
    } else if (effectKind === "heal") {
      healExpr = ability.effect.amount ?? "1d6";
      healTargetMode = ability.effect.target === "ally" ? "ally" : "self";
    } else {
      // buff / debuff — a condition granted to the target
      buffCondition = ability.effect.condition;
      buffDuration = ability.effect.durationRounds ?? null;
      buffTargetMode =
        ability.effect.target === "enemy"
          ? "enemy"
          : ability.effect.target === "ally"
            ? "ally"
            : "self";
    }
  }

  // ---- Heal an ally (or self) ----
  if (effectKind === "heal") {
    const healTarget =
      healTargetMode === "ally" && input.targetId
        ? roster.get(input.targetId)
        : attacker;
    if (!healTarget || healTarget.kind !== "character") {
      throw new SessionError("Invalid heal target", 409);
    }
    const roll = rollDamage(rng, healExpr);
    const healed = Math.max(
      0,
      Math.min(healTarget.maxHp - healTarget.currentHp, roll.total),
    );
    const after = healTarget.currentHp + healed;
    const stillDefeated = after <= 0;
    await withTransaction(async (client) => {
      await updateCharacterInstanceHp(
        client,
        sessionId,
        healTarget.id,
        after,
        stillDefeated,
      );
      await appendEvent(client, sessionId, "action.resolved", {
        attackerId,
        targetId: healTarget.id,
        action: label,
        kind: "heal",
        healed,
      });
    });
    healTarget.currentHp = after;
    if (!stillDefeated) healTarget.defeated = false;
    broadcastLine(
      sessionId,
      formatHealLine(
        profile.presentation,
        attacker.name,
        label ?? "a spell",
        healed,
        healTarget.name,
      ),
    );
    const view = await buildCombatView(sessionId);
    if (view) broadcastCombat(sessionId, view);
    const outcome: CombatActionOutcome = {
      actorName: attacker.name,
      actionName: label ?? "Heal",
      kind: "heal",
      targetName: healTarget.name,
      healed,
    };
    const combat = await resolveTurnsUntilHero(
      sessionId,
      attackerId,
      state.round,
      profile,
    );
    return { combat, outcome };
  }

  // ---- Apply a buff (ally/self) or debuff (enemy) condition ----
  if (effectKind === "buff") {
    if (!buffCondition) {
      throw new SessionError(`${label ?? "That ability"} has no effect to apply`, 400);
    }
    const isDebuff = buffTargetMode === "enemy";
    const buffTarget = isDebuff
      ? input.targetId
        ? roster.get(input.targetId)
        : undefined
      : buffTargetMode === "ally" && input.targetId
        ? roster.get(input.targetId)
        : attacker;
    const wantKind = isDebuff ? "creature" : "character";
    if (!buffTarget || buffTarget.kind !== wantKind || buffTarget.defeated) {
      throw new SessionError(
        isDebuff ? "Invalid target" : "Invalid buff target",
        409,
      );
    }
    const nextConditions = applyCondition(
      buffTarget.conditions,
      buffCondition,
      buffDuration,
      attackerId,
    );
    await withTransaction(async (client) => {
      if (isDebuff) {
        await updateCreatureConditions(client, buffTarget.id, nextConditions);
      } else {
        await updateCharacterInstanceConditions(
          client,
          sessionId,
          buffTarget.id,
          nextConditions,
        );
      }
      await appendEvent(client, sessionId, "action.resolved", {
        attackerId,
        targetId: buffTarget.id,
        action: label,
        kind: isDebuff ? "debuff" : "buff",
        condition: buffCondition,
      });
    });
    buffTarget.conditions = nextConditions;
    broadcastLine(
      sessionId,
      isDebuff
        ? formatDebuffLine(
            profile.presentation,
            attacker.name,
            label ?? "a hex",
            buffCondition,
            buffTarget.name,
            false,
          )
        : formatBuffLine(
            profile.presentation,
            attacker.name,
            label ?? "a ward",
            buffCondition,
            buffTarget.name,
          ),
    );
    const view = await buildCombatView(sessionId);
    if (view) broadcastCombat(sessionId, view);
    const outcome: CombatActionOutcome = {
      actorName: attacker.name,
      actionName: label ?? (isDebuff ? "Hex" : "Ward"),
      kind: isDebuff ? "debuff" : "buff",
      targetName: buffTarget.name,
      condition: buffCondition,
    };
    const combat = await resolveTurnsUntilHero(
      sessionId,
      attackerId,
      state.round,
      profile,
    );
    return { combat, outcome };
  }

  // ---- Attack a foe ----
  const target = input.targetId ? roster.get(input.targetId) : undefined;
  if (!target || target.kind !== "creature" || target.defeated) {
    throw new SessionError("Invalid target", 409);
  }
  const res = await performAttack(sessionId, attacker, target, profile, {
    attackBonus,
    damageExpr,
    actionLabel: label,
    rider: attackRider,
  });
  const outcome: CombatActionOutcome = {
    actorName: attacker.name,
    actionName: label ?? "attack",
    kind: "attack",
    targetName: target.name,
    hit: res.hit,
    critical: res.critical,
    damage: res.damageRolled,
    targetDefeated: res.targetDefeated,
  };

  const combat =
    livingCreatures(roster).length === 0
      ? await (async () => {
          const view = await endCombat(
            sessionId,
            formatOutcomeLine(profile.presentation, "victory"),
          );
          await awardVictoryXp(sessionId, roster);
          return view;
        })()
      : await resolveTurnsUntilHero(sessionId, attackerId, state.round, profile);
  return { combat, outcome };
}

/** The result of interpreting a typed/spoken utterance as a combat action. */
export type CombatCommandResult =
  | { handled: false }
  | { handled: true; kind: "resolved"; outcome: CombatActionOutcome }
  | { handled: true; kind: "clarify"; message: string }
  | { handled: true; kind: "error"; message: string };

/**
 * Interpret a player utterance as a combat action on their turn (§8.5 slice 3).
 *
 * Returns `{ handled: false }` when combat isn't active, it isn't this player's
 * turn, or the text isn't a recognizable combat command — the caller then falls
 * back to the freeform narrative loop. When a command IS recognized it resolves
 * through `useAction` (which broadcasts the line + combat view like any action),
 * or reports a clarify/error message for the acting player.
 */
export async function resolveCombatCommand(
  sessionId: string,
  participantId: string,
  text: string,
): Promise<CombatCommandResult> {
  const state = await getCombatState(sessionId);
  if (!state || !state.active) return { handled: false };

  const [participants, characters] = await Promise.all([
    listParticipants(sessionId),
    listCharactersForSession(sessionId),
  ]);
  const participant = participants.find((p) => p.id === participantId);
  const hero =
    participant && characters.find((c) => c.playerId === participant.playerId);
  if (!hero) return { handled: false };
  // Only the active hero can act; off-turn utterances fall through to narrative.
  if (state.activeActorId !== hero.id) return { handled: false };

  const view = await buildCombatView(sessionId);
  if (!view) return { handled: false };

  const parsed = parseCombatCommand(
    text,
    { id: hero.id, inventory: hero.inventory, abilities: hero.abilities },
    view.order.map((o) => ({
      actorId: o.actorId,
      name: o.name,
      kind: o.kind,
      defeated: o.defeated,
    })),
  );

  if (parsed.type === "none") return { handled: false };
  if (parsed.type === "clarify") {
    return { handled: true, kind: "clarify", message: parsed.message };
  }

  try {
    const { outcome } = await useAction({
      sessionId,
      attackerId: hero.id,
      kind: parsed.kind,
      ref: parsed.ref,
      targetId: parsed.targetId,
    });
    return { handled: true, kind: "resolved", outcome };
  } catch (e) {
    return {
      handled: true,
      kind: "error",
      message: e instanceof Error ? e.message : "That action didn't work.",
    };
  }
}

/**
 * Pass the active hero's turn (auto-running foes) to the next living hero.
 */
export async function advanceCombatTurn(
  sessionId: string,
): Promise<CombatView> {
  const combat = await getCombatState(sessionId);
  if (!combat || !combat.active) {
    throw new SessionError("No active combat", 409);
  }
  return resolveTurnsUntilHero(
    sessionId,
    combat.activeActorId,
    combat.round,
    resolveRulesProfile(sessionId),
  );
}

/** End combat and return the session to exploration. */
export async function endCombat(
  sessionId: string,
  line?: string,
): Promise<CombatView> {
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

  if (line) broadcastLine(sessionId, line);
  const view = await buildCombatView(sessionId);
  if (!view) throw new SessionError("Failed to end combat", 500);
  broadcastPhase(sessionId, "exploration_turn", previousPhase);
  broadcastCombat(sessionId, view);
  return view;
}
