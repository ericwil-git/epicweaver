/**
 * Core domain types for EpicWeaver.
 *
 * These mirror the entities described in the MVP Implementation Plan (§12, §15, §17).
 * Authority legend:
 *  - Author:  pre-session authored definitions
 *  - Player:  player-owned persistent state
 *  - Engine:  deterministic runtime authority
 *  - LLM:     text only
 *  - System:  infrastructure / session plumbing
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export type Uuid = string;
export type IsoTimestamp = string;

export interface GridPosition {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// Attributes, skills, difficulty (§12.1–12.3)
// ---------------------------------------------------------------------------

export type AttributeName =
  | "might"
  | "agility"
  | "endurance"
  | "intellect"
  | "insight"
  | "presence";

export type AttributeBlock = Record<AttributeName, number>;

/**
 * A rolling method offered in character creation (data, not code). Lives here so
 * both the rules-engine and the persisted creation draft share one contract.
 */
export interface RollMethod {
  id: string;
  label: string;
  description: string;
  /** Dice rolled per attribute. */
  count: number;
  /** Faces per die. */
  faces: number;
  /** Drop this many of the lowest dice before summing (e.g. 1 → best 3 of 4). */
  dropLowest?: number;
  /** Reroll any die at or below this value before dropping (e.g. reroll 1s). */
  rerollAtOrBelow?: number;
  /** Flat bonus added to each attribute after summing (e.g. +6 for a heroic floor). */
  bonus?: number;
  /**
   * true → the player assigns rolled values to attributes; false → values are
   * taken straight down the line in canonical order (grim, old-school).
   */
  assignable: boolean;
}

/** One rolled attribute value, with every die preserved for the reveal. */
export interface AttributeRoll {
  /** Every die kept for the roll (after any rerolls), in roll order. */
  dice: number[];
  /** The dice kept after dropping the lowest, ascending. */
  kept: number[];
  /** The flat method bonus added. */
  bonus: number;
  /** The final ability score, clamped to 3–18. */
  total: number;
}

export type SkillTier = "untrained" | "trained" | "expert" | "master";

export const SKILL_TIER_BONUS: Record<SkillTier, number> = {
  untrained: 0,
  trained: 2,
  expert: 4,
  master: 6,
};

export type DifficultyLabel =
  | "easy"
  | "routine"
  | "tough"
  | "hard"
  | "heroic"
  | "legendary";

export const DIFFICULTY_TARGET: Record<DifficultyLabel, number> = {
  easy: 8,
  routine: 11,
  tough: 14,
  hard: 17,
  heroic: 20,
  legendary: 24,
};

/** Roll advantage model. Edge = keep higher of 2d20; Hindrance = keep lower. */
export type RollBias = "none" | "edge" | "hindrance";

// ---------------------------------------------------------------------------
// Conditions (§12.7)
// ---------------------------------------------------------------------------

export type ConditionName =
  | "staggered"
  | "slowed"
  | "weakened"
  | "bleeding"
  | "frightened"
  | "prone"
  | "hidden"
  | "guarded";

export interface ActiveCondition {
  condition: ConditionName;
  /** Remaining duration in rounds; null means "until cleared by a trigger". */
  remainingRounds: number | null;
  sourceId?: Uuid;
  /** Set damage per tick for effects like bleeding. */
  tickDamage?: number;
}

// ---------------------------------------------------------------------------
// Tone & safety (§9)
// ---------------------------------------------------------------------------

export type ToneMode =
  | "family_adventure"
  | "teen_fantasy"
  | "classic_heroic"
  | "dark_fantasy"
  | "macabre_adult";

export type IntensityLevel = "none" | "low" | "medium" | "high";
export type CharacterDeathRule =
  | "always_stabilize"
  | "unconscious_risk"
  | "permadeath";

export interface SafetyProfile {
  tone: ToneMode;
  gore: IntensityLevel;
  horror: IntensityLevel;
  profanity: IntensityLevel;
  romance: "disabled" | "enabled";
  pvp: "disabled" | "enabled";
  characterDeath: CharacterDeathRule;
  defeatedFoes?: string;
}

// ---------------------------------------------------------------------------
// Rules configuration — one deep engine, two presentation/automation dials
// ---------------------------------------------------------------------------
//
// Design principle: the engine ALWAYS computes full, granular math. Simplicity
// for family play is a *presentation + automation* layer on top, never a second
// rules set. "Build deep, reveal shallow."

