/**
 * Fastify server entry point (Phase 0 skeleton).
 *
 * Phase 2 will register session/campaign routes and the event-log store;
 * Phase 3 wires the realtime hub. For now it exposes a health check so the
 * container has a working liveness endpoint.
 */

import Fastify from "fastify";
import cors from "@fastify/cors";
import { loadConfig } from "./config/index.js";
import { campaignRoutes } from "./routes/campaigns.js";
import { sessionRoutes } from "./routes/sessions.js";
import { joinRoutes } from "./routes/join.js";
import { speechRoutes } from "./routes/speech.js";
import { combatRoutes } from "./routes/combat.js";
import { explorationRoutes } from "./routes/exploration.js";
import { attachRealtime } from "./realtime/ws-server.js";

const config = loadConfig();

const app = Fastify({
  logger: {
    level: config.nodeEnv === "development" ? "info" : "warn",
  },
});

await app.register(cors, { origin: true });

app.get("/health", async () => ({
  status: "ok",
  service: "epicweaver-api",
  env: config.nodeEnv,
  time: new Date().toISOString(),
}));

app.get("/api/version", async () => ({ version: "0.1.0" }));

await app.register(campaignRoutes);
await app.register(sessionRoutes);
await app.register(joinRoutes);
await app.register(speechRoutes);
await app.register(combatRoutes);
await app.register(explorationRoutes);

// Register the cleanup hook before the instance is finalized, then attach the
// realtime WebSocket hub to Fastify's underlying HTTP server once it's ready.
let realtime: ReturnType<typeof attachRealtime> | null = null;
app.addHook("onClose", async () => {
  await realtime?.close();
});

await app.ready();
realtime = attachRealtime(app.server);

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  app.log.info(`EpicWeaver API listening on :${config.port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
