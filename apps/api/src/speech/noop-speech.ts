/**
 * No-op speech adapter used when Azure Speech is not configured.
 * STT reports unavailable (client keeps the typed transcript box); TTS returns
 * null so the central device speaks narration via the browser's own synthesis.
 */

import type {
  SpeechAdapter,
  SynthesisResult,
  TranscriptionResult,
} from "./adapter.js";

export class NoopSpeechAdapter implements SpeechAdapter {
  readonly available = false;

  async transcribe(): Promise<TranscriptionResult> {
    return { text: "", confidence: 0, available: false };
  }

  async synthesize(): Promise<SynthesisResult | null> {
    return null;
  }
}
