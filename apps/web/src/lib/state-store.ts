/**
 * Client session state store (§20).
 *
 * A tiny external store consumed via useSyncExternalStore. Applies the initial
 * snapshot (session.state) and subsequent server events to keep every surface
 * in sync with authoritative server state.
 */

import { useSyncExternalStore } from "react";
import type {
  Character,
  CombatMapView,
  CombatView,
  ParticipantSession,
  PresentationMode,
  ProgressionMode,
  ServerEvent,
  SessionPhase,
  SessionSnapshot,
  WorldView,
} from "@epicweaver/shared-types";

export interface PendingDecision {
  decisionId: string;
  narration: string;
  check: { outcome: string; total: number } | null;
}

/** A transient level-up celebration for one character. */
export interface LevelUpReveal {
  characterId: string;
  toLevel: number;
  levelsGained: number;
  hpGain: number;
}

export interface ClientState {
  connection: "connecting" | "open" | "closed" | "reconnecting";
  sessionId: string | null;
  phase: SessionPhase | null;
  roomCode: string | null;
  adventureTitle: string | null;
  participants: ParticipantSession[];
  characters: Character[];
  combat: CombatView | null;
  /** The scene's tactical grid (exploration; combat carries its own in `combat`). */
  map: CombatMapView | null;
  /** The party's world graph + current location (Tier-1 travel). */
  world: WorldView | null;
  combatLog: string[];
  presence: Record<string, "connected" | "disconnected">;
  narration: string;
  notifications: string[];
  privateMessages: string[];
  pendingDecisions: PendingDecision[];
  safetyAlerts: string[];
  recap: { summary: string; nextHook: string | null } | null;
  rules: { presentation: PresentationMode; progression: ProgressionMode } | null;
  levelUp: LevelUpReveal | null;
}

const initial: ClientState = {
  connection: "closed",
  sessionId: null,
  phase: null,
  roomCode: null,
  adventureTitle: null,
  participants: [],
  characters: [],
  combat: null,
  map: null,
  world: null,
  combatLog: [],
  presence: {},
  narration: "",
  notifications: [],
  privateMessages: [],
  pendingDecisions: [],
  safetyAlerts: [],
  recap: null,
  rules: null,
  levelUp: null,
};

class Store {
  private state: ClientState = initial;
  private readonly listeners = new Set<() => void>();
  // Accumulates the in-progress narration beat while it streams; cleared when
  // the beat completes (done=true) so the next beat replaces it rather than
  // appending to an ever-growing log.
  private narrationBuffer = "";

  getSnapshot = (): ClientState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<ClientState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  setConnection(connection: ClientState["connection"]): void {
    this.set({ connection });
  }

  reset(): void {
    this.state = initial;
    this.narrationBuffer = "";
    for (const l of this.listeners) l();
  }

  applySnapshot(snap: SessionSnapshot): void {
    this.set({
      sessionId: snap.session.id,
      phase: snap.session.phase,
      roomCode: snap.session.roomCode,
      adventureTitle: snap.adventure.title,
      participants: snap.participants,
      characters: snap.characters,
      combat: snap.combat ?? null,
      map: snap.map ?? null,
      world: snap.world ?? null,
      rules: snap.rules ?? null,
    });
  }

  /**
   * Overlay live combat HP onto the persistent character list so the player's
   * sheet and the party roster decrement as damage lands (combat.order carries
   * each hero's current HP).
   */
  private syncCharacters(combat: CombatView | null): Character[] {
    if (!combat) return this.state.characters;
    const hp = new Map(
      combat.order
        .filter((o) => o.kind === "character")
        .map((o) => [o.actorId, o.currentHp] as const),
    );
    return this.state.characters.map((c) =>
      hp.has(c.id) ? { ...c, currentHp: hp.get(c.id)! } : c,
    );
  }

  applyEvent(event: ServerEvent): void {
    switch (event.type) {
      case "session.state":
        this.applySnapshot(
          event.payload.snapshot as unknown as SessionSnapshot,
        );
        break;
      case "session.phase":
        this.set({ phase: event.payload.phase });
        break;
      case "state.diff": {
        for (const change of event.payload.changes) {
          if (change.entity === "combat") {
            const combat = change.fields as unknown as CombatView;
            this.set({ combat, characters: this.syncCharacters(combat) });
          }
        }
        break;
      }
      case "turn.change": {
        if (this.state.combat) {
          this.set({
            combat: {
              ...this.state.combat,
              activeActorId: event.payload.activeActorId,
              round: event.payload.round,
            },
          });
        }
        break;
      }
      case "presence":
        this.set({
          presence: {
            ...this.state.presence,
            [event.payload.participantId]: event.payload.status,
          },
        });
        break;
      case "narration.chunk": {
        // Stream the current beat into a buffer; when it completes, show the
        // finished beat and reset so the next beat replaces it.
        this.narrationBuffer += event.payload.delta;
        if (event.payload.done) {
          this.set({ narration: this.narrationBuffer.trim() });
          this.narrationBuffer = "";
        } else {
          this.set({ narration: this.narrationBuffer });
        }
        break;
      }
      case "notification":
        if (event.payload.kind === "combat") {
          this.set({
            combatLog: [
              ...this.state.combatLog.slice(-19),
              event.payload.body,
            ],
          });
        } else {
          this.set({
            notifications: [
              ...this.state.notifications.slice(-19),
              event.payload.body,
            ],
          });
        }
        break;
      case "private.message":
        this.set({
          privateMessages: [
            ...this.state.privateMessages.slice(-19),
            event.payload.body,
          ],
        });
        break;
      case "dm.approvalRequested": {
        const p = event.payload.proposedOutcome as {
          narration?: string;
          check?: { outcome: string; total: number } | null;
        };
        this.set({
          pendingDecisions: [
            ...this.state.pendingDecisions,
            {
              decisionId: event.payload.decisionId,
              narration: p.narration ?? "",
              check: p.check ?? null,
            },
          ],
        });
        break;
      }
      case "safety.intervention":
        this.set({
          safetyAlerts: [
            ...this.state.safetyAlerts.slice(-9),
            `${event.payload.action}: ${event.payload.reason}`,
          ],
        });
        break;
      case "session.summary":
        this.set({
          recap: { summary: event.payload.summary, nextHook: event.payload.nextHook },
        });
        break;
      case "character.leveled":
        this.set({
          levelUp: {
            characterId: event.payload.characterId,
            toLevel: event.payload.toLevel,
            levelsGained: event.payload.levelsGained,
            hpGain: event.payload.hpGain,
          },
        });
        break;
      default:
        break;
    }
  }

  /** Remove a pending decision once the DM has ruled on it. */
  clearDecision(decisionId: string): void {
    this.set({
      pendingDecisions: this.state.pendingDecisions.filter(
        (d) => d.decisionId !== decisionId,
      ),
    });
  }

  /** Dismiss the level-up celebration once it has been shown. */
  clearLevelUp(): void {
    this.set({ levelUp: null });
  }
}

export const store = new Store();

export function useClientState<T>(selector: (s: ClientState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getSnapshot()),
    () => selector(initial),
  );
}
