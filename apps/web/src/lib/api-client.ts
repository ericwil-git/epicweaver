/**
 * Thin REST client for the EpicWeaver API (§19).
 * Vite proxies /api to the backend in dev; same-origin in production.
 */

import type {
  AttackOutcome,
  Campaign,
  Character,
  CharacterDraftResponse,
  CharacterOptionsResponse,
  CharacterProgressionResponse,
  CombatActionOutcome,
  CombatActionResponse,
  CombatView,
  CreateCampaignResponse,
  CreateSessionResponse,
  GridPosition,
  JoinResponse,
  ListSessionsResponse,
  MoveTokenRequest,
  SelectCharacterResponse,  Session,
  SessionListItem,
  SessionSnapshot,
  StartSessionResponse,
  UpdateCharacterDraftRequest,
  UseActionRequest,
  UseActionResponse,
  ExplorationActionRequest,
  ExplorationActionOutcome,
  ExplorationActionResponse,
  WorldView,
  TravelResponse,
} from "@epicweaver/shared-types";

async function request<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  // Only send a JSON content-type when there is actually a body, otherwise
  // Fastify rejects the empty body ("Body cannot be empty…").
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string> ?? {}) };
  if (init?.body != null) headers["content-type"] = "application/json";

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // ignore parse errors
    }
    throw new ApiClientError(message, res.status);
  }
  // No-content responses (e.g. 204 from DELETE) have no JSON body.
  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export const api = {
  async createCampaign(ownerUserId: string, name: string): Promise<Campaign> {
    const r = await request<CreateCampaignResponse>("/api/campaigns", {
      method: "POST",
      body: JSON.stringify({ ownerUserId, name }),
    });
    return r.campaign;
  },

  async listSessions(): Promise<SessionListItem[]> {
    const r = await request<ListSessionsResponse>("/api/sessions");
    return r.sessions;
  },

  async deleteSession(sessionId: string): Promise<void> {
    await request<void>(`/api/sessions/${sessionId}`, { method: "DELETE" });
  },

  async seedAshes(campaignId: string): Promise<string> {
    const r = await request<{ adventureId: string }>(
      "/api/adventures/seed/ashes-of-old-watch",
      { method: "POST", body: JSON.stringify({ campaignId }) },
    );
    return r.adventureId;
  },

  async createSession(adventureId: string): Promise<Session> {
    const r = await request<CreateSessionResponse>("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ adventureId }),
    });
    return r.session;
  },

  async startSession(sessionId: string): Promise<StartSessionResponse> {
    return request<StartSessionResponse>(`/api/sessions/${sessionId}/start`, {
      method: "POST",
    });
  },

  async pauseSession(sessionId: string): Promise<Session> {
    const r = await request<{ session: Session }>(
      `/api/sessions/${sessionId}/pause`,
      { method: "POST" },
    );
    return r.session;
  },

  async endSession(sessionId: string): Promise<Session> {
    const r = await request<{ session: Session }>(
      `/api/sessions/${sessionId}/end`,
      { method: "POST" },
    );
    return r.session;
  },

  async snapshot(sessionId: string): Promise<SessionSnapshot> {
    return request<SessionSnapshot>(`/api/sessions/${sessionId}/snapshot`);
  },

  async recap(sessionId: string): Promise<{ summary: string; nextHook: string | null }> {
    const r = await request<{ summary: { summary: string; nextHook: string | null } }>(
      `/api/sessions/${sessionId}/recap`,
      { method: "POST" },
    );
    return r.summary;
  },

  async join(
    roomCode: string,
    nickname: string,
    deviceType: "iphone" | "central" | "laptop",
    clientId?: string,
  ): Promise<JoinResponse> {
    return request<JoinResponse>("/api/join", {
      method: "POST",
      body: JSON.stringify({ roomCode, nickname, deviceType, clientId }),
    });
  },

  async advancePhase(
    sessionId: string,
    toPhase: string,
  ): Promise<void> {
    await request(`/api/sessions/${sessionId}/phase`, {
      method: "POST",
      body: JSON.stringify({ toPhase }),
    });
  },

  async startCombat(sessionId: string): Promise<CombatView> {
    const r = await request<CombatActionResponse>(
      `/api/sessions/${sessionId}/combat/start`,
      { method: "POST" },
    );
    return r.combat;
  },

  async advanceTurn(sessionId: string): Promise<CombatView> {
    const r = await request<CombatActionResponse>(
      `/api/sessions/${sessionId}/combat/next`,
      { method: "POST" },
    );
    return r.combat;
  },

  async attack(
    sessionId: string,
    attackerId: string,
    targetId: string,
  ): Promise<AttackOutcome | null> {
    const r = await request<CombatActionResponse>(
      `/api/sessions/${sessionId}/combat/attack`,
      { method: "POST", body: JSON.stringify({ attackerId, targetId }) },
    );
    return r.result ?? null;
  },

  async useAction(
    sessionId: string,
    req: UseActionRequest,
  ): Promise<CombatActionOutcome> {
    const r = await request<UseActionResponse>(
      `/api/sessions/${sessionId}/combat/action`,
      { method: "POST", body: JSON.stringify(req) },
    );
    return r.outcome;
  },

  async useExplorationAction(
    sessionId: string,
    req: ExplorationActionRequest,
  ): Promise<ExplorationActionOutcome> {
    const r = await request<ExplorationActionResponse>(
      `/api/sessions/${sessionId}/exploration/action`,
      { method: "POST", body: JSON.stringify(req) },
    );
    return r.outcome;
  },

  async endCombat(sessionId: string): Promise<CombatView> {
    const r = await request<CombatActionResponse>(
      `/api/sessions/${sessionId}/combat/end`,
      { method: "POST" },
    );
    return r.combat;
  },

  async moveToken(
    sessionId: string,
    actorId: string,
    to: GridPosition,
  ): Promise<CombatView | null> {
    const body: MoveTokenRequest = { actorId, to };
    const r = await request<{ combat: CombatView | null }>(
      `/api/sessions/${sessionId}/combat/move`,
      { method: "POST", body: JSON.stringify(body) },
    );
    return r.combat;
  },

  async travel(sessionId: string, to: string): Promise<WorldView> {
    const r = await request<TravelResponse>(
      `/api/sessions/${sessionId}/travel`,
      { method: "POST", body: JSON.stringify({ to }) },
    );
    return r.world;
  },

  async selectCharacter(
    sessionId: string,
    participantId: string,
    archetypeKey: string,
    name: string,
  ): Promise<Character> {
    const r = await request<SelectCharacterResponse>(
      `/api/sessions/${sessionId}/characters/select`,
      {
        method: "POST",
        body: JSON.stringify({ participantId, archetypeKey, name }),
      },
    );
    return r.character;
  },

  // ---- Character creation draft (guided/manual step-by-step build) ----

  /** The catalogs the creation flow browses (archetypes, ancestries, methods). */
  async characterOptions(sessionId: string): Promise<CharacterOptionsResponse> {
    return request<CharacterOptionsResponse>(
      `/api/sessions/${sessionId}/character-options`,
    );
  },

  /** Start (or fetch) this participant's draft; mode comes from the RulesProfile. */
  async startDraft(
    sessionId: string,
    participantId: string,
  ): Promise<CharacterDraftResponse> {
    return request<CharacterDraftResponse>(
      `/api/sessions/${sessionId}/characters/draft`,
      { method: "POST", body: JSON.stringify({ participantId }) },
    );
  },

  /** Apply a partial update (archetype, roll/assign, abilities, ancestry, name). */
  async updateDraft(
    sessionId: string,
    participantId: string,
    patch: Omit<UpdateCharacterDraftRequest, "participantId">,
  ): Promise<CharacterDraftResponse> {
    return request<CharacterDraftResponse>(
      `/api/sessions/${sessionId}/characters/draft`,
      { method: "PATCH", body: JSON.stringify({ participantId, ...patch }) },
    );
  },

  /** Finalize the draft into a persisted character. */
  async finalizeDraft(
    sessionId: string,
    participantId: string,
    name?: string,
  ): Promise<Character> {
    const r = await request<SelectCharacterResponse>(
      `/api/sessions/${sessionId}/characters/draft/finalize`,
      { method: "POST", body: JSON.stringify({ participantId, name }) },
    );
    return r.character;
  },

  // ---- Progression (XP + leveling) ----

  /** Grant XP; may level the hero up depending on the session's progression dial. */
  async awardXp(
    sessionId: string,
    characterId: string,
    amount: number,
  ): Promise<CharacterProgressionResponse> {
    return request<CharacterProgressionResponse>(
      `/api/sessions/${sessionId}/characters/${characterId}/xp`,
      { method: "POST", body: JSON.stringify({ amount }) },
    );
  },

  /** Explicitly bump a hero up one level (a narrative milestone). */
  async levelUp(
    sessionId: string,
    characterId: string,
  ): Promise<CharacterProgressionResponse> {
    return request<CharacterProgressionResponse>(
      `/api/sessions/${sessionId}/characters/${characterId}/level-up`,
      { method: "POST" },
    );
  },

  /** One-shot bootstrap for the Admin studio: campaign → adventure → session. */
  async bootstrapSession(): Promise<{ session: Session; roomCode: string }> {
    const campaign = await api.createCampaign(
      "00000000-0000-0000-0000-000000000001",
      "Family Campaign",
    );
    const adventureId = await api.seedAshes(campaign.id);
    const session = await api.createSession(adventureId);
    const started = await api.startSession(session.id);
    return { session: started.session, roomCode: started.roomCode };
  },
};