/**
 * The origin category of a single numeric contribution. Typing bonuses lets the
 * UI show a full breakdown (expert) or a single total (family) from one source
 * of truth, and lets crunchy systems reason about stacking (e.g. same-type
 * bonuses may not stack) later without changing the data model.
 */
export type ModifierType =
  | "base" // intrinsic value / class baseline
  | "ability" // from an attribute, e.g. +2 Dexterity
  | "ancestry" // race / lineage, e.g. +1 Elf
  | "proficiency" // training / level
  | "item" // equipment, e.g. +3 magic dagger
  | "status" // temporary buff/debuff or condition
  | "circumstance" // situational, e.g. cover / flanking
  | "untyped"; // miscellaneous / unclassified

/** A single typed, sourced contribution to a numeric stat. */
export interface Modifier {
  /** Human-readable origin, e.g. "Dexterity", "Magic Dagger", "Frightened". */
  source: string;
  type: ModifierType;
  value: number;
}

/**
 * A stat that is deep under the hood but simple on the surface: either a plain
 * number (simple content) or an explicit list of typed modifiers (rich content).
 * A plain number is treated as a single `untyped` modifier, so all existing
 * numeric JSON (creatures.json, archetypes.json) keeps working unchanged.
 * Resolution (summing to a total, keeping the parts for display) lives in
 * @epicweaver/rules-engine `resolveStat`.
 */
export type StatValue = number | Modifier[];

/** Dial 1 — how much mechanical detail the UI reveals. Pure presentation, no rules impact. */
export type PresentationMode = "family" | "standard" | "expert";

/**
 * Dial 2a — how leveling is triggered. XP always accrues under the hood; this
 * only chooses whether you level at story beats (milestone) or at XP thresholds.
 */
export type ProgressionMode = "milestone" | "xp";

/** Dial 2b — how much character building the player does vs. the system. */
export type CharacterBuildMode = "guided" | "manual";

/** Per-adventure/session enemy tuning applied at spawn / attack resolution. */
export interface EnemyScaling {
  /** Multiplier on spawned creature HP. Default 1. */
  hpMultiplier: number;
  /** Multiplier on creature damage rolls. Default 1. */
  damageMultiplier: number;
  /** Flat modifier on creature attack rolls. Default 0. */
  toHitModifier: number;
  /**
   * Optional target threat tier. When a stat block omits explicit values, stats
   * may be derived from a tier table (buff/nerf a whole campaign by one number).
   */
  tier?: number;
}

/**
 * The single knob that tunes difficulty and complexity exposure without code
 * changes. Family mode = terse presentation + high automation + gentler enemies.
 * Grognard mode = full presentation + manual control. Same engine, same rolls.
 */
export interface RulesProfile {
  id: string;
  name: string;
  /** Dial 1 — how much you SEE. */
  presentation: PresentationMode;
  /** Dial 2a — how leveling triggers. */
  progression: ProgressionMode;
  /** Dial 2b — how much you DECIDE. */
  characterBuild: CharacterBuildMode;
  enemyScaling: EnemyScaling;
  /** Hard cap on simultaneous enemies (replaces the hardcoded MAX_ENEMIES = 3). */
  maxEnemies?: number;
}

export const FAMILY_RULES_PROFILE: RulesProfile = {
  id: "family_story",
  name: "Family Story",
  presentation: "family",
  progression: "milestone",
  characterBuild: "guided",
  enemyScaling: { hpMultiplier: 1, damageMultiplier: 0.75, toHitModifier: -1 },
  maxEnemies: 3,
};

export const STANDARD_RULES_PROFILE: RulesProfile = {
  id: "standard",
  name: "Standard",
  presentation: "standard",
  progression: "xp",
  characterBuild: "manual",
  enemyScaling: { hpMultiplier: 1, damageMultiplier: 1, toHitModifier: 0 },
  maxEnemies: 3,
};

// ---------------------------------------------------------------------------
// Authoring entities (§15.2)
// ---------------------------------------------------------------------------

export interface Campaign {
  id: Uuid;
  ownerUserId: Uuid;
  name: string;
  createdAt: IsoTimestamp;
}

export interface StoryBeat {
  id: string;
  title: string;
  description: string;
}

export interface Adventure {
  id: Uuid;
  campaignId: Uuid;
  title: string;
  tone: ToneMode;
  bible: AdventureBible;
  spine: StoryBeat[];
  safetyProfile: SafetyProfile;
  createdAt: IsoTimestamp;
}

