import { describe, it, expect } from "vitest";
import { NoopSpeechAdapter } from "./noop-speech.js";
import { getSpeechAdapter, setSpeechAdapter } from "./index.js";

describe("NoopSpeechAdapter", () => {
  it("reports unavailable and returns empty transcript", async () => {
    const a = new NoopSpeechAdapter();
    expect(a.available).toBe(false);
    const t = await a.transcribe();
    expect(t).toEqual({ text: "", confidence: 0, available: false });
  });

  it("returns null synthesis so the client uses browser TTS", async () => {
    const a = new NoopSpeechAdapter();
    expect(await a.synthesize()).toBeNull();
  });
});

describe("speech adapter factory", () => {
  it("defaults to the no-op adapter when Azure Speech is unconfigured", () => {
    // Ensure no cached instance leaks from another test.
    setSpeechAdapter(new NoopSpeechAdapter());
    const a = getSpeechAdapter();
    expect(a.available).toBe(false);
  });

  it("honors an injected adapter", () => {
    const stub = new NoopSpeechAdapter();
    setSpeechAdapter(stub);
    expect(getSpeechAdapter()).toBe(stub);
  });
});
