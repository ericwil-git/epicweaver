/**
 * HTTP API request/response types for the MVP surface (§19).
 */

import type {
  Adventure,
  Campaign,
  Character,
  ParticipantSession,
  SafetyProfile,
  Session,
  SessionSummary,
  TokenKind,
  Uuid,
} from "./domain.js";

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
}

/** Client-facing view of the active combat, rebuilt from combat_state. */
export interface CombatView {
  active: boolean;
  round: number;
  activeActorId: Uuid | null;
  order: CombatActorView[];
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

// ---- Snapshot ----

export interface SessionSnapshot {
  session: Session;
  adventure: Pick<Adventure, "id" | "title" | "tone">;
  safety: SafetyProfile;
  participants: ParticipantSession[];
  characters: Character[];
  combat: CombatView | null;
  currentSceneId: Uuid | null;
  lastSeq: number;
}

// ---- Generic error ----

export interface ApiError {
  error: string;
  message: string;
  details?: Record<string, unknown>;
}
