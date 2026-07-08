import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiClientError } from "../lib/api-client.js";
import { getClientId } from "../lib/client-id.js";
import { ARCHETYPES } from "../lib/archetypes.js";

type Step = "room" | "character";

/**
 * Player join screen (§20.2): room code → nickname → character select.
 * On success, navigates to the player terminal for the session.
 */
export function JoinRoute() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("room");
  const [roomCode, setRoomCode] = useState("");
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<{ sessionId: string; participantId: string } | null>(null);

  async function joinRoom(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const room = roomCode.trim().toUpperCase();
      const nick = nickname.trim();
      // Match the key the player terminal's WS join uses so both resolve to the
      // same participant.
      const clientId = getClientId(`${room}:iphone:${nick}`);
      const res = await api.join(room, nick, "iphone", clientId);
      setJoined({ sessionId: res.sessionId, participantId: res.participant.id });
      setStep("character");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not join");
    } finally {
      setBusy(false);
    }
  }

  async function pickArchetype(archetypeKey: string) {
    if (!joined) return;
    setBusy(true);
    setError(null);
    try {
      await api.selectCharacter(joined.sessionId, joined.participantId, archetypeKey, nickname.trim());
      navigate(`/player/${joined.sessionId}?room=${roomCode.trim().toUpperCase()}&nick=${encodeURIComponent(nickname.trim())}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not select character");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <h1>Join a Session</h1>

      {step === "room" && (
        <form className="panel" onSubmit={joinRoom}>
          <label htmlFor="room-code">Room code</label>
          <input
            id="room-code"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
            maxLength={6}
            placeholder="ABC123"
            autoComplete="off"
          />
          <label htmlFor="nickname">Your name</label>
          <input
            id="nickname"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={20}
            placeholder="Thorn"
            autoComplete="off"
          />
          <button type="submit" disabled={busy || roomCode.length < 4 || nickname.length < 1}>
            {busy ? "Joining…" : "Join"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      )}

      {step === "character" && (
        <section className="panel">
          <h2>Choose your hero</h2>
          <div className="archetypes">
            {ARCHETYPES.map((a) => (
              <button
                key={a.key}
                type="button"
                className="archetype-card"
                onClick={() => pickArchetype(a.key)}
                disabled={busy}
              >
                <strong>{a.name}</strong>
                <span>{a.blurb}</span>
              </button>
            ))}
          </div>
          {error && <p className="error">{error}</p>}
        </section>
      )}
    </main>
  );
}
