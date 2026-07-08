/**
 * Initiative, turn order, and action economy (§12.4, §12.5).
 */

import type {
  TokenKind,
  TurnOrderEntry,
  TurnState,
  Uuid,
} from "@epicweaver/shared-types";
import { rollD20 } from "./dice.js";
import type { Rng } from "./rng.js";

export interface InitiativeActor {
  actorId: Uuid;
  actorKind: TokenKind;
  agility: number;
}

/**
 * Roll initiative for all actors: d20 + Agility. Order high to low. Ties break
 * by (1) higher Agility, (2) players before enemies, (3) stable actor ID order
 * (§12.4).
 */
export function rollInitiative(
  rng: Rng,
  actors: InitiativeActor[],
): TurnOrderEntry[] {
  const entries: TurnOrderEntry[] = actors.map((a) => ({
    actorId: a.actorId,
    actorKind: a.actorKind,
    initiative: rollD20(rng, "none").kept + a.agility,
    agility: a.agility,
  }));

  entries.sort((a, b) => {
    if (b.initiative !== a.initiative) return b.initiative - a.initiative;
    if (b.agility !== a.agility) return b.agility - a.agility;
    const aPlayer = a.actorKind === "character" ? 0 : 1;
    const bPlayer = b.actorKind === "character" ? 0 : 1;
    if (aPlayer !== bPlayer) return aPlayer - bPlayer;
    return a.actorId < b.actorId ? -1 : a.actorId > b.actorId ? 1 : 0;
  });

  return entries;
}

/** Create a fresh turn state for an actor at the start of their turn (§12.5). */
export function freshTurnState(
  actorId: Uuid,
  movementAllowance: number,
): TurnState {
  return {
    activeActorId: actorId,
    movementRemaining: movementAllowance,
    primaryAvailable: true,
    minorAvailable: true,
    reactionAvailable: true,
  };
}

export interface AdvanceResult {
  activeActorId: Uuid;
  round: number;
  wrapped: boolean;
}

/**
 * Advance to the next actor in the turn order, incrementing the round when the
 * order wraps around (§12.4).
 */
export function advanceTurn(
  turnOrder: TurnOrderEntry[],
  currentActorId: Uuid | null,
  round: number,
): AdvanceResult {
  if (turnOrder.length === 0) {
    throw new Error("advanceTurn: empty turn order");
  }
  if (currentActorId === null) {
    return { activeActorId: turnOrder[0]!.actorId, round, wrapped: false };
  }
  const idx = turnOrder.findIndex((e) => e.actorId === currentActorId);
  if (idx === -1) {
    return { activeActorId: turnOrder[0]!.actorId, round, wrapped: false };
  }
  const nextIdx = (idx + 1) % turnOrder.length;
  const wrapped = nextIdx === 0;
  return {
    activeActorId: turnOrder[nextIdx]!.actorId,
    round: wrapped ? round + 1 : round,
    wrapped,
  };
}

// ---------------------------------------------------------------------------
// Action-economy validation (§12.5)
// ---------------------------------------------------------------------------

export function canSpendMovement(state: TurnState, cost: number): boolean {
  return cost <= state.movementRemaining;
}

export function spendMovement(state: TurnState, cost: number): TurnState {
  if (!canSpendMovement(state, cost)) {
    throw new Error(
      `spendMovement: cost ${cost} exceeds remaining ${state.movementRemaining}`,
    );
  }
  return { ...state, movementRemaining: state.movementRemaining - cost };
}

export function spendPrimary(state: TurnState): TurnState {
  if (!state.primaryAvailable) {
    throw new Error("spendPrimary: no primary action available");
  }
  return { ...state, primaryAvailable: false };
}

export function spendMinor(state: TurnState): TurnState {
  if (!state.minorAvailable) {
    throw new Error("spendMinor: no minor action available");
  }
  return { ...state, minorAvailable: false };
}

export function spendReaction(state: TurnState): TurnState {
  if (!state.reactionAvailable) {
    throw new Error("spendReaction: no reaction available");
  }
  return { ...state, reactionAvailable: false };
}
