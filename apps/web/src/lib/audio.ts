/**
 * Audio I/O for the voice loop (§18).
 *
 * - Push-to-talk capture via MediaRecorder (player phone).
 * - Transcription upload to the API (Azure STT when configured).
 * - Table narration playback: server MP3 when available, else the browser's own
 *   speech synthesis so table audio works offline (central device only).
 * - A short WebAudio cue for private-message notifications.
 */

export interface PttRecorder {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

/** Pick a recording MIME type Azure STT can accept, preferring OGG/OPUS. */
function pickMimeType(): string {
  const candidates = [
    "audio/ogg;codecs=opus",
    "audio/webm;codecs=opus",
    "audio/webm",
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) {
      return c;
    }
  }
  return "";
}

/** Begin push-to-talk recording; resolve the blob when stop() is called. */
export async function startPtt(): Promise<PttRecorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = pickMimeType();
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.start();

  const cleanup = () => stream.getTracks().forEach((t) => t.stop());

  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          cleanup();
          resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
        };
        recorder.stop();
      }),
    cancel: () => {
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
      cleanup();
    },
  };
}

export interface TranscriptResponse {
  text: string;
  confidence: number;
  available: boolean;
}

/** Upload recorded audio for transcription (Azure STT when configured). */
export async function transcribe(
  sessionId: string,
  audio: Blob,
): Promise<TranscriptResponse> {
  const res = await fetch(`/api/sessions/${sessionId}/speech/transcribe`, {
    method: "POST",
    headers: { "content-type": audio.type || "application/octet-stream" },
    body: audio,
  });
  if (!res.ok) {
    return { text: "", confidence: 0, available: false };
  }
  return (await res.json()) as TranscriptResponse;
}

// --- On-device speech recognition (Web Speech API) -------------------------
// Works on localhost/https in Chrome & Safari with no cloud dependency, so
// voice input functions during local play even without Azure Speech.

interface MinimalSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}

function getSpeechRecognitionCtor(): (new () => MinimalSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => MinimalSpeechRecognition;
    webkitSpeechRecognition?: new () => MinimalSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** True when on-device speech recognition is available in this browser. */
export function browserSttAvailable(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

/**
 * The Web Speech recognition API exists in some embedded browsers (e.g. VS
 * Code's Simple Browser / Electron) but has no working recognition backend, so
 * it starts and returns nothing. Detect those so we can guide the user to a
 * real Chrome/Edge/Safari window.
 */
export function sttBackendLikelyUnavailable(): boolean {
  if (typeof navigator === "undefined") return true;
  const ua = navigator.userAgent;
  return /Electron|VSCode|\bCode\//.test(ua);
}

export interface BrowserSttSession {
  /** Stop listening and resolve with the recognized transcript. */
  stop: () => Promise<string>;
  cancel: () => void;
  /** Reason the last recognition produced no text, if any (e.g. "no-speech"). */
  lastError: () => string | null;
}

/** Begin on-device recognition; null if unsupported. */
export function startBrowserStt(): BrowserSttSession | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = "";
  let interimText = "";
  let ended = false;
  let lastError: string | null = null;
  let resolveEnd: ((t: string) => void) | null = null;
  const best = () => (finalText || interimText).trim();
  const finish = () => {
    ended = true;
    if (resolveEnd) {
      resolveEnd(best());
      resolveEnd = null;
    }
  };
  rec.onresult = (e) => {
    interimText = "";
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      const result = e.results[i];
      if (!result || !result[0]) continue;
      if (result.isFinal) finalText += result[0].transcript;
      else interimText += result[0].transcript;
    }
  };
  // Recognition can end on its own (silence / no backend); capture that so
  // stop() never hangs waiting for an onend that already fired.
  rec.onend = () => finish();
  rec.onerror = (e) => {
    lastError = e?.error ?? "unknown";
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    stop: () =>
      new Promise<string>((resolve) => {
        if (ended) {
          resolve(best());
          return;
        }
        resolveEnd = resolve;
        try {
          rec.stop();
        } catch {
          finish();
        }
        // Safety net: never hang if onend doesn't fire.
        setTimeout(() => {
          if (!ended) resolve(best());
        }, 1500);
      }),
    cancel: () => {
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
    },
    lastError: () => lastError,
  };
}

/**
 * Speak narration on the central (table) device. Requests server TTS; if the
 * server returns 204 (unconfigured), falls back to browser speech synthesis.
 */
export async function speakNarration(sessionId: string, text: string): Promise<void> {
  try {
    const res = await fetch(`/api/sessions/${sessionId}/speech/tts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (res.status === 200) {
      const { audioBase64, contentType } = (await res.json()) as {
        audioBase64: string;
        contentType: string;
      };
      await playBase64Audio(audioBase64, contentType);
      return;
    }
  } catch {
    /* fall through to browser TTS */
  }
  await speakWithBrowser(text);
}

function playBase64Audio(base64: string, contentType: string): Promise<void> {
  return new Promise((resolve) => {
    const audio = new Audio(`data:${contentType};base64,${base64}`);
    audio.onended = () => resolve();
    audio.onerror = () => resolve();
    void audio.play().catch(() => resolve());
  });
}

/**
 * Speak a line via the browser's speech engine, resolving when it finishes.
 * Awaiting this is what lets a queue speak lines strictly in order — Safari in
 * particular drops rapid-fire utterances, so we never enqueue the next line
 * until the current one ends (and never call cancel(), which would kill it).
 */
function speakWithBrowser(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.98;
    utter.pitch = 1;
    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
    // Safety net: some engines never fire onend; resolve after an estimate so
    // the queue can't stall forever.
    setTimeout(finish, Math.min(15000, 1600 + text.length * 90));
  });
}

/**
 * Browsers block speech synthesis and audio playback until the page has had a
 * user gesture. Call this from a click/tap handler to "unlock" audio so later
 * narration (which arrives without a gesture) can play. Idempotent.
 */
let audioUnlocked = false;
export function unlockAudio(): void {
  if (audioUnlocked || typeof window === "undefined") return;
  audioUnlocked = true;
  try {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.resume();
      // A silent utterance primes the engine on a genuine gesture.
      const primer = new SpeechSynthesisUtterance("");
      primer.volume = 0;
      window.speechSynthesis.speak(primer);
    }
  } catch {
    /* ignore */
  }
}

/** Short rising cue for a private whisper (WebAudio, no asset needed). */
export function playWhisperCue(): void {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    osc.onended = () => ctx.close();
  } catch {
    /* ignore */
  }
}
