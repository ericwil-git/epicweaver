/**
 * Deterministic rules-engine contract types (§12.10, §17.2, §17.3).
 *
 * The LLM proposes tool calls; the orchestrator validates them; the engine
 * executes deterministically. These types describe the tool surface and the
 * confirmed results the engine returns.
 */

import type {
  AttributeName,
  DifficultyLabel,
  GridPosition,
  ConditionName,
  Uuid,
  RollBias,
  DiceSource,
  RollModifier,
} from "./domain.js";

// ---------------------------------------------------------------------------
// Engine tool surface (§12.10)
// ---------------------------------------------------------------------------

export type EngineToolName =
  | "requestCheck"
  | "resolveAttack"
  | "applyCondition"
  | "moveToken"
  | "advanceTurn"
  | "spawnCreature"
  | "updateFact"
  | "startCombat"
  | "endCombat"
  | "createWhisper";

export interface RequestCheckArgs {
  actorId: Uuid;
  attribute: AttributeName;
  skill?: string;
  difficulty: DifficultyLabel;
  visibility?: "public" | "private";
}

export interface ResolveAttackArgs {
  attackerId: Uuid;
  targetId: Uuid;
  weaponOrAbilityId: string;
  from?: GridPosition;
}

export interface ApplyConditionArgs {
  targetId: Uuid;
  condition: ConditionName;
  duration: number | null;
  sourceId?: Uuid;
}

export interface MoveTokenArgs {
  tokenId: Uuid;
  to: GridPosition;
}

export type AdvanceTurnArgs = Record<string, never>;

export interface SpawnCreatureArgs {
  templateId: string;
  position: GridPosition;
}

export interface UpdateFactArgs {
  key: string;
  value: string;
  visibility: "known" | "hidden";
}

export interface StartCombatArgs {
  encounterTemplateId: string;
}

export interface EndCombatArgs {
  reason: string;
}

export interface CreateWhisperArgs {
  toParticipantId: Uuid;
  body: string;
}

export interface ToolArgsMap {
  requestCheck: RequestCheckArgs;
  resolveAttack: ResolveAttackArgs;
  applyCondition: ApplyConditionArgs;
  moveToken: MoveTokenArgs;
  advanceTurn: AdvanceTurnArgs;
  spawnCreature: SpawnCreatureArgs;
  updateFact: UpdateFactArgs;
  startCombat: StartCombatArgs;
  endCombat: EndCombatArgs;
  createWhisper: CreateWhisperArgs;
}

/** A tool call proposed by the LLM intent parser (§17.2). */
export interface ProposedToolCall<T extends EngineToolName = EngineToolName> {
  tool: T;
  args: ToolArgsMap[T];
}

// ---------------------------------------------------------------------------
// Deterministic roll & check results (§12.3, §12.6)
// ---------------------------------------------------------------------------

export interface D20RollResult {
  bias: RollBias;
  /** Both raw d20 faces rolled (one entry when bias is "none"). */
  rawFaces: number[];
  /** The face kept after applying edge/hindrance. */
  kept: number;
  critical: "success" | "failure" | null;
}

export type CheckOutcome =
  | "critical_success"
  | "success"
  | "failure"
  | "critical_failure";

export interface CheckResult {
  actorId: Uuid;
  attribute: AttributeName;
  skill: string | null;
  difficultyTarget: number;
  roll: D20RollResult;
  attributeBonus: number;
  skillBonus: number;
  total: number;
  outcome: CheckOutcome;
}

export type CoverKind = "none" | "partial" | "heavy";

export interface AttackResult {
  attackerId: Uuid;
  targetId: Uuid;
  attackRoll: D20RollResult;
  attackTotal: number;
  targetDefense: number;
  cover: CoverKind;
  hit: boolean;
  critical: boolean;
  damageRolled: number;
  targetHpBefore: number;
  targetHpAfter: number;
  targetDefeated: boolean;
}

export interface InitiativeResult {
  order: Array<{
    actorId: Uuid;
    initiative: number;
    roll: D20RollResult;
    agilityBonus: number;
  }>;
}

// ---------------------------------------------------------------------------
// Legal actions surfaced to the client on a turn (§16.4 turn.change)
// ---------------------------------------------------------------------------

export type LegalActionType =
  | "move"
  | "attack"
  | "ability"
  | "minor"
  | "reaction"
  | "end_turn";

export interface LegalAction {
  type: LegalActionType;
  label: string;
  abilityId?: string;
  targetIds?: Uuid[];
  /** For move actions: reachable tiles within movement budget. */
  reachableTiles?: GridPosition[];
}

// ---------------------------------------------------------------------------
// Dice-roll validation input (physical rolls entered by players, §12.9)
// ---------------------------------------------------------------------------

export interface RollSubmission {
  faces: number;
  source: DiceSource;
  /** Required when source is "physical"; ignored for digital (server rolls). */
  value?: number;
  modifiers: RollModifier[];
}
