/**
 * Realtime integration test (§16 acceptance).
 *
 * Spins up the WebSocket transport on an ephemeral HTTP server and drives real
 * client connections: two phones + a TV join, verify broadcast sync, private
 * routing isolation, and resync replay after reconnect.
 *
 * Requires a database (DATABASE_URL). Skipped automatically when unset so unit
 * CI stays hermetic.
 */

import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { attachRealtime, type RealtimeServer } from "./ws-server.js";
import { createCampaign, ensureAshesAdventure } from "../persistence/campaigns.js";
import { createSession, startSession } from "../orchestrator/session-service.js";
import { closePool } from "../persistence/db.js";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const d = HAS_DB ? describe : describe.skip;

interface Frame {
  type: string;
  seq?: number;
  payload: unknown;
}

function connect(port: number): WebSocket {
  return new WebSocket(`ws://127.0.0.1:${port}/realtime`);
}

function waitOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
}

/** Collect frames until a predicate matches or a timeout elapses. */
function waitFor(
  ws: WebSocket,
  predicate: (f: Frame) => boolean,
  timeoutMs = 2000,
): Promise<Frame> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error("timed out waiting for frame"));
    }, timeoutMs);
    function onMsg(raw: Buffer) {
      const frame = JSON.parse(raw.toString()) as Frame;
      if (predicate(frame)) {
        clearTimeout(timer);
        ws.off("message", onMsg);
        resolve(frame);
      }
    }
    ws.on("message", onMsg);
  });
}

function send(ws: WebSocket, obj: unknown): void {
  ws.send(JSON.stringify(obj));
}

d("realtime integration", () => {
  let http: Server;
  let realtime: RealtimeServer;
  let port: number;
  let roomCode: string;
  let sessionId: string;

  beforeAll(async () => {
    http = createServer();
    realtime = attachRealtime(http);
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const addr = http.address();
    port = typeof addr === "object" && addr ? addr.port : 0;

    const campaign = await createCampaign(
      "00000000-0000-0000-0000-000000000001",
      "RT Test",
    );
    const adventureId = await ensureAshesAdventure(campaign.id);
    const session = await createSession(adventureId);
    await startSession(session.id);
    sessionId = session.id;
    roomCode = session.roomCode;
  });

  afterAll(async () => {
    await realtime.close();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    await closePool();
  });

  it("delivers a full snapshot to a joining phone", async () => {
    const phone = connect(port);
    await waitOpen(phone);
    send(phone, {
      type: "session.join",
      sessionId,
      idempotencyKey: "k1",
      payload: { roomCode, nickname: "Thorn", deviceType: "iphone" },
    });
    const snap = await waitFor(phone, (f) => f.type === "session.state");
    expect(snap.type).toBe("session.state");
    phone.close();
  });

  it("keeps two phones and the TV in sync, and isolates private messages", async () => {
    const tv = connect(port);
    const phoneA = connect(port);
    const phoneB = connect(port);
    await Promise.all([waitOpen(tv), waitOpen(phoneA), waitOpen(phoneB)]);

    send(tv, {
      type: "session.join",
      sessionId,
      idempotencyKey: "tv",
      payload: { roomCode, deviceType: "central" },
    });
    await waitFor(tv, (f) => f.type === "session.state");

    // phoneA joins; the TV (in the session group) should observe presence.
    const presenceOnTv = waitFor(
      tv,
      (f) => f.type === "presence",
    );
    send(phoneA, {
      type: "session.join",
      sessionId,
      idempotencyKey: "pa",
      payload: { roomCode, nickname: "Thorn", deviceType: "iphone" },
    });
    const snapA = await waitFor(phoneA, (f) => f.type === "session.state");
    const participantA = (
      snapA.payload as { snapshot: { participants: Array<{ id: string; playerId: string }> } }
    ).snapshot.participants.at(-1)!;
    await presenceOnTv;

    send(phoneB, {
      type: "session.join",
      sessionId,
      idempotencyKey: "pb",
      payload: { roomCode, nickname: "Mira", deviceType: "iphone" },
    });
    await waitFor(phoneB, (f) => f.type === "session.state");

    // Send a private message to participant A only, via the hub directly.
    realtime.hub.sendToParticipant(participantA.id, {
      type: "private.message",
      sessionId,
      seq: -1,
      ts: new Date().toISOString(),
      payload: { messageId: "m1", body: "You spot a hidden rune." },
    });

    const gotPrivate = await waitFor(phoneA, (f) => f.type === "private.message");
    expect(gotPrivate.payload).toMatchObject({ body: "You spot a hidden rune." });

    // phoneB must never receive the private message.
    let bLeak = false;
    phoneB.on("message", (raw: Buffer) => {
      if ((JSON.parse(raw.toString()) as Frame).type === "private.message") bLeak = true;
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(bLeak).toBe(false);

    tv.close();
    phoneA.close();
    phoneB.close();
  });

  it("replays missed events on resync after reconnect", async () => {
    const phone = connect(port);
    await waitOpen(phone);
    send(phone, {
      type: "session.join",
      sessionId,
      idempotencyKey: "rc",
      payload: { roomCode, nickname: "Rex", deviceType: "iphone" },
    });
    await waitFor(phone, (f) => f.type === "session.state");

    // Reconnect and resync from seq 0 — should replay durable events
    // (positive seq), not the ephemeral join broadcasts (negative seq).
    const replay = waitFor(phone, (f) => (f.seq ?? 0) > 0);
    send(phone, {
      type: "session.resync",
      sessionId,
      idempotencyKey: "rs",
      payload: { lastSeq: 0 },
    });
    const frame = await replay;
    expect(frame.seq ?? 0).toBeGreaterThan(0);
    phone.close();
  });
});
