import { useState } from "react";
import type { RealtimeClient } from "../lib/realtime-client.js";
import { store, useClientState } from "../lib/state-store.js";

export interface DMControlsProps {
  sessionId: string;
  client: RealtimeClient | null;
}

/**
 * Human-DM control panel (§8.3). Shows pending approval requests with
 * approve / override / soften / veto, plus undo and a difficulty note. Visible
 * only when the parent has toggled into Human-DM mode.
 */
export function DMControls({ sessionId, client }: DMControlsProps) {
  const pending = useClientState((s) => s.pendingDecisions);
  const safetyAlerts = useClientState((s) => s.safetyAlerts);
  const [overrideText, setOverrideText] = useState<Record<string, string>>({});

  function decide(
    decisionId: string,
    verdict: "approve" | "override" | "veto",
    overridePayload?: Record<string, unknown>,
  ) {
    client?.send({
      type: "dm.decision",
      sessionId,
      payload: { decisionId, verdict, ...(overridePayload ? { overridePayload } : {}) },
    });
    store.clearDecision(decisionId);
  }

  function undo() {
    client?.send({ type: "session.undo", sessionId, payload: {} });
  }

  return (
    <section className="dm-panel">
      <div className="dm-panel-head">
        <h3>Game Master Controls</h3>
        <button type="button" className="undo-btn" onClick={undo}>
          ↶ Undo last
        </button>
      </div>

      {safetyAlerts.length > 0 && (
        <div className="safety-alerts">
          {safetyAlerts.slice(-2).map((a, i) => (
            <p key={i} className="safety-alert">
              ⚠ Safety {a}
            </p>
          ))}
        </div>
      )}

      {pending.length === 0 && <p className="hint">No pending outcomes. Play continues freely.</p>}

      {pending.map((d) => (
        <div key={d.decisionId} className="decision-card">
          <p className="decision-narration">"{d.narration}"</p>
          {d.check && (
            <p className="decision-meta">
              roll {d.check.total} → {d.check.outcome}
            </p>
          )}
          <div className="decision-actions">
            <button type="button" onClick={() => decide(d.decisionId, "approve")}>
              ✓ Approve
            </button>
            <button type="button" onClick={() => decide(d.decisionId, "override", { soften: true })}>
               softer
            </button>
            <button type="button" className="veto" onClick={() => decide(d.decisionId, "veto")}>
              ✕ Veto
            </button>
          </div>
          <div className="override-row">
            <input
              placeholder="Rewrite the moment…"
              value={overrideText[d.decisionId] ?? ""}
              onChange={(e) =>
                setOverrideText((m) => ({ ...m, [d.decisionId]: e.target.value }))
              }
            />
            <button
              type="button"
              disabled={!overrideText[d.decisionId]}
              onClick={() =>
                decide(d.decisionId, "override", { narration: overrideText[d.decisionId] })
              }
            >
              Override
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
