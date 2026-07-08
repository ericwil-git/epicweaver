/**
 * Azure AI Speech adapter (§10.1, §18). Uses the short-audio STT REST endpoint
 * and the TTS REST endpoint. Selected when SPEECH_KEY + SPEECH_REGION are set.
 *
 * Note: the STT short-audio REST endpoint expects WAV (PCM) or OGG/OPUS. The
 * client records audio/webm;codecs=opus by default; for best results configure
 * the client to record OGG/OPUS or transcode. The content-type is forwarded so
 * Azure can reject unsupported formats explicitly.
 */

import type {
  SpeechAdapter,
  SynthesisResult,
  TranscriptionResult,
} from "./adapter.js";

export interface AzureSpeechConfig {
  key: string;
  region: string;
  voice: string;
}

export class AzureSpeechAdapter implements SpeechAdapter {
  readonly available = true;

  constructor(private readonly config: AzureSpeechConfig) {}

  async transcribe(audio: Buffer, contentType: string): Promise<TranscriptionResult> {
    const url = `https://${this.config.region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=simple`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": this.config.key,
        "Content-Type": contentType,
        Accept: "application/json",
      },
      body: audio,
    });
    if (!res.ok) {
      throw new Error(`Azure STT error ${res.status}: ${await res.text()}`);
    }
    const body = (await res.json()) as {
      RecognitionStatus?: string;
      DisplayText?: string;
      Confidence?: number;
    };
    return {
      text: body.DisplayText ?? "",
      confidence: body.Confidence ?? (body.DisplayText ? 0.9 : 0),
      available: true,
    };
  }

  async synthesize(text: string): Promise<SynthesisResult | null> {
    const url = `https://${this.config.region}.tts.speech.microsoft.com/cognitiveservices/v1`;
    const ssml = `<speak version='1.0' xml:lang='en-US'><voice xml:lang='en-US' name='${this.config.voice}'>${escapeXml(text)}</voice></speak>`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": this.config.key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "epicweaver",
      },
      body: ssml,
    });
    if (!res.ok) {
      throw new Error(`Azure TTS error ${res.status}: ${await res.text()}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { audioBase64: buf.toString("base64"), contentType: "audio/mpeg" };
  }
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
