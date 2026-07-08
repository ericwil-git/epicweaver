/**
 * Speech adapter (§18) — configurable STT/TTS seam.
 *
 * Azure AI Speech is used when SPEECH_KEY + SPEECH_REGION are configured;
 * otherwise a graceful no-op adapter is returned. When TTS is unavailable the
 * client falls back to the browser's built-in speech synthesis, so table audio
 * still works offline. The typed input path is always available regardless.
 */

export interface TranscriptionResult {
  text: string;
  confidence: number;
  available: boolean;
}

export interface SynthesisResult {
  audioBase64: string;
  contentType: string;
}

export interface SpeechAdapter {
  /** Whether real STT/TTS is configured. */
  readonly available: boolean;

  /** Transcribe audio bytes to text. Returns available:false when unconfigured. */
  transcribe(audio: Buffer, contentType: string): Promise<TranscriptionResult>;

  /** Synthesize narration to audio. Returns null when unconfigured (client TTS fallback). */
  synthesize(text: string): Promise<SynthesisResult | null>;
}
