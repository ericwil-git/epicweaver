import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api-client.js";
import { store, useClientState } from "../lib/state-store.js";
import { useRealtime } from "../lib/useRealtime.js";
import { speakNarration, unlockAudio } from "../lib/audio.js";
import { MapGrid } from "../components/MapGrid.js";
import { ConditionBadges } from "../components/ConditionBadges.js";

/**
 * Shared table / TV display (§20.1). Public game state only — never renders
 * private messages, DM controls, or hidden facts. Connects as a central device.
 */
export function TableRoute() {
  const { sessionId } = useParams();
  const [search] = useSearchParams();
  const [roomCode, setRoomCode] = useState<string | null>(search.get("room"));

  // If we weren't handed the room code, fetch it from the snapshot.
  useEffect(() => {
    if (roomCode || !sessionId) return;
    void api.snapshot(sessionId).then((s) => {
      setRoomCode(s.session.roomCode);
      store.applySnapshot(s);
    });
  }, [sessionId, roomCode]);

  const opts = useMemo(
    () => (roomCode ? { roomCode, deviceType: "central" as const } : null),
    [roomCode],
  );
  useRealtime(opts);

  const connection = useClientState((s) => s.connection);
  const phase = useClientState((s) => s.phase);
  const title = useClientState((s) => s.adventureTitle);
  const participants = useClientState((s) => s.participants);
  const characters = useClientState((s) => s.characters);
  const presence = useClientState((s) => s.presence);
  const narration = useClientState((s) => s.narration);
  const recap = useClientState((s) => s.recap);
  const combat = useClientState((s) => s.combat);
  const sceneMap = useClientState((s) => s.map);
  const world = useClientState((s) => s.world);
  const combatLog = useClientState((s) => s.combatLog);
  const levelUp = useClientState((s) => s.levelUp);
  const [recapBusy, setRecapBusy] = useState(false);
  const [beginBusy, setBeginBusy] = useState(false);
  const [travelBusy, setTravelBusy] = useState<string | null>(null);

  async function goTravel(key: string) {
    if (!sessionId || travelBusy) return;
    setTravelBusy(key);
    try {
      await api.travel(sessionId, key);
    } catch {
      /* transient; the snapshot broadcast keeps the world in sync */
    } finally {
      setTravelBusy(null);
    }
  }
  const [combatBusy, setCombatBusy] = useState(false);

  // Pre-play phases where the adventure hasn't started yet.
  const preplay = phase === "character_select" || phase === "scene_intro";

  async function beginAdventure() {
    if (!sessionId) return;
    setBeginBusy(true);
    try {
      // Walk the golden path to the first playable turn.
      if (phase === "character_select") {
        await api.advancePhase(sessionId, "scene_intro");
      }
      await api.advancePhase(sessionId, "exploration_turn");
    } catch {
      /* ignore */
    } finally {
      setBeginBusy(false);
    }
  }

  async function wrapUp() {
    if (!sessionId) return;
    setRecapBusy(true);
    try {
      await api.recap(sessionId);
    } catch {
      /* ignore */
    } finally {
      setRecapBusy(false);
    }
  }

  async function runCombat(action: "start" | "next" | "end") {
    if (!sessionId) return;
    setCombatBusy(true);
    try {
      if (action === "start") await api.startCombat(sessionId);
      else if (action === "next") await api.advanceTurn(sessionId);
      else await api.endCombat(sessionId);
    } catch {
      /* ignore */
    } finally {
      setCombatBusy(false);
    }
  }

  // Browsers block audio until a user gesture; unlock on the first interaction
  // so narration can be spoken automatically thereafter.
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Central device speaks each new narration beat aloud (server TTS or browser
  // fallback). Narration now replaces per beat, so speak on change, not growth.
  const lastSpokenRef = useRef("");
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    if (muted || !sessionId) return;
    const text = narration.trim();
    if (text && text !== lastSpokenRef.current) {
      lastSpokenRef.current = text;
      void speakNarration(sessionId, text);
    }
  }, [narration, muted, sessionId]);

  // Combat lines arrive as a rapid stream (one per attack). Speak every new
  // line in order via a serialized queue so none are dropped — the old single
  // narration value collapsed multiple hits into just the last spoken line.
  const spokenCombatRef = useRef(0);
  const speakQueueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    const start = spokenCombatRef.current;
    spokenCombatRef.current = combatLog.length;
    if (muted || !sessionId || combatLog.length <= start) return;
    for (const line of combatLog.slice(start)) {
      speakQueueRef.current = speakQueueRef.current.then(() =>
        speakNarration(sessionId, line),
      );
    }
  }, [combatLog, muted, sessionId]);

  // A level-up reveal shines for a few seconds, then clears itself.
  const leveledName = levelUp
    ? characters.find((c) => c.id === levelUp.characterId)?.name ?? "A hero"
    : null;
  useEffect(() => {
    if (!levelUp) return;
    const t = setTimeout(() => store.clearLevelUp(), 6000);
    return () => clearTimeout(t);
  }, [levelUp]);

  return (
    <main className="screen table">
      <header className="table-header">
        <h1>{title ?? "The Table"}</h1>
        <div className="badges">
          {roomCode && <span className="badge">Room {roomCode}</span>}
          <span className={`badge conn-${connection}`}>{connection}</span>
          {phase && <span className="badge">{phase.replace(/_/g, " ")}</span>}
          <button
            type="button"
            className="badge mute-toggle"
            onClick={() => {
              unlockAudio();
              setMuted((m) => !m);
            }}
            title="Toggle table narration audio"
          >
            {muted ? "🔇 muted" : "🔊 audio"}
          </button>
        </div>
      </header>

      {levelUp && (
        <div className="levelup-banner" role="status" aria-live="polite">
          <span className="levelup-star">⭐</span>
          <span>
            {leveledName} reaches <strong>Level {levelUp.toLevel}</strong>
            {levelUp.hpGain > 0 ? ` · +${levelUp.hpGain} HP` : ""}
          </span>
        </div>
      )}

      <div className="table-body">
        <section className="map-panel">
          {(() => {
            const activeMap = (combat?.active ? combat.map : undefined) ?? sceneMap;
            const mapTokens = combat?.active
              ? combat.order
                  .filter((a) => a.position && !a.defeated)
                  .map((a) => ({
                    id: a.actorId,
                    label: a.name,
                    kind: a.kind,
                    position: a.position!,
                  }))
              : characters
                  .filter((c) => c.position)
                  .map((c) => ({
                    id: c.id,
                    label: c.name,
                    kind: "character" as const,
                    position: c.position!,
                  }));
            return (
              <MapGrid
                gridW={activeMap?.gridW ?? 12}
                gridH={activeMap?.gridH ?? 10}
                terrain={activeMap?.terrain}
                tokens={mapTokens}
                revealed={combat?.active ? undefined : activeMap?.revealed}
              />
            );
          })()}
        </section>

        <aside className="side-panel">
          {combat?.active && (
            <section className="combat-rail">
              <h3>Combat · Round {combat.round}</h3>
              <ol className="turn-rail">
                {combat.order.map((a) => (
                  <li
                    key={a.actorId}
                    className={[
                      "turn-entry",
                      a.actorId === combat.activeActorId ? "active" : "",
                      a.defeated ? "defeated" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <span className="turn-init">{a.initiative}</span>
                    <span className="turn-name">{a.name}</span>
                    <span className={`turn-kind ${a.kind}`}>
                      {a.kind === "creature" ? "foe" : "hero"}
                    </span>
                    <span className="turn-hp">
                      {a.currentHp}/{a.maxHp}
                    </span>
                    <ConditionBadges conditions={a.conditions} compact />
                  </li>
                ))}
              </ol>
            </section>
          )}

          {combat?.active && combatLog.length > 0 && (
            <section className="combat-log">
              <h3>Combat log</h3>
              <ul>
                {combatLog.slice(-6).map((line, i) => (
                  <li key={`${i}-${line}`}>{line}</li>
                ))}
              </ul>
            </section>
          )}

          {world && !combat?.active && (() => {
            const here = world.locations.find((l) => l.key === world.currentKey);
            if (!here) return null;
            const byKey = new Map(world.locations.map((l) => [l.key, l] as const));
            return (
              <section className="world-panel">
                <h3>World</h3>
                <p className="world-here">
                  <span className="world-here-name">{here.name}</span>
                  <span className="world-here-blurb">{here.blurb}</span>
                </p>
                <div className="world-exits">
                  {here.connections.map((k) => {
                    const dest = byKey.get(k);
                    if (!dest) return null;
                    return (
                      <button
                        key={k}
                        type="button"
                        className="world-travel"
                        disabled={travelBusy !== null}
                        onClick={() => void goTravel(k)}
                      >
                        {travelBusy === k ? "Traveling…" : `Travel · ${dest.name}`}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          <h3>Party</h3>
          <ul className="party-list">
            {characters.length === 0 && <li className="hint">Awaiting heroes…</li>}
            {characters.map((c) => {
              const part = participants.find((p) => p.playerId === c.playerId);
              const connected = !part || presence[part.id] !== "disconnected";
              return (
                <li key={c.id}>
                  <span
                    className={connected ? "dot on" : "dot off"}
                    title={connected ? "Connected" : "Disconnected"}
                  />{" "}
                  <strong>{c.name}</strong>{" "}
                  <span className="archetype">{c.archetype}</span>
                  <span className="lvl">Lv {c.level}</span>
                  <span className="hp">
                    {c.currentHp}/{c.maxHp} HP
                  </span>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>

      <footer className="narration">
        <p>{narration || "The tale awaits its first words…"}</p>
      </footer>

      {recap ? (
        <section className="recap-panel">
          <h2>Session Recap</h2>
          <p>{recap.summary}</p>
          {recap.nextHook && (
            <p className="next-hook">
              <strong>Next time:</strong> {recap.nextHook}
            </p>
          )}
        </section>
      ) : (
        <div className="table-actions">
          {preplay ? (
            <button type="button" onClick={beginAdventure} disabled={beginBusy}>
              {beginBusy ? "Starting…" : "Begin Adventure"}
            </button>
          ) : (
            <>
              {combat?.active ? (
                <>
                  <button
                    type="button"
                    onClick={() => void runCombat("next")}
                    disabled={combatBusy}
                  >
                    {combatBusy ? "…" : "Next Turn ▶"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void runCombat("end")}
                    disabled={combatBusy}
                  >
                    End Combat
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void runCombat("start")}
                  disabled={combatBusy}
                >
                  {combatBusy ? "Starting…" : "Start Combat ⚔️"}
                </button>
              )}
              <button type="button" onClick={wrapUp} disabled={recapBusy}>
                {recapBusy ? "Writing Recap…" : "Wrap Up & Recap"}
              </button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
