/**
 * Speech adapter factory. Azure when configured, no-op otherwise.
 */

import { loadConfig } from "../config/index.js";
import type { SpeechAdapter } from "./adapter.js";
import { AzureSpeechAdapter } from "./azure-speech.js";
import { NoopSpeechAdapter } from "./noop-speech.js";

let cached: SpeechAdapter | undefined;

export function getSpeechAdapter(): SpeechAdapter {
  if (cached) return cached;
  const { speech } = loadConfig();
  cached = speech.key && speech.region
    ? new AzureSpeechAdapter({ key: speech.key, region: speech.region, voice: speech.voice })
    : new NoopSpeechAdapter();
  return cached;
}

export function setSpeechAdapter(adapter: SpeechAdapter): void {
  cached = adapter;
}
