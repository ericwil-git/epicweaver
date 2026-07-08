/**
 * Voice endpoints (§19.4).
 *
 * POST /speech/transcribe — audio bytes → transcript (STT).
 * POST /speech/tts        — { text } → base64 audio (TTS) or 204 when the client
 *                           should fall back to browser speech synthesis.
 */

import type { FastifyInstance } from "fastify";
import { getSpeechAdapter } from "../speech/index.js";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB safety cap for short PTT clips.

export async function speechRoutes(app: FastifyInstance): Promise<void> {
  // Accept arbitrary audio content types as a raw Buffer.
  app.addContentTypeParser(
    ["application/octet-stream", "audio/webm", "audio/ogg", "audio/wav", "audio/mpeg"],
    { parseAs: "buffer", bodyLimit: MAX_AUDIO_BYTES },
    (_req, body, done) => done(null, body),
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/sessions/:sessionId/speech/transcribe",
    async (req, reply) => {
      const speech = getSpeechAdapter();
      if (!speech.available) {
        return reply.send({ text: "", confidence: 0, available: false });
      }
      const audio = req.body as Buffer;
      if (!Buffer.isBuffer(audio) || audio.length === 0) {
        return reply.code(400).send({ error: "bad_request", message: "audio body required" });
      }
      const contentType = req.headers["content-type"] ?? "application/octet-stream";
      try {
        const result = await speech.transcribe(audio, contentType);
        return reply.send(result);
      } catch (err) {
        req.log.error(err);
        return reply.code(502).send({ error: "stt_error", message: "Transcription failed" });
      }
    },
  );

  app.post<{ Params: { sessionId: string }; Body: { text?: string } }>(
    "/api/sessions/:sessionId/speech/tts",
    async (req, reply) => {
      const text = req.body?.text;
      if (!text) {
        return reply.code(400).send({ error: "bad_request", message: "text required" });
      }
      const speech = getSpeechAdapter();
      if (!speech.available) {
        // Signal the client to use its own speech synthesis.
        return reply.code(204).send();
      }
      try {
        const result = await speech.synthesize(text);
        if (!result) return reply.code(204).send();
        return reply.send(result);
      } catch (err) {
        req.log.error(err);
        return reply.code(502).send({ error: "tts_error", message: "Synthesis failed" });
      }
    },
  );
}
