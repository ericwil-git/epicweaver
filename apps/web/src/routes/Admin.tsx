import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { SessionListItem } from "@epicweaver/shared-types";
import { api, ApiClientError } from "../lib/api-client.js";

/**
 * Admin Studio (§20.3). Bootstraps a session for Ashes of the Old Watch and
 * lists running sessions with ready-made table/player links so they can be
 * resumed without hand-building URLs.
 */
export function AdminRoute() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<{ id: string; roomCode: string } | null>(null);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);

  async function refresh() {
    try {
      setSessions(await api.listSessions());
    } catch {
      /* non-fatal */
    }
  }

  async function remove(id: string, roomCode: string) {
    if (!window.confirm(`Delete session ${roomCode}? This removes its history and cannot be undone.`)) {
      return;
    }
    try {
      await api.deleteSession(id);
    } catch {
      /* non-fatal */
    }
    void refresh();
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const { session: s, roomCode } = await api.bootstrapSession();
      setSession({ id: s.id, roomCode });
      void refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to start session");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <h1>Admin Studio</h1>

      <section className="panel">
        <h2>Ashes of the Old Watch</h2>
        {!session && (
          <>
            <button type="button" onClick={start} disabled={busy}>
              {busy ? "Starting…" : "Start Session"}
            </button>
            {error && <p className="error">{error}</p>}
          </>
        )}
        {session && (
          <div className="session-live">
            <p className="hint">Room code</p>
            <p className="room-code-big">{session.roomCode}</p>
            <div className="links">
              <Link to={`/table/${session.id}?room=${session.roomCode}`}>
                Open Table Display →
              </Link>
              <Link to="/join">Player Join Screen →</Link>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Running Sessions</h2>
          <button type="button" className="badge" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
        {sessions.length === 0 ? (
          <p className="hint">No active sessions yet.</p>
        ) : (
          <ul className="session-list">
            {sessions.map((s) => (
              <li key={s.id}>
                <div className="session-row-main">
                  <span className="room-code">{s.roomCode}</span>
                  <span className="session-meta">
                    {s.adventureTitle} · {s.phase.replace(/_/g, " ")} ·{" "}
                    {s.participantCount} connected
                  </span>
                </div>
                <div className="links">
                  <Link to={`/table/${s.id}?room=${s.roomCode}`}>Table →</Link>
                  <Link to="/join">Join →</Link>
                  <button
                    type="button"
                    className="link-danger"
                    onClick={() => void remove(s.id, s.roomCode)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