export interface AdventureBible {
  title: string;
  tone: ToneMode;
  startingLocation: string;
  world: string;
  mainConflict: string;
  antagonist: string;
  improvisationBoundaries: string[];
  safetyNotes: string;
}

export type CreatureKind = "npc" | "enemy" | "boss";

export interface AttackDef {
  name: string;
  attackBonus: number;
  /** Damage dice expression, e.g. "1d8+4". */
  damage: string;
  /** Optional weapon range in tiles for ranged attacks. */
  range?: number;
  /** Optional reach in tiles for melee attacks (default 1). */
  reach?: number;
  damageType?: string;
}

export interface AbilityDef {
  id: string;
  name: string;
  slot: "primary" | "minor" | "reaction" | "movement";
  description: string;
  /** Uses per scene/fight; undefined means unlimited. */
  uses?: number;
  /**
   * Optional flavor/grouping tag. Casters surface "spell" picks; martials
   * surface "technique"/"talent". Purely for presentation — the engine treats
   * every pickable option the same way.
   */
  kind?: "spell" | "technique" | "talent";
  /**
   * Mechanical combat effect, present only when the ability can be *used* as a
   * combat action. Abilities without an effect are passive/flavor and never
   * appear in the combat "Use" menu. Deliberately small for now: a damaging
   * strike against a foe, or a self heal.
   */
  effect?: AbilityEffect;
}

/** The combat effect of a usable ability/spell (see {@link AbilityDef.effect}). */
export interface AbilityEffect {
  kind: "attack" | "heal" | "buff";
  /**
   * Who it targets: an enemy (attack), a friendly party member incl. self
   * ("ally"), or strictly the caster ("self", e.g. a self-only buff).
   */
  target: "enemy" | "ally" | "self";
  /** Damage or healing dice expression, e.g. "1d8+4" or "2d6+3". */
  amount?: string;
  /** Bonus to the attack roll for attack effects (e.g. Precision Strike +2). */
  toHitBonus?: number;
  /** For buff effects: the condition granted to the target (e.g. "guarded"). */
  condition?: ConditionName;
  /** For buff effects: how many rounds the condition lasts (null = until cleared). */
  durationRounds?: number;
}

/**
 * A "pick N from a list" choice offered during character creation (Step: spells /
 * ability picks). An archetype's fixed `abilities` are always granted; each
 * choice group lets the player (or the guided flow) select `pick` options from
 * `options`. Content, not code — author groups in seed content.
 */
export interface AbilityChoiceGroup {
  id: string;
  /** Player-facing group name, e.g. "Starting Spells" or "Combat Techniques". */
  label: string;
  /** How many options must be chosen from this group. */
  pick: number;
  /** The menu to choose from (each option is a full ability). */
  options: AbilityDef[];
}

export interface CreatureTemplate {
  id: Uuid;
  adventureId: Uuid;
  name: string;
  kind: CreatureKind;
  baseHp: number;
  defense: number;
  movement: number;
  attack: AttackDef;
  abilities: AbilityDef[];
  tactics?: string;
}

export type TerrainKind = "normal" | "difficult" | "impassable" | "cover_partial" | "cover_heavy";

export interface TerrainCell {
  x: number;
  y: number;
  kind: TerrainKind;
}

export interface MapTemplate {
  id: string;
  gridW: number;
  gridH: number;
  terrain: TerrainCell[];
  entryZone: GridPosition[];
}

export interface EncounterCreaturePlacement {
  templateId: string;
  position: GridPosition;
  /** Dormant creatures activate on a trigger rather than at combat start. */
  dormant?: boolean;
}

export interface EncounterTemplate {
  id: string;
  name: string;
  hook: string;
  mapTemplateId: string;
  placements: EncounterCreaturePlacement[];
  clue?: string;
  secret?: string;
  twist?: string;
  possibleEndings: string[];
}

// ---------------------------------------------------------------------------
// Player-owned entities (§15.2)
// ---------------------------------------------------------------------------

export interface Player {
  id: Uuid;
  campaignId: Uuid;
  displayName: string;
}

/**
 * Where an XP total sits on the leveling curve — everything an XP bar needs.
 * Computed by the rules-engine; shared so the API/UI can consume it.
 */
