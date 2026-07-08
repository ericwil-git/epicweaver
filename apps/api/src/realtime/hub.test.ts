import { describe, it, expect, beforeEach } from "vitest";
import type { ServerEvent } from "@epicweaver/shared-types";
import { RealtimeHub, groups, type OutboundSender } from "./hub.js";

interface Captured {
  connectionId: string;
  data: string;
}

class FakeSender implements OutboundSender {
  sent: Captured[] = [];
  closed: string[] = [];
  send(connectionId: string, data: string): void {
    this.sent.push({ connectionId, data });
  }
  close(connectionId: string): void {
    this.closed.push(connectionId);
  }
  typesFor(connectionId: string): string[] {
    return this.sent
      .filter((s) => s.connectionId === connectionId)
      .map((s) => (JSON.parse(s.data) as ServerEvent).type);
  }
}

function ev(sessionId: string): ServerEvent {
  return {
    type: "session.phase",
    sessionId,
    seq: 1,
    ts: new Date().toISOString(),
    payload: { phase: "lobby", previousPhase: "created" },
  };
}

describe("RealtimeHub", () => {
  let sender: FakeSender;
  let hub: RealtimeHub;

  beforeEach(() => {
    sender = new FakeSender();
    hub = new RealtimeHub(sender);
  });

  it("broadcasts to all members of a session group", () => {
    hub.register("c1");
    hub.register("c2");
    hub.joinGroup("c1", groups.session("s1"));
    hub.joinGroup("c2", groups.session("s1"));

    hub.broadcastToSession("s1", ev("s1"));

    expect(sender.typesFor("c1")).toEqual(["session.phase"]);
    expect(sender.typesFor("c2")).toEqual(["session.phase"]);
  });

  it("routes private events to only one participant (§16.1)", () => {
    hub.register("phone-a");
    hub.register("phone-b");
    hub.joinGroup("phone-a", groups.session("s1"));
    hub.joinGroup("phone-b", groups.session("s1"));
    hub.joinGroup("phone-a", groups.participant("pa"));
    hub.joinGroup("phone-b", groups.participant("pb"));

    hub.sendToParticipant("pa", {
      type: "private.message",
      sessionId: "s1",
      seq: 2,
      ts: new Date().toISOString(),
      payload: { messageId: "m1", body: "secret clue" },
    });

    expect(sender.typesFor("phone-a")).toContain("private.message");
    expect(sender.typesFor("phone-b")).not.toContain("private.message");
  });

  it("does not leak session broadcasts to central-only or dm groups", () => {
    hub.register("tv");
    hub.joinGroup("tv", groups.central("s1"));
    // TV is not in the session group, only central.
    hub.broadcastToSession("s1", ev("s1"));
    expect(sender.typesFor("tv")).toHaveLength(0);

    hub.broadcastToCentral("s1", ev("s1"));
    expect(sender.typesFor("tv")).toEqual(["session.phase"]);
  });

  it("stops delivering after a connection unregisters (reconnect cleanup)", () => {
    hub.register("c1");
    hub.joinGroup("c1", groups.session("s1"));
    hub.unregister("c1");
    hub.broadcastToSession("s1", ev("s1"));
    expect(sender.typesFor("c1")).toHaveLength(0);
    expect(hub.connectionCount()).toBe(0);
  });

  it("tracks identity binding for private routing", () => {
    hub.register("c1");
    hub.bindIdentity("c1", "s1", "p1");
    expect(hub.getConnection("c1")).toEqual({ sessionId: "s1", participantId: "p1" });
  });

  it("reports group sizes", () => {
    hub.register("c1");
    hub.register("c2");
    hub.joinGroup("c1", groups.session("s1"));
    hub.joinGroup("c2", groups.session("s1"));
    expect(hub.groupSize(groups.session("s1"))).toBe(2);
  });
});
