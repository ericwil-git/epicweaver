/**
 * Exploration support actions (§12.7 — buffs beyond the battle map).
 *
 * Outside of combat a hero can still use their support abilities: heal wounds
 * between fights, or lay a self/ally buff (a "scene" ward) before pressing on.
 * Attacks and enemy debuffs are combat-only and rejected here — there are no
 * foes to target during exploration.
 *
 * Buff conditions carry their authored round duration, so a ward raised just
 * before a fight begins is still active (and ticks down) when combat starts —
 * a reward for preparation. Heals restore the per-session character instance,
 * so the party can recover between encounters without waiting for a level-up.
 */

import type {
  ExplorationActionOutcome,
  ConditionName,
} from "@epicweaver/shared-types";
import { CryptoRng, applyCondition, rollDamage } from "@epicweaver/rules-engine";
import { getCharacter, getSession } from "../persistence/sessions.js";
import {
  ensureCharacterInstance,
  getCombatState,
  listCharacterInstances,
  updateCharacterInstanceConditions,
  updateCharacterInstanceHp,
} from "../persistence/combat.js";
import { appendEvent } from "../persistence/event-log.js";
import { withTransaction } from "../persistence/db.js";
import { getActiveHub } from "../realtime/active-hub.js";
import { makeEphemeralEvent } from "../realtime/envelope.js";
import { resolveRulesProfile } from "./rules-profile.js";
import { formatHealLine, formatBuffLine } from "./combat-format.js";
import { SessionError, buildSnapshot } from "./session-service.js";

const rng = new CryptoRng();

/** Push a fresh snapshot so every sheet reflects the new HP/conditions. */
async function broadcastState(sessionId: string): Promise<void> {
  const hub = getActiveHub();
  if (!hub) return;
  const snapshot = await buildSnapshot(sessionId);
  const stateEvent = {
    type: "session.state" as const,
    sessionId,
    seq: -1,
    ts: new Date().toISOString(),
    payload: { snapshot: snapshot as unknown as Record<string, unknown> },
  };
  hub.broadcastToSession(sessionId, stateEvent);
  hub.broadcastToCentral(sessionId, stateEvent);
}

/** Log a support line on every screen (and speak it at the table). */
function broadcastLine(sessionId: string, line: string): void {
  getActiveHub()?.broadcastToSession(
    sessionId,
    makeEphemeralEvent("notification", sessionId, { kind: "info", body: line }),
  );
}

/**
 * Use a support ability during exploration. `ref` is an ability id from the
 * actor's granted abilities; only heal / self / ally buff effects are allowed.
 */
export async function useExplorationAction(input: {
  sessionId: string;
  actorId: string;
  ref: string;
  targetId?: string;
}): Promise<{ outcome: ExplorationActionOutcome }> {
  const { sessionId, actorId } = input;

  const session = await getSession(sessionId);
  if (!session) throw new SessionError("Session not found", 404);

  // Support actions are the exploration counterpart to combat's Use menu.
  const state = await getCombatState(sessionId);
  if (state?.active) {
    throw new SessionError(
      "You're in a fight — use combat actions on your turn.",
      409,
    );
  }

  const actor = await getCharacter(actorId);
  if (!actor) throw new SessionError("Character not found", 404);

  const ability = (actor.abilities ?? []).find((a) => a.id === input.ref);
  if (!ability) throw new SessionError("Ability not found", 404);
  if (!ability.effect) {
    throw new SessionError(`${ability.name} has no effect to use`, 400);
  }
  const effect = ability.effect;
  if (effect.kind === "attack") {
    throw new SessionError(
      `${ability.name} can only be used in combat`,
      400,
    );
  }
  if (effect.kind === "buff" && effect.target === "enemy") {
    throw new SessionError(
      `${ability.name} needs a foe — save it for combat`,
      400,
    );
  }

  const profile = resolveRulesProfile(sessionId);

  // The effect targets the caster unless it is ally-scoped with a chosen ally.
  const wantsAlly =
    (effect.kind === "heal" && effect.target === "ally") ||
    (effect.kind === "buff" && effect.target === "ally");
  const targetId = wantsAlly && input.targetId ? input.targetId : actorId;

  const targetChar = targetId === actorId ? actor : await getCharacter(targetId);
  if (!targetChar) throw new SessionError("Target not found", 404);
  if (targetChar.campaignId !== actor.campaignId) {
    throw new SessionError("Invalid target", 409);
  }

  // Make sure both actor and target have a runtime instance to write to.
  const instances = await listCharacterInstances(sessionId);
  const instByChar = new Map(instances.map((i) => [i.characterId, i] as const));
  await withTransaction(async (client) => {
    for (const c of new Set([actorId, targetId])) {
      if (!instByChar.has(c)) {
        const ch = c === actorId ? actor : targetChar;
        await ensureCharacterInstance(client, {
          sessionId,
          characterId: c,
          currentHp: ch.currentHp,
          maxHp: ch.maxHp,
        });
      }
    }
  });
  const refreshed = instByChar.has(targetId)
    ? instances
    : await listCharacterInstances(sessionId);
  const targetInst = refreshed.find((i) => i.characterId === targetId);
  if (!targetInst) throw new SessionError("Target not ready", 409);

  // ---- Heal ----
  if (effect.kind === "heal") {
    const roll = rollDamage(rng, effect.amount ?? "1d6");
    const healed = Math.max(
      0,
      Math.min(targetInst.maxHp - targetInst.currentHp, roll.total),
    );
    const after = targetInst.currentHp + healed;
    await withTransaction(async (client) => {
      await updateCharacterInstanceHp(
        client,
        sessionId,
        targetId,
        after,
        after <= 0,
      );
      await appendEvent(client, sessionId, "exploration.action", {
        actorId,
        targetId,
        action: ability.name,
        kind: "heal",
        healed,
      });
    });
    broadcastLine(
      sessionId,
      formatHealLine(
        profile.presentation,
        actor.name,
        ability.name,
        healed,
        targetChar.name,
      ),
    );
    await broadcastState(sessionId);
    return {
      outcome: {
        actorName: actor.name,
        actionName: ability.name,
        kind: "heal",
        targetName: targetChar.name,
        healed,
      },
    };
  }

  // ---- Buff (self / ally scene ward) ----
  const condition = effect.condition;
  if (!condition) {
    throw new SessionError(`${ability.name} has no ward to grant`, 400);
  }
  const durationRounds = effect.durationRounds ?? null;
  const nextConditions = applyCondition(
    targetInst.conditions,
    condition,
    durationRounds,
    actorId,
  );
  await withTransaction(async (client) => {
    await updateCharacterInstanceConditions(
      client,
      sessionId,
      targetId,
      nextConditions,
    );
    await appendEvent(client, sessionId, "exploration.action", {
      actorId,
      targetId,
      action: ability.name,
      kind: "buff",
      condition,
    });
  });
  broadcastLine(
    sessionId,
    formatBuffLine(
      profile.presentation,
      actor.name,
      ability.name,
      condition,
      targetChar.name,
    ),
  );
  await broadcastState(sessionId);
  return {
    outcome: {
      actorName: actor.name,
      actionName: ability.name,
      kind: "buff",
      targetName: targetChar.name,
      condition: condition as ConditionName,
    },
  };
}
