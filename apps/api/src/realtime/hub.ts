/**
 * Realtime hub core (§16).
 *
 * Transport-agnostic connection + group registry. The hub knows nothing about
 * WebSockets or Azure Web PubSub directly; a pluggable OutboundSender delivers
 * serialized frames. This keeps the hub unit-testable and lets us swap a local
 * WebSocket server for Azure Web PubSub in production.
 */

import type { ServerEvent, Uuid } from "@epicweaver/shared-types";

/** Delivers serialized frames to a connection. Implemented by the transport. */
export interface OutboundSender {
  send(connectionId: string, data: string): void;
  close(connectionId: string): void;
}

/** Group naming helpers (§16.1). */
export const groups = {
  session: (id: Uuid) => `session:${id}`,
  participant: (id: Uuid) => `participant:${id}`,
  central: (id: Uuid) => `central:${id}`,
  dm: (id: Uuid) => `dm:${id}`,
};

interface ConnectionState {
  connectionId: string;
  groups: Set<string>;
  participantId?: Uuid;
  sessionId?: Uuid;
}

export class RealtimeHub {
  private readonly connections = new Map<string, ConnectionState>();
  private readonly groupMembers = new Map<string, Set<string>>();

  constructor(private readonly sender: OutboundSender) {}

  register(connectionId: string): void {
    if (!this.connections.has(connectionId)) {
      this.connections.set(connectionId, { connectionId, groups: new Set() });
    }
  }

  unregister(connectionId: string): void {
    const conn = this.connections.get(connectionId);
    if (!conn) return;
    for (const g of conn.groups) {
      this.groupMembers.get(g)?.delete(connectionId);
    }
    this.connections.delete(connectionId);
  }

  joinGroup(connectionId: string, group: string): void {
    const conn = this.connections.get(connectionId);
    if (!conn) return;
    conn.groups.add(group);
    let members = this.groupMembers.get(group);
    if (!members) {
      members = new Set();
      this.groupMembers.set(group, members);
    }
    members.add(connectionId);
  }

  /** Bind identity so we can find a participant's connection for private routing. */
  bindIdentity(connectionId: string, sessionId: Uuid, participantId: Uuid): void {
    const conn = this.connections.get(connectionId);
    if (conn) {
      conn.sessionId = sessionId;
      conn.participantId = participantId;
    }
  }

  /** Broadcast an event to every connection in a group. */
  broadcast(group: string, event: ServerEvent): void {
    const members = this.groupMembers.get(group);
    if (!members || members.size === 0) return;
    const data = JSON.stringify(event);
    for (const connectionId of members) {
      this.sender.send(connectionId, data);
    }
  }

  broadcastToSession(sessionId: Uuid, event: ServerEvent): void {
    this.broadcast(groups.session(sessionId), event);
  }

  broadcastToCentral(sessionId: Uuid, event: ServerEvent): void {
    this.broadcast(groups.central(sessionId), event);
  }

  broadcastToDm(sessionId: Uuid, event: ServerEvent): void {
    this.broadcast(groups.dm(sessionId), event);
  }

  /** Route a private event to a single participant's device. */
  sendToParticipant(participantId: Uuid, event: ServerEvent): void {
    this.broadcast(groups.participant(participantId), event);
  }

  /** Send an event directly to one connection (e.g. snapshot on join). */
  sendToConnection(connectionId: string, event: ServerEvent): void {
    this.sender.send(connectionId, JSON.stringify(event));
  }

  groupSize(group: string): number {
    return this.groupMembers.get(group)?.size ?? 0;
  }

  connectionCount(): number {
    return this.connections.size;
  }

  getConnection(connectionId: string): { sessionId?: Uuid; participantId?: Uuid } | undefined {
    const conn = this.connections.get(connectionId);
    return conn ? { sessionId: conn.sessionId, participantId: conn.participantId } : undefined;
  }
}
