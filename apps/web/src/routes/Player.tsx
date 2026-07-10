import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import type { AbilityDef, GridPosition, InventoryItem } from "@epicweaver/shared-types";
import { useClientState, store } from "../lib/state-store.js";
import { useRealtime } from "../lib/useRealtime.js";
import { api } from "../lib/api-client.js";
import { xpBarView } from "../lib/xp.js";
import {
  startPtt,
  transcribe,
  playWhisperCue,
  startBrowserStt,
  sttBackendLikelyUnavailable,
  type PttRecorder,
  type BrowserSttSession,
} from "../lib/audio.js";
import { DicePanel } from "../components/DicePanel.js";
import { DMControls } from "../components/DMControls.js";
import { CombatActions } from "../components/CombatActions.js";
import { ConditionBadges } from "../components/ConditionBadges.js";
import { MapGrid } from "../components/MapGrid.js";
import {
  TAB_ORDER,
  TAB_META,
  SunIcon,
  MoonIcon,
  type PlayerTab,
} from "../components/PlayerIcons.js";

type Theme = "light" | "dark";
const THEME_KEY = "ew-player-theme";
const ATTRS = [
  "might",
  "agility",
  "endurance",
  "intellect",
  "insight",
  "presence",
] as const;
const DIRS = [
  { key: "nw", label: "↖", word: "northwest", col: 1, row: 1 },
  { key: "n", label: "↑", word: "north", col: 2, row: 1 },
  { key: "ne", label: "↗", word: "northeast", col: 3, row: 1 },
  { key: "w", label: "←", word: "west", col: 1, row: 2 },
  { key: "e", label: "→", word: "east", col: 3, row: 2 },
  { key: "sw", label: "↙", word: "southwest", col: 1, row: 3 },
  { key: "s", label: "↓", word: "south", col: 2, row: 3 },
  { key: "se", label: "↘", word: "southeast", col: 3, row: 3 },
] as const;

const sumMods = (mods?: { value: number }[]): number =>
  (mods ?? []).reduce((n, m) => n + m.value, 0);

