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

export interface UpdateCharacterNameRequest {
  name: string;
}

// ---- Snapshot ----

export interface SessionSnapshot {
  session: Session;
  adventure: Pick<Adventure, "id" | "title" | "tone">;
  safety: SafetyProfile;
  participants: ParticipantSession[];
  characters: Character[];
  currentSceneId: Uuid | null;
  lastSeq: number;
}

// ---- Generic error ----

export interface ApiError {
  error: string;
  message: string;
  details?: Record<string, unknown>;
}
