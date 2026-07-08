import { describe, it, expect } from "vitest";
import type { ProposedToolCall, RuntimeDMPacket, Session } from "@epicweaver/shared-types";
import { validateToolCalls } from "./tool-validator.js";

const session: Session = {
  id: "sess_1",
  adventureId: "adv_1",
  status: "active",
  phase: "exploration_turn",
  roomCode: "ABC123",
  currentSceneId: null,
  lastSeq: 3,
  createdAt: new Date().toISOString(),
};

const packet = {
  playerCharacters: [
    { id: "char_thorn", name: "Thorn" },
  ],
} as unknown as RuntimeDMPacket;

describe("validateToolCalls (§17.3)", () => {
  it("accepts a well-formed requestCheck for a known actor", () => {
    const proposals: ProposedToolCall[] = [
      { tool: "requestCheck", args: { actorId: "char_thorn", attribute: "insight", difficulty: "tough" } },
    ];
    const r = validateToolCalls(session, packet, proposals);
    expect(r.ok).toBe(true);
    expect(r.accepted).toHaveLength(1);
  });

  it("rejects an unknown actor", () => {
    const proposals: ProposedToolCall[] = [
      { tool: "requestCheck", args: { actorId: "ghost", attribute: "insight", difficulty: "tough" } },
    ];
    const r = validateToolCalls(session, packet, proposals);
    expect(r.ok).toBe(false);
    expect(r.rejected[0]!.reason).toBe("Unknown actor");
  });

  it("rejects an invalid attribute or difficulty", () => {
    const r1 = validateToolCalls(session, packet, [
      { tool: "requestCheck", args: { actorId: "char_thorn", attribute: "luck", difficulty: "tough" } } as unknown as ProposedToolCall,
    ]);
    expect(r1.ok).toBe(false);
    const r2 = validateToolCalls(session, packet, [
      { tool: "requestCheck", args: { actorId: "char_thorn", attribute: "insight", difficulty: "impossible" } } as unknown as ProposedToolCall,
    ]);
    expect(r2.ok).toBe(false);
  });

  it("rejects utterances in a phase that disallows them", () => {
    const combatStart = { ...session, phase: "combat_start" as const };
    const r = validateToolCalls(combatStart, packet, [
      { tool: "requestCheck", args: { actorId: "char_thorn", attribute: "insight", difficulty: "tough" } },
    ]);
    expect(r.ok).toBe(false);
  });

  it("does not execute non-check tools in the exploration loop", () => {
    const r = validateToolCalls(session, packet, [
      { tool: "resolveAttack", args: { attackerId: "char_thorn", targetId: "x", weaponOrAbilityId: "blade" } },
    ]);
    expect(r.accepted).toHaveLength(0);
    expect(r.rejected[0]!.reason).toContain("not executable");
  });
});