/**
 * Player phone terminal (§20.2) — phone-first tabbed shell.
 *
 * A Grimoire (light) / Ember (dark) theme toggle over one component set, a
 * bottom tab bar (Stats · Spells · Items · Move · Combat · Hero), and a
 * persistent DM chat + push-to-talk dock. All server plumbing (realtime,
 * state-store, combat actions, dice, whispers, DM mode) is preserved.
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
  const sceneMap = useClientState((s) => s.map);
  const privateMessages = useClientState((s) => s.privateMessages);
  const notifications = useClientState((s) => s.notifications);
  const rules = useClientState((s) => s.rules);
  const levelUp = useClientState((s) => s.levelUp);

  const mine = characters.find((c) => c.name === nickname) ?? characters.at(-1) ?? null;
  const isMyTurn = Boolean(combat?.active && mine && combat.activeActorId === mine.id);
  const activeName =
    combat?.order.find((a) => a.actorId === combat.activeActorId)?.name ?? "another hero";
  const myConditions =
    (mine
      ? combat?.order.find((a) => a.actorId === mine.id)?.conditions
      : undefined) ?? mine?.conditions;

  const [tab, setTab] = useState<PlayerTab>("stats");
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(THEME_KEY) : null;
    return saved === "light" || saved === "dark" ? saved : "dark";
  });
  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage may be unavailable */
    }
  }, [theme]);

  const [utterance, setUtterance] = useState("");
  const [isDm, setIsDm] = useState(false);
  const [uiMode, setUiMode] = useState<"simple" | "tactical">("simple");
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [turnError, setTurnError] = useState<string | null>(null);
  const recorderRef = useRef<PttRecorder | null>(null);
  const sttRef = useRef<BrowserSttSession | null>(null);

  // Play an audible cue when a new private whisper arrives.
  const prevWhisperCount = useRef(privateMessages.length);
  useEffect(() => {
    if (privateMessages.length > prevWhisperCount.current) playWhisperCue();
    prevWhisperCount.current = privateMessages.length;
  }, [privateMessages.length]);

  // Jump to the Combat tab when the fight reaches this hero's turn.
  useEffect(() => {
    if (isMyTurn) setTab("combat");
  }, [isMyTurn]);

  // Auto-dismiss the transient "not your turn" notice.
  useEffect(() => {
    if (!turnError) return;
    const t = setTimeout(() => setTurnError(null), 3500);
    return () => clearTimeout(t);
  }, [turnError]);

  // Celebrate a level-up for a few seconds, then clear it.
  const myLevelUp = levelUp && mine && levelUp.characterId === mine.id ? levelUp : null;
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
  const showXpBar = rules?.progression === "xp" && rules?.presentation !== "family";
  const xp = mine ? xpBarView(mine.experience ?? 0) : null;

  const spells = useMemo<AbilityDef[]>(
    () => mine?.abilities.filter((a) => a.kind === "spell") ?? [],
    [mine],
  );
  const techniques = useMemo<AbilityDef[]>(
    () => mine?.abilities.filter((a) => a.kind !== "spell") ?? [],
    [mine],
  );
  // Support abilities usable OUTSIDE combat: heals + self/ally wards (no foes).
  const supportActions = useMemo<AbilityDef[]>(
    () =>
      mine?.abilities.filter(
        (a) =>
          a.effect &&
          (a.effect.kind === "heal" ||
            (a.effect.kind === "buff" && a.effect.target !== "enemy")),
      ) ?? [],
    [mine],
  );
  const equippedItems = useMemo<InventoryItem[]>(() => mine?.inventory ?? [], [mine]);  const defenseBonus = useMemo(
    () =>
      equippedItems
        .filter((i) => i.equipped)
        .reduce((n, i) => n + sumMods(i.defenseModifiers), 0),
    [equippedItems],
  );
  const attackBonus = useMemo(
    () =>
      equippedItems
        .filter((i) => i.equipped)
        .reduce((n, i) => n + sumMods(i.attackModifiers), 0),
    [equippedItems],
  );

  // Exploration grid: tokens for all placed heroes, and the tiles this hero can
  // reach (rough Chebyshev radius; the server validates the path authoritatively).
  const exploreTokens = useMemo(
    () =>
      characters
        .filter((c) => c.position)
        .map((c) => ({
          id: c.id,
          label: c.name,
          kind: "character" as const,
          position: c.position!,
        })),
    [characters],
  );
  const exploreHighlight = useMemo<GridPosition[]>(() => {
    if ((combat?.active && combat.map) || !sceneMap || !mine?.position) return [];
    const myPos = mine.position;
    const speed = mine.movement ?? 0;
    const impassable = new Set(
      sceneMap.terrain
        .filter((t) => t.kind === "impassable")
        .map((t) => `${t.x},${t.y}`),
    );
    const occupied = new Set(
      characters
        .filter((c) => c.position && c.id !== mine.id)
        .map((c) => `${c.position!.x},${c.position!.y}`),
    );
    const out: GridPosition[] = [];
    for (let x = 0; x < sceneMap.gridW; x += 1) {
      for (let y = 0; y < sceneMap.gridH; y += 1) {
        if (x === myPos.x && y === myPos.y) continue;
        if (Math.max(Math.abs(x - myPos.x), Math.abs(y - myPos.y)) > speed) continue;
        const k = `${x},${y}`;
        if (impassable.has(k) || occupied.has(k)) continue;
        out.push({ x, y });
      }
    }
    return out;
  }, [combat?.map, sceneMap, mine, characters]);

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
        setVoiceNote("Microphone blocked — allow mic access for this site, then reload.");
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

  function sendText(text: string) {
    if (!sessionId || !text.trim()) return;
    // Combat is turn-based. Keep turn order, but let the ACTIVE hero type or
    // speak a creative action. Only block when it isn't this player's turn.
    if (combat?.active && !isMyTurn) {
      setTurnError(`⏳ Not your turn — wait for ${activeName}.`);
      return;
    }
    clientRef.current?.send({
      type: "player.utterance",
      sessionId,
      payload: { text: text.trim(), source: "typed" },
    });
  }

  function sendUtterance() {
    if (!utterance.trim()) return;
    sendText(utterance);
    setUtterance("");
  }

  function moveDir(word: string) {
    sendText(`I move ${word}.`);
  }

  // Tactical tap-to-move on the grid (combat). The server validates reach.
  const [moveNote, setMoveNote] = useState<string | null>(null);
  async function moveTo(pos: GridPosition) {
    if (!sessionId || !mine) return;
    setMoveNote(null);
    try {
      await api.moveToken(sessionId, mine.id, pos);
    } catch (e) {
      setMoveNote(e instanceof Error ? e.message : "Couldn't move there.");
    }
  }

  // Use a support ability during exploration (heal / self ward).
  const [supportBusy, setSupportBusy] = useState<string | null>(null);
  const [supportNote, setSupportNote] = useState<string | null>(null);
  async function useSupport(ability: AbilityDef) {
    if (!sessionId || !mine || supportBusy) return;
    setSupportBusy(ability.id);
    setSupportNote(null);
    try {
      const outcome = await api.useExplorationAction(sessionId, {
        actorId: mine.id,
        ref: ability.id,
      });
      setSupportNote(
        outcome.kind === "heal"
          ? outcome.healed && outcome.healed > 0
            ? `✨ ${outcome.actionName} restored ${outcome.healed} HP.`
            : `${outcome.actionName} — already at full health.`
          : `🛡 ${outcome.actionName} — you are ${outcome.condition ?? "warded"}.`,
      );
    } catch (e) {
      setSupportNote(
        e instanceof Error ? e.message : "Couldn't use that ability right now.",
      );
    } finally {
      setSupportBusy(null);
    }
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

  const latestWhisper = privateMessages.at(-1) ?? null;

  return (
    <main className={`pshell ${theme === "light" ? "pshell-light" : "pshell-dark"}`}>
      <header className="pshell-head">
        <div className="pshell-id">
          <h1>{mine?.name ?? nickname}</h1>
          {mine && (
            <p>
              {mine.archetype} · Lv {mine.level}
            </p>
          )}
        </div>
        <div className="pshell-head-right">
          <span className={`pshell-conn conn-${connection}`} title={connection} />
          <button
            type="button"
            className="pshell-theme"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            title={theme === "light" ? "Switch to Ember (dark)" : "Switch to Grimoire (light)"}
            aria-label="Toggle theme"
          >
            {theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </header>

      {turnError && (
        <div className="pshell-toast err" role="alert">
          {turnError}
        </div>
      )}
      {myLevelUp && (
        <div className="pshell-toast up" role="status" aria-live="polite">
          <span className="levelup-star">⭐</span> Level up! You reached{" "}
          <strong>Level {myLevelUp.toLevel}</strong>
          {myLevelUp.hpGain > 0 ? ` (+${myLevelUp.hpGain} HP)` : ""}
        </div>
      )}

      {combat?.active && (
        <div className={isMyTurn ? "pshell-turn your" : "pshell-turn"} aria-live="polite">
          {isMyTurn
            ? "⚔️ It's your turn!"
            : `Round ${combat.round} · waiting for ${activeName}`}
        </div>
      )}

      <section className="pshell-body">
        {!mine && <p className="pshell-empty">Waiting for your character…</p>}

        {mine && tab === "stats" && (
          <div className="ptab">
            <div className="pstat-grid">
              <div className="pstat">
                <b>
                  {mine.currentHp}
                  <span>/{mine.maxHp}</span>
                </b>
                <em>Health</em>
              </div>
              <div className="pstat">
                <b>
                  {mine.defense}
                  {defenseBonus > 0 && <i className="delta"> +{defenseBonus}</i>}
                </b>
                <em>Defense</em>
              </div>
              <div className="pstat">
                <b>{mine.movement}</b>
                <em>Move</em>
              </div>
              <div className="pstat">
                <b>Lv {mine.level}</b>
                <em>Level</em>
              </div>
            </div>

            {attackBonus > 0 && (
              <p className="pgear-note">
                Equipped weapons grant <i className="delta">+{attackBonus}</i> to attack.
              </p>
            )}

            <h3 className="ptab-h">Attributes</h3>
            <div className="pattr-grid">
              {ATTRS.map((a) => (
                <div className="pattr" key={a}>
                  <b>{mine.attributes[a]}</b>
                  <em>{a}</em>
                </div>
              ))}
            </div>

            {myConditions && myConditions.length > 0 && (
              <>
                <h3 className="ptab-h">Conditions</h3>
                <ConditionBadges conditions={myConditions} />
              </>
            )}

            {showXpBar && xp && (
              <>
                <h3 className="ptab-h">Experience</h3>
                <div className="pxp-track">
                  <div
                    className="pxp-fill"
                    style={{ width: `${Math.round(xp.progress * 100)}%` }}
                  />
                </div>
                <p className="pmuted">
                  {xp.atMax
                    ? `Level ${xp.level} · max level`
                    : `Level ${xp.level} · ${xp.xpToNext} XP to level ${xp.level + 1}`}
                </p>
              </>
            )}
          </div>
        )}

        {mine && tab === "spells" && (
          <div className="ptab">
            <h3 className="ptab-h">Spells</h3>
            {spells.length === 0 ? (
              <p className="pshell-empty">No spells known. Check Combat for your techniques.</p>
            ) : (
              <ul className="pcard-list">
                {spells.map((a) => (
                  <li key={a.id} className="pcard">
                    <div className="pcard-top">
                      <strong>{a.name}</strong>
                      {a.slot && <span className="ptag">{a.slot}</span>}
                    </div>
                    {a.description && <p>{a.description}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {mine && tab === "items" && (
          <div className="ptab">
            <h3 className="ptab-h">Inventory</h3>
            {equippedItems.length === 0 ? (
              <p className="pshell-empty">Your pack is empty.</p>
            ) : (
              <ul className="pcard-list">
                {equippedItems.map((i) => {
                  const atk = sumMods(i.attackModifiers);
                  const def = sumMods(i.defenseModifiers);
                  return (
                    <li key={i.id} className="pcard">
                      <div className="pcard-top">
                        <strong>
                          {i.name}
                          {i.quantity > 1 && <span className="pmuted"> ×{i.quantity}</span>}
                        </strong>
                        {i.equipped && <span className="ptag on">equipped</span>}
                      </div>
                      {i.description && <p>{i.description}</p>}
                      <div className="pcard-mods">
                        {i.damage && <span className="pmod">{i.damage} dmg</span>}
                        {atk > 0 && <span className="pmod delta">+{atk} attack</span>}
                        {def > 0 && <span className="pmod delta">+{def} defense</span>}
                        {i.range && <span className="pmod">{i.range}</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {mine && tab === "move" && (
          <div className="ptab pmove">
            <h3 className="ptab-h">Movement</h3>
            {combat?.active && combat.map ? (
              <>
                <p className="pmuted center">
                  {isMyTurn
                    ? `Tap a glowing tile to move (up to ${mine.movement} tiles).`
                    : `Round ${combat.round} · waiting for ${activeName}.`}
                </p>
                <div className="pmap-wrap">
                  <MapGrid
                    gridW={combat.map.gridW}
                    gridH={combat.map.gridH}
                    terrain={combat.map.terrain}
                    tokens={combat.order
                      .filter((a) => a.position && !a.defeated)
                      .map((a) => ({
                        id: a.actorId,
                        label: a.name,
                        kind: a.kind,
                        position: a.position!,
                      }))}
                    highlight={isMyTurn ? combat.reachable ?? [] : []}
                    onCellClick={isMyTurn ? moveTo : undefined}
                    selfId={mine.id}
                  />
                </div>
                {moveNote && <p className="pmuted center">{moveNote}</p>}
              </>
            ) : sceneMap && mine.position ? (
              <>
                <p className="pmuted center">
                  Tap a glowing tile to move (up to {mine.movement} tiles).
                </p>
                <div className="pmap-wrap">
                  <MapGrid
                    gridW={sceneMap.gridW}
                    gridH={sceneMap.gridH}
                    terrain={sceneMap.terrain}
                    revealed={sceneMap.revealed}
                    tokens={exploreTokens}
                    highlight={exploreHighlight}
                    onCellClick={moveTo}
                    selfId={mine.id}
                  />
                </div>
                {moveNote && <p className="pmuted center">{moveNote}</p>}
              </>
            ) : (
              <>
                <p className="pmuted">Roam freely — up to {mine.movement} tiles.</p>
                <div className="pdpad">
                  {DIRS.map((d) => (
                    <button
                      key={d.key}
                      type="button"
                      className="pdpad-btn"
                      style={{ gridColumn: d.col, gridRow: d.row }}
                      onClick={() => moveDir(d.word)}
                      disabled={phase === null}
                      aria-label={`Move ${d.word}`}
                    >
                      {d.label}
                    </button>
                  ))}
                  <div className="pdpad-hub" style={{ gridColumn: 2, gridRow: 2 }}>
                    {mine.movement}
                  </div>
                </div>
                <p className="pmuted center">Tap a direction to move; the DM narrates the result.</p>
              </>
            )}
          </div>
        )}

        {mine && tab === "combat" && (
          <div className="ptab">
            {isMyTurn ? (
              <CombatActions
                sessionId={sessionId}
                me={mine}
                combat={combat!}
                onError={setTurnError}
              />
            ) : (
              <p className="pshell-empty">
                {combat?.active
                  ? `Round ${combat.round} · waiting for ${activeName}.`
                  : "No battle underway. Roll dice below or describe your action."}
              </p>
            )}

            {!combat?.active && supportActions.length > 0 && (
              <>
                <h3 className="ptab-h">Support</h3>
                <p className="pmuted">Use out of combat — heal up or raise a ward.</p>
                <ul className="pcard-list">
                  {supportActions.map((a) => (
                    <li key={a.id} className="pcard">
                      <div className="pcard-top">
                        <strong>{a.name}</strong>
                        <button
                          type="button"
                          className="psupport-use"
                          disabled={supportBusy === a.id}
                          onClick={() => void useSupport(a)}
                        >
                          {supportBusy === a.id ? "…" : "Use"}
                        </button>
                      </div>
                      {a.description && <p>{a.description}</p>}
                    </li>
                  ))}
                </ul>
                {supportNote && <p className="pmuted center">{supportNote}</p>}
              </>
            )}

            {techniques.length > 0 && (
              <>
                <h3 className="ptab-h">Techniques</h3>
                <ul className="pcard-list">
                  {techniques.map((a) => (
                    <li key={a.id} className="pcard">
                      <div className="pcard-top">
                        <strong>{a.name}</strong>
                        {a.slot && <span className="ptag">{a.slot}</span>}
                      </div>
                      {uiMode === "tactical" && a.description && <p>{a.description}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3 className="ptab-h">Dice</h3>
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
          </div>
        )}

        {mine && tab === "hero" && (
          <div className="ptab">
            <h3 className="ptab-h">{mine.name}</h3>
            <p className="pmuted">
              {mine.archetype} · Level {mine.level}
            </p>

            <div className="phero-mode">
              <span className="pmuted">Detail:</span>
              <button
                type="button"
                className={uiMode === "simple" ? "pchip on" : "pchip"}
                onClick={() => setUiMode("simple")}
              >
                Simple
              </button>
              <button
                type="button"
                className={uiMode === "tactical" ? "pchip on" : "pchip"}
                onClick={() => setUiMode("tactical")}
              >
                Tactical
              </button>
            </div>

            <label className="pdm-toggle">
              <input type="checkbox" checked={isDm} onChange={toggleDm} />
              Human-DM mode
            </label>

            {isDm && sessionId && <DMControls sessionId={sessionId} client={clientRef.current} />}

            {isDm && sessionId && characters.length > 0 && (
              <>
                <h3 className="ptab-h">Grant XP</h3>
                <ul className="pgrant">
                  {characters.map((c) => (
                    <li key={c.id}>
                      <span>
                        {c.name} <em>Lv {c.level}</em>
                      </span>
                      <span className="pgrant-actions">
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
              </>
            )}

            {notifications.length > 0 && (
              <>
                <h3 className="ptab-h">Recent</h3>
                <ul className="pnotes">
                  {notifications.slice(-4).map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </section>

      {/* Persistent DM chat + push-to-talk dock */}
      <div className="pshell-dock">
        {latestWhisper && (
          <p className="pshell-whisper" title="Private message from the DM">
            🔮 {latestWhisper}
          </p>
        )}
        {voiceNote && <p className="pshell-voicenote">{voiceNote}</p>}
        <div className="pshell-dock-row">
          <input
            value={utterance}
            onChange={(e) => setUtterance(e.target.value)}
            placeholder="Speak to the DM…"
            onKeyDown={(e) => e.key === "Enter" && sendUtterance()}
          />
          <button
            type="button"
            className={recording ? "pshell-ptt rec" : "pshell-ptt"}
            onPointerDown={startTalking}
            onPointerUp={stopTalking}
            onPointerLeave={() => recording && stopTalking()}
            aria-label="Hold to talk"
          >
            {recording ? "●" : "🎙"}
          </button>
          <button
            type="button"
            className="pshell-send"
            onClick={sendUtterance}
            disabled={phase === null}
          >
            Send
          </button>
        </div>
      </div>

      {/* Bottom tab bar */}
      <nav className="pshell-tabs" aria-label="Player sections">
        {TAB_ORDER.map((t) => {
          const { label, Icon } = TAB_META[t];
          const active = tab === t;
          return (
            <button
              key={t}
              type="button"
              className={active ? "pshell-tab active" : "pshell-tab"}
              onClick={() => setTab(t)}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={22} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </main>
  );
}