export interface LevelProgress {
  level: number;
  xp: number;
  atMax: boolean;
  xpForCurrentLevel: number;
  xpForNextLevel: number;
  xpIntoLevel: number;
  xpToNext: number;
  /** Fraction of the way to the next level, 0..1 (1 at max). */
  progress: number;
}

export interface Character {
  id: Uuid;
  playerId: Uuid;
  campaignId: Uuid;
  name: string;
  archetype: string;
  attributes: AttributeBlock;
  skills: Record<string, SkillTier>;
  maxHp: number;
  currentHp: number;
  defense: number;
  movement: number;
  abilities: AbilityDef[];
  inventory: InventoryItem[];
  level: number;
  /** Always-accruing experience. The RulesProfile decides how/whether it is surfaced. */
  experience?: number;
  /**
   * Live per-session status effects (buffs/debuffs), overlaid from the
   * character_instance so surfaces can show badges outside of combat too.
   */
  conditions?: ActiveCondition[];
  /** Live tile on the scene's tactical grid, overlaid from the instance. */
  position?: GridPosition;
}

export interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  description?: string;
  /** Whether the item's bonuses currently apply (armor worn / weapon wielded). */
  equipped?: boolean;
  /** Item modifiers added to the wielder's attack bonus while equipped (weapon). */
  attackModifiers?: Modifier[];
  /** Item modifiers added to the wielder's defense while equipped (armor/shield). */
  defenseModifiers?: Modifier[];
  /** Weapon damage expression override while equipped, e.g. "1d10+2". */
  damage?: string;
  /**
   * For weapons: whether this is the character's primary or secondary armament.
   * The basic (tap-to-attack) attack always uses the primary; the secondary is
   * an explicit "use" option. Non-weapons (armor) omit this.
   */
  weaponSlot?: "primary" | "secondary";
  /** For weapons: melee or ranged. Flavor + future range mechanics. */
  range?: "melee" | "ranged";
}

/** Starter archetype definition from seed content (§22.3). */
export interface Archetype {
  key: string;
  name: string;
  attributes: AttributeBlock;
  maxHp: number;
  defense: number;
  movement: number;
  abilities: AbilityDef[];
  /**
   * Optional "pick N from a list" groups resolved during creation (spells for
   * casters, techniques for martials). The final character's abilities are the
   * fixed `abilities` plus the chosen options.
   */
  abilityChoices?: AbilityChoiceGroup[];
  /** Starting equipment; equipped items apply their modifiers in combat. */
  inventory?: InventoryItem[];
}

/**
 * A lineage chosen during character creation. Ancestry adjusts the rolled
 * ability scores and grants flavor/mechanical traits (§22). Content, not code —
 * add or tune ancestries in seed content.
 */
export interface Ancestry {
  key: string;
  name: string;
  description: string;
  /** Ability score adjustments applied to the rolled 3–18 scores at creation. */
  attributeModifiers: Partial<Record<AttributeName, number>>;
  /** Base movement in tiles; overrides the archetype default when set. */
  movement?: number;
  /** Size category (affects reach/targeting rules later). */
  size?: "small" | "medium";
  /** Short flavor + mechanical traits granted by the lineage. */
  traits: string[];
}

// ---------------------------------------------------------------------------
// Character creation draft (§22 — guided/manual step-by-step build)
// ---------------------------------------------------------------------------

/** The ordered steps of character creation. "review" means ready to finalize. */
export type DraftStep =
  | "archetype"
  | "attributes"
  | "abilities"
  | "ancestry"
  | "name"
  | "review";

/**
 * The in-progress selections of a character-creation draft, persisted per
 * (session, participant) and finalized into a {@link Character}. Every field is
 * optional because the draft is filled step by step; the guided flow may
 * auto-resolve the fiddly ones (assignment, ability picks).
 */
export interface CharacterDraftData {
  archetypeKey?: string;
  rollMethodId?: string;
  /** The rolled attribute pool — the source for manual assignment. */
  pool?: AttributeRoll[];
  /** Assigned scores (pre-ancestry); ancestry adjustments apply at finalize. */
  attributes?: AttributeBlock;
  ancestryKey?: string;
  /** Ability-pick choices, keyed by choice-group id → chosen option ids. */
  abilitySelections?: Record<string, string[]>;
  name?: string;
}

/** A persisted character-creation draft. */
export interface CharacterDraft {
  id: Uuid;
  sessionId: Uuid;
  participantId: Uuid;
  /** guided (auto-resolve) or manual (player decides everything). */
  mode: CharacterBuildMode;
  data: CharacterDraftData;
}

