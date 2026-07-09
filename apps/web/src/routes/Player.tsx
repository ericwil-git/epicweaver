import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import type { AttackOutcome } from "@epicweaver/shared-types";
import { useClientState, store } from "../lib/state-store.js";
import { useRealtime } from "../lib/useRealtime.js";
import { api, ApiClientError } from "../lib/api-client.js";
import { xpBarView } from "../lib/xp.js";
import { startPtt, transcribe, playWhisperCue, startBrowserStt, sttBackendLikelyUnavailable, type PttRecorder, type BrowserSttSession } from "../lib/audio.js";
import { DicePanel } from "../components/DicePanel.js";
import { DMControls } from "../components/DMControls.js";

/**
 * Player phone terminal (§20.2). Character sheet, dice, action buttons, private
 * messages, a push-to-talk shell (typed fallback), and a Human-DM toggle.
 */
export function PlayerRoute() {
  const { sessionId } = useParams();
  const [search] = useSearchParams();
  const roomCode = search.get("room");
  const nickname = search.get("nick") ?? "Player";

  const opts = useMemo(
    () => (roomCode ? { roomCode, deviceType: "iphone" as const, nickname } : null),
    [roomCode, nickname],
  );
  const clientRef = useRealtime(opts);

  const connection = useClientState((s) => s.connection);
  const phase = useClientState((s) => s.phase);
  const characters = useClientState((s) => s.characters);
  const combat = useClientState((s) => s.combat);
  const privateMessages = useClientState((s) => s.privateMessages);
  const notifications = useClientState((s) => s.notifications);
  const rules = useClientState((s) => s.rules);
  const levelUp = useClientState((s) => s.levelUp);

  const mine = characters.find((c) => c.name === nickname) ?? characters.at(-1) ?? null;
  const isMyTurn = Boolean(
    combat?.active && mine && combat.activeActorId === mine.id,
  );
  const activeName =
    combat?.order.find((a) => a.actorId === combat.activeActorId)?.name ??
    "another hero";

  const [utterance, setUtterance] = useState("");
  const [isDm, setIsDm] = useState(false);
  const [uiMode, setUiMode] = useState<"simple" | "tactical">("simple");
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [attackBusy, setAttackBusy] = useState(false);
  const [lastHit, setLastHit] = useState<AttackOutcome | null>(null);
  const [turnError, setTurnError] = useState<string | null>(null);
  const recorderRef = useRef<PttRecorder | null>(null);
  const sttRef = useRef<BrowserSttSession | null>(null);

  async function doAttack(targetId: string) {
    if (!sessionId || !mine) return;
    setAttackBusy(true);
    try {
      const outcome = await api.attack(sessionId, mine.id, targetId);
      if (outcome) setLastHit(outcome);
    } catch (e) {
      setTurnError(
        e instanceof ApiClientError ? e.message : "Couldn't attack — try again.",
      );
    } finally {
      setAttackBusy(false);
    }
  }

  function hitText(o: AttackOutcome): string {
    if (!o.hit) return `You missed ${o.targetName}.`;
    const crit = o.critical ? " (critical!)" : "";
    const fell = o.targetDefeated ? ` — ${o.targetName} falls!` : "";
    return `💥 You hit ${o.targetName} for ${o.damage}${crit}!${fell}`;
  }

  // Play an audible cue when a new private whisper arrives.
  const prevWhisperCount = useRef(privateMessages.length);
  useEffect(() => {
    if (privateMessages.length > prevWhisperCount.current) playWhisperCue();
    prevWhisperCount.current = privateMessages.length;
  }, [privateMessages.length]);

  // Auto-dismiss the transient "not your turn" notice.
  useEffect(() => {
    if (!turnError) return;
    const t = setTimeout(() => setTurnError(null), 3500);
    return () => clearTimeout(t);
  }, [turnError]);

  // Celebrate a level-up for a few seconds, then clear it.
  const myLevelUp =
    levelUp && mine && levelUp.characterId === mine.id ? levelUp : null;
  useEffect(() => {
    if (!myLevelUp) return;
    playWhisperCue();
    const t = setTimeout(() => store.clearLevelUp(), 6000);
    return () => clearTimeout(t);
  }, [myLevelUp]);

  // The player's DM view can hand out XP / milestone levels to the party.
  const [grantBusy, setGrantBusy] = useState<string | null>(null);
  async function grantXp(characterId: string, amount: number) {
    if (!sessionId) return;
    setGrantBusy(characterId);
    try {
      await api.awardXp(sessionId, characterId, amount);
    } catch {
      /* transient; the sheet stays as-is */
    } finally {
      setGrantBusy(null);
    }
  }
  async function grantLevel(characterId: string) {
    if (!sessionId) return;
    setGrantBusy(characterId);
    try {
      await api.levelUp(sessionId, characterId);
    } catch {
      /* transient */
    } finally {
      setGrantBusy(null);
    }
  }

  // Show the XP bar only when the progression dial surfaces numbers; the family
  // (milestone) dial keeps XP hidden and celebrates level-ups instead.
  const showXpBar =
    rules?.progression === "xp" && rules?.presentation !== "family";
  const xp = mine ? xpBarView(mine.experience ?? 0) : null;

  async function startTalking() {
    setVoiceNote(null);
    // Prefer on-device recognition (works locally without Azure).
    const stt = startBrowserStt();
    if (stt) {
      sttRef.current = stt;
      setRecording(true);
      return;
    }
    // Fallback: record audio for server-side transcription.
    try {
      recorderRef.current = await startPtt();
      setRecording(true);
    } catch {
      setVoiceNote("Microphone unavailable — type your action instead.");
    }
  }

  async function stopTalking() {
    setRecording(false);
    // On-device recognition path.
    if (sttRef.current) {
      const stt = sttRef.current;
      sttRef.current = null;
      const text = await stt.stop();
      const err = stt.lastError();
      if (text) {
        setUtterance(text);
        setVoiceNote("Review the transcript, then Send.");
      } else if (sttBackendLikelyUnavailable()) {
        setVoiceNote(
          "This browser has no speech engine — open the player in Chrome or Edge for voice, or just type.",
        );
      } else if (err === "not-allowed" || err === "service-not-allowed") {
        setVoiceNote(
          "Microphone blocked — allow mic access for this site, then reload.",
        );
      } else if (err === "audio-capture") {
        setVoiceNote(
          "No microphone detected — check your input device in system sound settings.",
        );
      } else if (err === "no-speech" || err === null) {
        setVoiceNote(
          "No speech heard — the recognizer uses your system default mic. Set the right mic as the default input, then try again.",
        );
      } else {
        setVoiceNote("Didn't catch that — type your action, then Send.");
      }
      return;
    }
    // Server transcription fallback path.
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (!rec || !sessionId) return;
    const blob = await rec.stop();
    const result = await transcribe(sessionId, blob);
    if (result.available && result.text) {
      // Transcript appears in the input for correction before sending (§18).
      setUtterance(result.text);
      setVoiceNote("Review the transcript, then Send.");
    } else {
      setVoiceNote("Voice heard — type what you said, then Send.");
    }
  }

  function sendUtterance() {
    if (!sessionId || !utterance.trim()) return;
    // Combat is turn-based. Keep turn order, but let the ACTIVE hero type or
    // speak a creative action (the Attack buttons remain the quick mechanical
    // path). Only block when it isn't this player's turn.
    if (combat?.active && !isMyTurn) {
      setTurnError(`⏳ Not your turn — wait for ${activeName}.`);
      return;
    }
    clientRef.current?.send({
      type: "player.utterance",
      sessionId,
      payload: { text: utterance.trim(), source: "typed" },
    });
    setUtterance("");
  }

  function toggleDm() {
    if (!sessionId) return;
    const next = !isDm;
    setIsDm(next);
    clientRef.current?.send({
      type: "mode.toggle",
      sessionId,
      payload: { role: next ? "human_dm" : "player" },
    });
  }

  return (
    <main className="screen player">
      <header className="player-header">
        <div>
          <h1>{mine?.name ?? nickname}</h1>
          {mine && <p className="archetype">{mine.archetype}</p>}
        </div>
        <span className={`badge conn-${connection}`}>{connection}</span>
      </header>

      {turnError && (
        <div className="turn-toast" role="alert">
          {turnError}
        </div>
      )}

      {myLevelUp && (
        <div className="levelup-toast" role="status" aria-live="polite">
          <span className="levelup-star">⭐</span>
          <span>
            Level up! You reached <strong>Level {myLevelUp.toLevel}</strong>
            {myLevelUp.hpGain > 0 ? ` (+${myLevelUp.hpGain} HP)` : ""}
          </span>
        </div>
      )}

      {combat?.active && (
        <section
          className={isMyTurn ? "turn-banner your-turn" : "turn-banner"}
          aria-live="polite"
        >
          {isMyTurn
            ? "⚔️ It's your turn!"
            : `Round ${combat.round} · waiting for ${
                combat.order.find((a) => a.actorId === combat.activeActorId)
                  ?.name ?? "…"
              }`}
        </section>
      )}

      {isMyTurn && mine && (
        <section className="attack-panel">
          <h3>Attack a foe</h3>
          <div className="foe-list">
            {combat!.order
              .filter((a) => a.kind === "creature" && !a.defeated)
              .map((foe) => (
                <button
                  key={foe.actorId}
                  type="button"
                  disabled={attackBusy}
                  onClick={() => void doAttack(foe.actorId)}
                >
                  ⚔️ {foe.name}{" "}
                  <span className="foe-hp">
                    {foe.currentHp}/{foe.maxHp}
                  </span>
                </button>
              ))}
            {combat!.order.filter((a) => a.kind === "creature" && !a.defeated)
              .length === 0 && <p className="hint">No foes remain.</p>}
          </div>
          {lastHit && <p className="hit-result">{hitText(lastHit)}</p>}
        </section>
      )}

      {mine && (
        <section className="sheet">
          <div className="stat">
            <span className="stat-val">Lv {mine.level}</span>
            <span className="stat-label">Level</span>
          </div>
          <div className="stat">
            <span className="stat-val">
              {mine.currentHp}/{mine.maxHp}
            </span>
            <span className="stat-label">HP</span>
          </div>
          <div className="stat">
            <span className="stat-val">{mine.defense}</span>
            <span className="stat-label">Defense</span>
          </div>
          <div className="stat">
            <span className="stat-val">{mine.movement}</span>
            <span className="stat-label">Move</span>
          </div>
        </section>
      )}

      {mine && showXpBar && xp && (
        <section className="xp-bar" aria-label="Experience">
          <div className="xp-track">
            <div
              className="xp-fill"
              style={{ width: `${Math.round(xp.progress * 100)}%` }}
            />
          </div>
          <p className="xp-caption">
            {xp.atMax
              ? `Level ${xp.level} · max level`
              : `Level ${xp.level} · ${xp.xpToNext} XP to level ${xp.level + 1}`}
          </p>
        </section>
      )}

      {mine && (
        <section className="abilities">
          <h3>Abilities</h3>
          <ul>
            {mine.abilities.map((a) => (
              <li key={a.id}>
                <strong>{a.name}</strong>
                {uiMode === "tactical" && (
                  <>
                    {" "}
                    <em>{a.slot}</em>
                    <span>{a.description}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <DicePanel
        onRoll={(_faces, value, source) => {
          if (!sessionId) return;
          clientRef.current?.send({
            type: "roll.submit",
            sessionId,
            payload: { rollId: `roll_${Date.now()}`, source, value },
          });
        }}
      />

      <section className="ptt">
        <h3>Speak or type</h3>
        <div className="ptt-row">
          <input
            value={utterance}
            onChange={(e) => setUtterance(e.target.value)}
            placeholder="I move to the fallen pillar and attack…"
            onKeyDown={(e) => e.key === "Enter" && sendUtterance()}
          />
          <button type="button" onClick={sendUtterance} disabled={phase === null}>
            Send
          </button>
        </div>
        <button
          type="button"
          className={recording ? "ptt-hold recording" : "ptt-hold"}
          onPointerDown={startTalking}
          onPointerUp={stopTalking}
          onPointerLeave={() => recording && stopTalking()}
        >
          {recording ? "● Listening… release to send" : "🎙 Hold to talk"}
        </button>
        {sttBackendLikelyUnavailable() && (
          <p className="hint">
            Voice input needs Chrome, Edge, or Safari — this embedded browser has no
            speech engine. Typing works everywhere.
          </p>
        )}
        {voiceNote && <p className="hint">{voiceNote}</p>}
      </section>

      {privateMessages.length > 0 && (
        <section className="whispers">
          <h3>Private</h3>
          <ul>
            {privateMessages.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </section>
      )}

      {notifications.length > 0 && (
        <section className="notifications">
          <ul>
            {notifications.slice(-3).map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      {isDm && sessionId && (
        <DMControls sessionId={sessionId} client={clientRef.current} />
      )}

      {isDm && sessionId && characters.length > 0 && (
        <section className="grant-xp">
          <h3>Grant XP</h3>
          <ul>
            {characters.map((c) => (
              <li key={c.id}>
                <span className="grant-name">
                  {c.name} <em>Lv {c.level}</em>
                </span>
                <span className="grant-actions">
                  <button
                    type="button"
                    disabled={grantBusy === c.id}
                    onClick={() => void grantXp(c.id, 100)}
                  >
                    +100 XP
                  </button>
                  <button
                    type="button"
                    disabled={grantBusy === c.id}
                    onClick={() => void grantLevel(c.id)}
                  >
                    Level up
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="player-footer">
        <div className="ui-mode">
          <span className="hint">View:</span>
          <button
            type="button"
            className={uiMode === "simple" ? "mode-btn active" : "mode-btn"}
            onClick={() => setUiMode("simple")}
          >
            Simple
          </button>
          <button
            type="button"
            className={uiMode === "tactical" ? "mode-btn active" : "mode-btn"}
            onClick={() => setUiMode("tactical")}
          >
            Tactical
          </button>
        </div>
        <label className="dm-toggle">
          <input type="checkbox" checked={isDm} onChange={toggleDm} />
          Human-DM mode
        </label>
      </footer>
    </main>
  );
}
