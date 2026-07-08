/**
 * Shared reference to the active realtime hub so HTTP routes (e.g. recap) can
 * broadcast to connected devices. Set once by the WebSocket transport at boot.
 */

import type { RealtimeHub } from "./hub.js";

let activeHub: RealtimeHub | null = null;

export function setActiveHub(hub: RealtimeHub): void {
  activeHub = hub;
}

export function getActiveHub(): RealtimeHub | null {
  return activeHub;
}