/** Where a draft stands: the next step to complete and what remains. */
export interface CharacterDraftStatus {
  step: DraftStep;
  complete: boolean;
  remaining: DraftStep[];
}

// ---------------------------------------------------------------------------
// Runtime entities (§15.2)
// ---------------------------------------------------------------------------

export type SessionStatus = "active" | "paused" | "ended";

export type SessionPhase =
  | "created"
  | "lobby"
  | "character_select"
  | "scene_intro"
  | "exploration_turn"
  | "roll_pending"
  | "combat_start"
  | "combat_turn"
  | "human_dm_review"
  | "narration_streaming"
  | "recap"
  | "paused"
  | "ended";

export interface Session {
  id: Uuid;
  adventureId: Uuid;
  status: SessionStatus;
  phase: SessionPhase;
  roomCode: string;
  currentSceneId: Uuid | null;
  lastSeq: number;
  createdAt: IsoTimestamp;
}

export interface Scene {
  id: Uuid;
  sessionId: Uuid;
  title: string;
  description: string | null;
  mapInstanceId: Uuid | null;
  createdAt: IsoTimestamp;
}

export type ParticipantRole = "player" | "human_dm";
export type DeviceType = "iphone" | "central" | "laptop";

export interface ParticipantSession {
  id: Uuid;
  sessionId: Uuid;
  playerId: Uuid;
  role: ParticipantRole;
  deviceType: DeviceType;
  connectionId: string | null;
  joinedAt: IsoTimestamp;
}

export interface CreatureInstance {
  id: Uuid;
  sessionId: Uuid;
  templateId: Uuid;
  encounterId: Uuid | null;
  currentHp: number;
  conditions: ActiveCondition[];
  position: GridPosition | null;
  defeated: boolean;
}

export interface MapInstance {
  id: Uuid;
  sessionId: Uuid;
  gridW: number;
  gridH: number;
  terrain: TerrainCell[];
  revealed: string[];
}

export type TokenKind = "character" | "creature";

export interface Token {
  id: Uuid;
  mapInstanceId: Uuid;
  kind: TokenKind;
  refId: Uuid;
  position: GridPosition;
  version: number;
}

export interface TurnOrderEntry {
  actorId: Uuid;
  actorKind: TokenKind;
  initiative: number;
  agility: number;
}

export interface CombatState {
  id: Uuid;
  sessionId: Uuid;
  round: number;
  turnOrder: TurnOrderEntry[];
  activeActorId: Uuid | null;
  active: boolean;
}

/** Action-economy slots consumed on the active actor's turn (§12.5). */
export interface TurnState {
  activeActorId: Uuid;
  movementRemaining: number;
  primaryAvailable: boolean;
  minorAvailable: boolean;
  reactionAvailable: boolean;
}

export type DiceSource = "digital" | "physical";

export interface RollModifier {
  label: string;
  value: number;
}

export interface DiceRoll {
  id: Uuid;
  sessionId: Uuid;
  actorId: Uuid | null;
  source: DiceSource;
  faces: number;
  raw: number;
  modifiers: RollModifier[];
  total: number;
  outcome: string | null;
  createdAt: IsoTimestamp;
}

export type MessageVisibility = "public" | "private";
export type MessageAuthor = "ai" | "system" | "player";

export interface Message {
  id: Uuid;
  sessionId: Uuid;
  visibility: MessageVisibility;
  toParticipantId: Uuid | null;
  author: MessageAuthor;
  body: string;
  createdAt: IsoTimestamp;
}

export type PendingDecisionKind =
  | "dm_approval"
  | "roll"
  | "clarification"
  | "safety_review";

export type PendingDecisionStatus =
  | "pending"
  | "approved"
  | "overridden"
  | "vetoed"
  | "expired";

export interface PendingDecision {
  id: Uuid;
  sessionId: Uuid;
  kind: PendingDecisionKind;
  payload: Record<string, unknown>;
  status: PendingDecisionStatus;
  createdAt: IsoTimestamp;
  resolvedAt: IsoTimestamp | null;
}

export interface SessionSummary {
  id: Uuid;
  sessionId: Uuid;
  summary: string;
  nextHook: string | null;
  createdAt: IsoTimestamp;
}

export interface GameEvent<TPayload = Record<string, unknown>> {
  sessionId: Uuid;
  seq: number;
  type: string;
  payload: TPayload;
  createdAt: IsoTimestamp;
}
