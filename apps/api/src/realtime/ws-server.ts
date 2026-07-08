/**
 * Local WebSocket transport (Phase 3).
 *
 * Bridges raw WebSocket connections to the transport-agnostic RealtimeHub. In
 * production this is swapped for an Azure Web PubSub adapter; the hub and
 * dispatcher are identical either way.
 */

import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { RealtimeHub, type OutboundSender } from "./hub.js";
import { setActiveHub } from "./active-hub.js";
import {
  CommandError,
  dispatchCommand,
  parseCommand,
  toClientError,
} from "./dispatch.js";

export interface RealtimeServer {
  hub: RealtimeHub;
  close: () => Promise<void>;
}

/** Attach a WebSocket server at /realtime to an existing HTTP server. */
export function attachRealtime(httpServer: Server): RealtimeServer {
  const sockets = new Map<string, WebSocket>();

  const sender: OutboundSender = {
    send(connectionId, data) {
      const socket = sockets.get(connectionId);
      if (socket && socket.readyState === socket.OPEN) {
        socket.send(data);
      }
    },
    close(connectionId) {
      sockets.get(connectionId)?.close();
    },
  };

  const hub = new RealtimeHub(sender);
  setActiveHub(hub);
  const wss = new WebSocketServer({ server: httpServer, path: "/realtime" });

  wss.on("connection", (socket: WebSocket) => {
    const connectionId = randomUUID();
    sockets.set(connectionId, socket);
    hub.register(connectionId);

    socket.on("message", (raw: Buffer) => {
      void handleMessage(connectionId, raw.toString());
    });

    socket.on("close", () => {
      const identity = hub.getConnection(connectionId);
      if (identity?.sessionId && identity.participantId) {
        hub.broadcastToSession(identity.sessionId, {
          type: "presence",
          sessionId: identity.sessionId,
          seq: -1,
          ts: new Date().toISOString(),
          payload: { participantId: identity.participantId, status: "disconnected" },
        });
      }
      hub.unregister(connectionId);
      sockets.delete(connectionId);
    });
  });

  async function handleMessage(connectionId: string, text: string): Promise<void> {
    const socket = sockets.get(connectionId);
    try {
      const raw: unknown = JSON.parse(text);
      const command = parseCommand(raw);
      await dispatchCommand({ hub, connectionId }, command);
    } catch (err) {
      const payload = err instanceof CommandError ? toClientError(err) : toClientError(err);
      socket?.send(
        JSON.stringify({
          type: "error",
          seq: -1,
          ts: new Date().toISOString(),
          payload,
        }),
      );
    }
  }

  return {
    hub,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets.values()) socket.close();
        wss.close(() => resolve());
      }),
  };
}
