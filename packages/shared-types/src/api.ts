/**
 * HTTP API request/response types for the MVP surface (§19).
 */

import type {
  ActiveCondition,
  Adventure,
  Ancestry,
  Archetype,
  AttributeName,
  Campaign,
  Character,
  CharacterDraft,
  CharacterDraftStatus,
  ConditionName,
  GridPosition,
  LevelProgress,
  ParticipantSession,
  PresentationMode,
  ProgressionMode,
  RollMethod,
  SafetyProfile,
  Session,
  SessionSummary,
  TerrainCell,
  TokenKind,
  Uuid,
} from "./domain.js";
import type { CoverKind } from "./engine.js";

// ---- Campaigns ----

export interface CreateCampaignRequest {
  ownerUserId: Uuid;
  name: string;
}

export interface CreateCampaignResponse {
  campaign: Campaign;
}

// ---- Sessions ----

export interface CreateSessionRequest {
  adventureId: Uuid;
}

export interface CreateSessionResponse {
  session: Session;
}

export interface StartSessionResponse {
  session: Session;
  roomCode: string;
}

/** Compact session row for the admin session list. */
export interface SessionListItem {
  id: Uuid;
  roomCode: string;
  phase: string;
  status: string;
  adventureTitle: string;
  participantCount: number;
  createdAt: string;
}

export interface ListSessionsResponse {
  sessions: SessionListItem[];
}

export interface RecapResponse {
  summary: SessionSummary;
}

// ---- Join / player ----

export interface JoinRequest {
  roomCode: string;
  nickname: string;
  deviceType: "iphone" | "central" | "laptop";
  /** Stable per-device identity so reconnects reuse the same participant. */
  clientId?: string;
}

export interface JoinResponse {
  sessionId: Uuid;
  participant: ParticipantSession;
}

export interface SelectCharacterRequest {
  participantId: Uuid;
  archetypeKey: string;
  name: string;
}

export interface SelectCharacterResponse {
  character: Character;
}

/** Recruit an existing campaign character into this session (reuse a hero). */
export interface RecruitCharacterRequest {
  participantId: Uuid;
  characterId: Uuid;
}

/** The campaign's roster of existing characters a participant may recruit. */
export interface AvailableCharactersResponse {
  characters: Character[];
}

export interface UpdateCharacterNameRequest {
  name: string;
}

// ---- Character creation draft (guided/manual step-by-step build) ----

/** The catalogs a creation flow picks from. */
export interface CharacterOptionsResponse {
  archetypes: Archetype[];
  ancestries: Ancestry[];
  rollMethods: RollMethod[];
}

/** Start (or fetch) this participant's draft. */
export interface StartCharacterDraftRequest {
  participantId: Uuid;
}

/**
 * A partial update to a draft. Any subset of fields may be sent; the server
 * validates each against the catalogs and reports the next step.
 */
export interface UpdateCharacterDraftRequest {
  participantId: Uuid;
  archetypeKey?: string;
  rollMethodId?: string;
  /** Ask the server to (re)roll the attribute pool with the selected method. */
  roll?: boolean;
  /** Deterministic seed for the roll (tests/replay); omit for a fresh roll. */
  rollSeed?: number;
  /** Manual assignment: the attribute that receives pool[i]. */
  assignmentOrder?: AttributeName[];
  ancestryKey?: string;
  /** Ability-pick choices, keyed by choice-group id → chosen option ids. */
  abilitySelections?: Record<string, string[]>;
  name?: string;
}

export interface FinalizeCharacterDraftRequest {
  participantId: Uuid;
  name?: string;
}

export interface CharacterDraftResponse {
  draft: CharacterDraft;
  status: CharacterDraftStatus;
}

// ---- Progression (XP + leveling) ----

export interface AwardExperienceRequest {
  amount: number;
}

/** The outcome of granting XP or a milestone level to a character. */
export interface CharacterProgressionResponse {
  character: Character;
  fromLevel: number;
  toLevel: number;
  leveledUp: boolean;
  levelsGained: number;
  hpGain: number;
  progress: LevelProgress;
}

// ---- Combat (initiative & turn tracker) ----

/** One row in the turn-order rail, resolved for display (name + HP). */
export interface CombatActorView {
  actorId: Uuid;
  name: string;
  kind: TokenKind;
  initiative: number;
  currentHp: number;
  maxHp: number;
  defeated: boolean;
  /** Active status effects (buffs/debuffs) for badge display. */
  conditions: ActiveCondition[];
  /** Tactical-grid tile the token occupies, when a map is active. */
  position?: GridPosition;
  /** Max attack distance in tiles (melee reach or ranged weapon range). */
  reach?: number;
  /** Cover the token currently benefits from (from the tile it stands on). */
  cover?: CoverKind;
}

