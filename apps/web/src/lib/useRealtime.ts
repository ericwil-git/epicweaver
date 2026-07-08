/**
 * React hook that manages a RealtimeClient lifecycle for a surface and wires
 * incoming events + connection status into the store.
 */

import { useEffect, useRef } from "react";
import type { DeviceType, ServerEvent } from "@epicweaver/shared-types";
import { RealtimeClient } from "./realtime-client.js";
import { store } from "./state-store.js";
import { api } from "./api-client.js";
import { getClientId } from "./client-id.js";

export interface UseRealtimeOptions {
  roomCode: string;
  deviceType: DeviceType;
  nickname?: string;
  /** Auto-join on connect. */
  autoJoin?: boolean;
}

/** Event types that change roster/phase and warrant a snapshot refresh. */
const STRUCTURAL_EVENTS = new Set([
  "participant.joined",
  "character.selected",
  "participant.role",
  "session.phase",
  "presence",
]);

export function useRealtime(opts: UseRealtimeOptions | null) {
  const clientRef = useRef<RealtimeClient | null>(null);

  useEffect(() => {
    if (!opts) return;
    const client = new RealtimeClient();
    clientRef.current = client;

    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      const sessionId = store.getSnapshot().sessionId;
      if (!sessionId) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        void api.snapshot(sessionId).then((s) => store.applySnapshot(s)).catch(() => {});
      }, 120);
    };

    const offStatus = client.onStatus((s) => store.setConnection(s));
    const offEvent = client.onEvent((event: ServerEvent) => {
      if (event.type === "session.state") {
        const snap = event.payload.snapshot as unknown as { session?: { id?: string } };
        if (snap.session?.id) client.setSessionId(snap.session.id);
      }
      store.applyEvent(event);
      if (STRUCTURAL_EVENTS.has(event.type as string)) scheduleRefresh();
    });

    client.connect();
    if (opts.autoJoin !== false) {
      const clientId = getClientId(
        `${opts.roomCode}:${opts.deviceType}:${opts.nickname ?? ""}`,
      );
      // Small delay lets the socket reach OPEN before the first frame.
      const t = setTimeout(
        () => client.join(opts.roomCode, opts.deviceType, opts.nickname, clientId),
        150,
      );
      return () => {
        clearTimeout(t);
        if (refreshTimer) clearTimeout(refreshTimer);
        offStatus();
        offEvent();
        client.close();
      };
    }

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      offStatus();
      offEvent();
      client.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts?.roomCode, opts?.deviceType, opts?.nickname]);

  return clientRef;
}
