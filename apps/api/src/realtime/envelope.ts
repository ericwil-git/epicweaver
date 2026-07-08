/**
 * Server event envelope builders (§16.2).
 */

import type { EventEnvelope, ServerEvent, Uuid } from "@epicweaver/shared-types";

let ephemeralSeq = -1;

/** Build a persisted event envelope with a known seq (from the event log). */
export function makeEvent<T extends ServerEvent["type"], P>(
  type: T,
  sessionId: Uuid,
  seq: number,
  payload: P,
  extra?: { actorId?: Uuid; idempotencyKey?: string },
): EventEnvelope<T, P> {
  return {
    type,
    sessionId,
    seq,
    ts: new Date().toISOString(),
    payload,
    ...(extra?.actorId ? { actorId: extra.actorId } : {}),
    ...(extra?.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
  };
}

/**
 * Build an ephemeral event (presence, snapshot) that is not part of the durable
 * event log. Uses a monotonically decreasing negative seq so clients never
 * mistake it for a durable event or advance their applied cursor past a gap.
 */
export function makeEphemeralEvent<T extends ServerEvent["type"], P>(
  type: T,
  sessionId: Uuid,
  payload: P,
): EventEnvelope<T, P> {
  return {
    type,
    sessionId,
    seq: ephemeralSeq--,
    ts: new Date().toISOString(),
    payload,
  };
}
