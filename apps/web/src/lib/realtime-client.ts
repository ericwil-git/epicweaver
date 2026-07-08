/**
 * Realtime WebSocket client (§16).
 *
 * Connects to /realtime, sends commands, and emits typed server events. Handles
 * reconnect with resync from the last applied durable seq.
 */

import type {
  Command,
  DeviceType,
  ServerEvent,
} from "@epicweaver/shared-types";

type EventHandler = (event: ServerEvent) => void;
type StatusHandler = (status: ConnectionStatus) => void;

export type ConnectionStatus = "connecting" | "open" | "closed" | "reconnecting";

function wsUrl(): string {
  const env = (import.meta.env.VITE_WS_URL as string | undefined) ?? "";
  if (env) return env;
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  // Dev: Vite serves on 5173, API/WS on 8080.
  const host = window.location.hostname;
  const port = import.meta.env.DEV ? "8080" : window.location.port;
  return `${proto}//${host}${port ? `:${port}` : ""}/realtime`;
}

let idCounter = 0;
function nextId(): string {
  idCounter += 1;
  return `cmd_${Date.now()}_${idCounter}`;
}

export class RealtimeClient {
  private socket: WebSocket | null = null;
  private readonly eventHandlers = new Set<EventHandler>();
  private readonly statusHandlers = new Set<StatusHandler>();
  private lastAppliedSeq = 0;
  private closedByUser = false;
  private reconnectDelay = 500;
  /** Pending join details, replayed automatically on reconnect. */
  private joinIntent:
    | { roomCode: string; deviceType: DeviceType; nickname?: string; clientId?: string }
    | null = null;

  connect(): void {
    this.closedByUser = false;
    this.open();
  }

  private open(): void {
    this.emitStatus(this.socket ? "reconnecting" : "connecting");
    const socket = new WebSocket(wsUrl());
    this.socket = socket;

    socket.onopen = () => {
      this.reconnectDelay = 500;
      this.emitStatus("open");
      // Re-join and resync after a reconnect.
      if (this.joinIntent) {
        this.sendRaw({
          type: "session.join",
          sessionId: "",
          idempotencyKey: nextId(),
          payload: this.joinIntent,
        } as Command);
      }
    };

    socket.onmessage = (ev: MessageEvent<string>) => {
      let parsed: ServerEvent | { type: "error"; payload: unknown };
      try {
        parsed = JSON.parse(ev.data) as ServerEvent;
      } catch {
        return;
      }
      if ("seq" in parsed && typeof parsed.seq === "number" && parsed.seq > 0) {
        this.lastAppliedSeq = Math.max(this.lastAppliedSeq, parsed.seq);
      }
      for (const h of this.eventHandlers) h(parsed as ServerEvent);
    };

    socket.onclose = () => {
      this.emitStatus("closed");
      if (!this.closedByUser) this.scheduleReconnect();
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  private scheduleReconnect(): void {
    setTimeout(() => {
      if (this.closedByUser) return;
      this.open();
      // After the socket opens and rejoins, request a resync of missed events.
      const resend = () => {
        if (this.socket?.readyState === WebSocket.OPEN && this.joinSessionId) {
          this.resync(this.joinSessionId);
        }
      };
      setTimeout(resend, 300);
    }, this.reconnectDelay);
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 8000);
  }

  private joinSessionId: string | null = null;

  join(
    roomCode: string,
    deviceType: DeviceType,
    nickname?: string,
    clientId?: string,
  ): void {
    this.joinIntent = { roomCode, deviceType, nickname, clientId };
    this.sendRaw({
      type: "session.join",
      sessionId: "",
      idempotencyKey: nextId(),
      payload: { roomCode, deviceType, nickname, clientId },
    } as Command);
  }

  /** Record the session id once known (from the snapshot) for resync. */
  setSessionId(sessionId: string): void {
    this.joinSessionId = sessionId;
  }

  resync(sessionId: string): void {
    this.sendRaw({
      type: "session.resync",
      sessionId,
      idempotencyKey: nextId(),
      payload: { lastSeq: this.lastAppliedSeq },
    } as Command);
  }

  send(command: Omit<Command, "idempotencyKey">): void {
    this.sendRaw({ ...command, idempotencyKey: nextId() } as Command);
  }

  private sendRaw(command: Command): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(command));
    }
  }

  onEvent(handler: EventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  private emitStatus(status: ConnectionStatus): void {
    for (const h of this.statusHandlers) h(status);
  }

  close(): void {
    this.closedByUser = true;
    this.socket?.close();
    this.socket = null;
  }
}