/** The tactical grid for the active scene (the token map). */
export interface CombatMapView {
  gridW: number;
  gridH: number;
  terrain: TerrainCell[];
  /** Revealed tile keys ("x,y") for fog-of-war. Empty/absent = no fog. */
  revealed?: string[];
}

/** Client-facing view of the active combat, rebuilt from combat_state. */
export interface CombatView {
  active: boolean;
  round: number;
  activeActorId: Uuid | null;
  order: CombatActorView[];
  /** The tactical map, when the scene has one instantiated. */
  map?: CombatMapView;
  /** Tiles the ACTIVE actor can currently move to (server-computed path budget). */
  reachable?: GridPosition[];
  /** Foe ids within the ACTIVE hero's attack reach (for target gating on phones). */
  targetableIds?: Uuid[];
}

/** Move a token to a tile on the tactical grid (validated against movement budget). */
export interface MoveTokenRequest {
  actorId: Uuid;
  to: GridPosition;
}

/** The immediate outcome of a single attack, returned to the attacker. */
export interface AttackOutcome {
  attackerName: string;
  targetName: string;
  hit: boolean;
  critical: boolean;
  damage: number;
  targetDefeated: boolean;
}

export interface CombatActionResponse {
  combat: CombatView;
  /** Present on attack: the resolved result for instant attacker feedback. */
  result?: AttackOutcome;
}

// ---- Generalized combat action (weapon / ability / spell) ----

export interface UseActionRequest {
  attackerId: Uuid;
  /** "weapon" = a wielded weapon; "ability" = a granted ability or spell. */
  kind: "weapon" | "ability";
  /** Weapon inventory-item id or ability id. Omit for the default weapon. */
  ref?: string;
  /** Required for enemy-targeted actions (attacks); omit for self actions. */
  targetId?: Uuid;
}

/** The immediate result of a used action, for instant attacker feedback. */
export interface CombatActionOutcome {
  actorName: string;
  actionName: string;
  kind: "attack" | "heal" | "buff" | "debuff";
  targetName: string;
  hit?: boolean;
  critical?: boolean;
  damage?: number;
  targetDefeated?: boolean;
  healed?: number;
  /** For buff actions: the condition granted (e.g. "guarded"). */
  condition?: ConditionName;
}

export interface UseActionResponse {
  combat: CombatView;
  outcome: CombatActionOutcome;
}

// ---- Exploration action (support abilities used outside combat) ----

/**
 * Use a support ability during exploration (no active combat) — a heal, or a
 * self/ally buff. Attacks and enemy debuffs are combat-only and rejected here.
 */
export interface ExplorationActionRequest {
  actorId: Uuid;
  /** Ability id from the actor's granted abilities. */
  ref: string;
  /** Ally target for ally-scoped effects; omit to target the caster. */
  targetId?: Uuid;
}

/** The immediate result of an exploration support action. */
export interface ExplorationActionOutcome {
  actorName: string;
  actionName: string;
  kind: "heal" | "buff";
  targetName: string;
  healed?: number;
  /** For buffs: the scene-duration condition granted (e.g. "guarded"). */
  condition?: ConditionName;
}

export interface ExplorationActionResponse {
  outcome: ExplorationActionOutcome;
}

// ---- World / scene graph (Tier-1 travel) ----

/** One node of the world graph, as shown to clients. */
export interface WorldLocationView {
  key: string;
  name: string;
  blurb: string;
  /** Keys of directly reachable locations. */
  connections: string[];
  /** Whether this is where the party currently stands. */
  current: boolean;
}

/** The party's world map: every location + which one they're in. */
export interface WorldView {
  currentKey: string;
  locations: WorldLocationView[];
}

/** Travel the party to a connected location. */
export interface TravelRequest {
  to: string;
}

export interface TravelResponse {
  world: WorldView;
}

// ---- Snapshot ----

export interface SessionSnapshot {
  session: Session;
  adventure: Pick<Adventure, "id" | "title" | "tone">;
  safety: SafetyProfile;
  participants: ParticipantSession[];
  characters: Character[];
  combat: CombatView | null;
  /** The scene's tactical grid (shown during exploration, with fog). */
  map?: CombatMapView;
  /** The party's world graph + current location (Tier-1 travel). */
  world?: WorldView;
  currentSceneId: Uuid | null;
  lastSeq: number;
  /** The active presentation/progression dials, so surfaces can honor them. */
  rules: { presentation: PresentationMode; progression: ProgressionMode };
}

// ---- Generic error ----

export interface ApiError {
  error: string;
  message: string;
  details?: Record<string, unknown>;
}
