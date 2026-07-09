import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type {
  AbilityChoiceGroup,
  Ancestry,
  Archetype,
  AttributeBlock,
  AttributeName,
  Character,
  CharacterDraft,
  CharacterDraftStatus,
  CharacterOptionsResponse,
  DraftStep,
  RollMethod,
} from "@epicweaver/shared-types";
import { api, ApiClientError } from "../lib/api-client.js";
import { ARCHETYPES } from "../lib/archetypes.js";
import { Carousel } from "./Carousel.js";
import {
  AncestryEmblem,
  ArchetypeEmblem,
  ancestryAccent,
  archetypeAccent,
} from "./emblems.js";

const ATTR_NAMES: AttributeName[] = [
  "might",
  "agility",
  "endurance",
  "intellect",
  "insight",
  "presence",
];

const ATTR_ABBR: Record<AttributeName, string> = {
  might: "MGT",
  agility: "AGI",
  endurance: "END",
  intellect: "INT",
  insight: "INS",
  presence: "PRE",
};

/** Placeholder emblems have graduated to vector crests in ./emblems. */

const ARCH_BLURB = new Map(ARCHETYPES.map((a) => [a.key, a.blurb]));

function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}
function fmt(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}
function applyMods(
  scores: AttributeBlock,
  mods: Partial<Record<AttributeName, number>>,
): AttributeBlock {
  const out = {} as AttributeBlock;
  for (const attr of ATTR_NAMES) {
    out[attr] = Math.max(3, Math.min(18, (scores[attr] ?? 10) + (mods[attr] ?? 0)));
  }
  return out;
}

/** The visible step order — abilities is folded away in guided mode. */
function visibleSteps(mode: string): DraftStep[] {
  const steps: DraftStep[] = ["archetype", "attributes", "abilities", "ancestry", "name", "review"];
  return mode === "guided" ? steps.filter((s) => s !== "abilities") : steps;
}

const STEP_LABEL: Record<DraftStep, string> = {
  archetype: "Hero",
  attributes: "Scores",
  abilities: "Spells",
  ancestry: "Lineage",
  name: "Name",
  review: "Review",
};

export interface CharacterCreatorProps {
  sessionId: string;
  participantId: string;
  defaultName: string;
  onCreated: (character: Character) => void;
}

export function CharacterCreator({
  sessionId,
  participantId,
  defaultName,
  onCreated,
}: CharacterCreatorProps) {
  const [options, setOptions] = useState<CharacterOptionsResponse | null>(null);
  const [draft, setDraft] = useState<CharacterDraft | null>(null);
  const [status, setStatus] = useState<CharacterDraftStatus | null>(null);
  const [active, setActive] = useState<DraftStep>("archetype");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Working state for in-progress steps.
  const [rollMethodId, setRollMethodId] = useState("standard_4d6");
  const [assignSlots, setAssignSlots] = useState<(AttributeName | "")[]>([]);
  const [abilitySel, setAbilitySel] = useState<Record<string, string[]>>({});
  const [nameInput, setNameInput] = useState(defaultName);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [opts, started] = await Promise.all([
          api.characterOptions(sessionId),
          api.startDraft(sessionId, participantId),
        ]);
        if (cancelled) return;
        setOptions(opts);
        setDraft(started.draft);
        setStatus(started.status);
        setActive(started.status.step === "review" ? "review" : started.status.step);
        setRollMethodId(started.draft.data.rollMethodId ?? "standard_4d6");
        setAbilitySel(started.draft.data.abilitySelections ?? {});
        setNameInput(started.draft.data.name ?? defaultName);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiClientError ? err.message : "Could not start creation");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, participantId, defaultName]);

  const mode = draft?.mode ?? "manual";
  const steps = useMemo(() => visibleSteps(mode), [mode]);
  const archetype = useMemo(
    () => options?.archetypes.find((a) => a.key === draft?.data.archetypeKey),
    [options, draft?.data.archetypeKey],
  );
  const ancestry = useMemo(
    () => options?.ancestries.find((a) => a.key === draft?.data.ancestryKey),
    [options, draft?.data.ancestryKey],
  );

  async function patch(
    body: Parameters<typeof api.updateDraft>[2],
    advance: boolean,
  ) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateDraft(sessionId, participantId, body);
      setDraft(res.draft);
      setStatus(res.status);
      if (advance) setActive(res.status.step);
      return res;
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Something went wrong");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function chooseArchetype(a: Archetype) {
    setAssignSlots([]);
    await patch({ archetypeKey: a.key }, true);
  }

  async function rollAttributes() {
    const res = await patch({ rollMethodId, roll: true }, false);
    if (res && !res.draft.data.attributes) {
      // Manual mode leaves the pool unassigned — prep empty slots.
      setAssignSlots(Array(6).fill("") as (AttributeName | "")[]);
    }
  }

  async function submitAssignment() {
    if (assignSlots.some((s) => s === "")) return;
    await patch({ assignmentOrder: assignSlots as AttributeName[] }, true);
  }

  async function chooseAncestry(a: Ancestry) {
    await patch({ ancestryKey: a.key }, true);
  }

  function toggleAbility(group: AbilityChoiceGroup, optionId: string) {
    setAbilitySel((prev) => {
      const cur = prev[group.id] ?? [];
      if (cur.includes(optionId)) {
        return { ...prev, [group.id]: cur.filter((id) => id !== optionId) };
      }
      if (cur.length >= group.pick) return prev; // group full
      return { ...prev, [group.id]: [...cur, optionId] };
    });
  }

  const abilitiesComplete = (archetype?.abilityChoices ?? []).every(
    (g) => (abilitySel[g.id]?.length ?? 0) === g.pick,
  );

  async function submitAbilities() {
    await patch({ abilitySelections: abilitySel }, true);
  }

  async function submitName() {
    if (!nameInput.trim()) return;
    await patch({ name: nameInput.trim() }, true);
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const character = await api.finalizeDraft(sessionId, participantId, nameInput.trim());
      onCreated(character);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not create hero");
      setBusy(false);
    }
  }

  if (!options || !draft || !status) {
    return (
      <section className="panel creator">
        <p className="hint">{error ?? "Summoning the forge…"}</p>
        {error && <p className="error">{error}</p>}
      </section>
    );
  }

  const reachedIndex = steps.indexOf(status.step === "review" ? "review" : status.step);

  return (
    <section className="panel creator">
      <StepBar
        steps={steps}
        active={active}
        reachedIndex={reachedIndex}
        onJump={(s) => setActive(s)}
      />

      {active === "archetype" && (
        <div className="step">
          <h2>Choose your hero</h2>
          <Carousel
            label="Archetypes"
            items={options.archetypes}
            keyOf={(a) => a.key}
            selectedKey={draft.data.archetypeKey}
            onSelect={(a) => void chooseArchetype(a)}
            renderCard={(a) => <ArchetypeCard archetype={a} />}
          />
          <p className="hint">Tap a hero to choose. Swipe or use ‹ › to browse.</p>
        </div>
      )}

      {active === "attributes" && (
        <div className="step">
          <h2>Roll your scores</h2>
          <div className="roll-controls">
            <select
              value={rollMethodId}
              onChange={(e) => setRollMethodId(e.target.value)}
              disabled={busy}
            >
              {options.rollMethods.map((m: RollMethod) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => void rollAttributes()} disabled={busy}>
              {draft.data.pool ? "Reroll" : "Roll"}
            </button>
          </div>
          {options.rollMethods.find((m) => m.id === rollMethodId)?.description && (
            <p className="hint">
              {options.rollMethods.find((m) => m.id === rollMethodId)!.description}
            </p>
          )}

          {draft.data.pool && (
            <div className="dice-reveal">
              {draft.data.pool.map((r, i) => (
                <span key={i} className="die-chip">
                  {r.total}
                </span>
              ))}
            </div>
          )}

          {draft.data.pool && !draft.data.attributes && (
            <ManualAssign
              pool={draft.data.pool.map((r) => r.total)}
              slots={assignSlots}
              onChange={setAssignSlots}
            />
          )}

          {draft.data.attributes && <AttributeGrid scores={draft.data.attributes} />}

          {draft.data.attributes ? (
            <button type="button" onClick={() => setActive(status.step)} disabled={busy}>
              Continue
            </button>
          ) : draft.data.pool ? (
            <button
              type="button"
              onClick={() => void submitAssignment()}
              disabled={busy || assignSlots.some((s) => s === "")}
            >
              Assign & continue
            </button>
          ) : null}
        </div>
      )}

      {active === "abilities" && archetype && (
        <div className="step">
          <h2>Choose spells & techniques</h2>
          {(archetype.abilityChoices ?? []).map((group) => (
            <div key={group.id} className="ability-group">
              <div className="group-head">
                <strong>{group.label}</strong>
                <span className="pill">
                  {(abilitySel[group.id]?.length ?? 0)}/{group.pick}
                </span>
              </div>
              <div className="ability-cards">
                {group.options.map((opt) => {
                  const chosen = abilitySel[group.id]?.includes(opt.id) ?? false;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`ability-card${chosen ? " chosen" : ""}`}
                      onClick={() => toggleAbility(group, opt.id)}
                    >
                      <strong>{opt.name}</strong>
                      <span>{opt.description}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => void submitAbilities()}
            disabled={busy || !abilitiesComplete}
          >
            Continue
          </button>
        </div>
      )}

      {active === "ancestry" && (
        <div className="step">
          <h2>Choose your lineage</h2>
          <Carousel
            label="Ancestries"
            items={options.ancestries}
            keyOf={(a) => a.key}
            selectedKey={draft.data.ancestryKey}
            onSelect={(a) => void chooseAncestry(a)}
            renderCard={(a) => <AncestryCard ancestry={a} />}
          />
          <p className="hint">Lineage adjusts your scores and grants traits.</p>
        </div>
      )}

      {active === "name" && (
        <div className="step">
          <h2>Name your hero</h2>
          <input
            className="name-input"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            maxLength={40}
            placeholder="A name for the ages"
          />
          <button type="button" onClick={() => void submitName()} disabled={busy || !nameInput.trim()}>
            Continue
          </button>
        </div>
      )}

      {active === "review" && (
        <ReviewStep
          archetype={archetype}
          ancestry={ancestry}
          assigned={draft.data.attributes}
          abilitySel={abilitySel}
          name={nameInput}
          busy={busy}
          onCreate={() => void create()}
        />
      )}

      {error && <p className="error">{error}</p>}
    </section>
  );
}

// --- Sub-components ---------------------------------------------------------

function StepBar({
  steps,
  active,
  reachedIndex,
  onJump,
}: {
  steps: DraftStep[];
  active: DraftStep;
  reachedIndex: number;
  onJump: (s: DraftStep) => void;
}) {
  return (
    <ol className="step-bar">
      {steps.map((s, i) => {
        const reachable = i <= reachedIndex;
        return (
          <li key={s} className={`step-pip${s === active ? " active" : ""}${reachable ? " done" : ""}`}>
            <button type="button" disabled={!reachable} onClick={() => onJump(s)}>
              <span className="num">{i + 1}</span>
              <span className="lbl">{STEP_LABEL[s]}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function ArchetypeCard({ archetype }: { archetype: Archetype }) {
  return (
    <div className="choice-card" style={{ "--crest": archetypeAccent(archetype.key) } as CSSProperties}>
      <div className="emblem art">
        <ArchetypeEmblem k={archetype.key} />
      </div>
      <strong className="choice-name">{archetype.name}</strong>
      <span className="choice-blurb">{ARCH_BLURB.get(archetype.key) ?? ""}</span>
      <div className="stat-chips">
        <span className="chip">HP {archetype.maxHp}</span>
        <span className="chip">DEF {archetype.defense}</span>
        <span className="chip">MOV {archetype.movement}</span>
      </div>
      <span className="signature">{archetype.abilities.map((a) => a.name).join(" · ")}</span>
    </div>
  );
}

function AncestryCard({ ancestry }: { ancestry: Ancestry }) {
  const mods = Object.entries(ancestry.attributeModifiers) as [AttributeName, number][];
  return (
    <div className="choice-card" style={{ "--crest": ancestryAccent(ancestry.key) } as CSSProperties}>
      <div className="emblem art">
        <AncestryEmblem k={ancestry.key} />
      </div>
      <strong className="choice-name">{ancestry.name}</strong>
      <span className="choice-blurb">{ancestry.description}</span>
      <div className="stat-chips">
        {mods.length === 0 && <span className="chip">Versatile</span>}
        {mods.map(([attr, v]) => (
          <span key={attr} className={`chip ${v >= 0 ? "up" : "down"}`}>
            {fmt(v)} {ATTR_ABBR[attr]}
          </span>
        ))}
      </div>
      {ancestry.traits[0] && <span className="signature">{ancestry.traits[0]}</span>}
    </div>
  );
}

function AttributeGrid({ scores }: { scores: AttributeBlock }) {
  return (
    <div className="attr-grid">
      {ATTR_NAMES.map((attr) => (
        <div key={attr} className="attr-cell">
          <span className="attr-name">{ATTR_ABBR[attr]}</span>
          <span className="attr-score">{scores[attr]}</span>
          <span className="attr-mod">{fmt(abilityModifier(scores[attr]))}</span>
        </div>
      ))}
    </div>
  );
}

function ManualAssign({
  pool,
  slots,
  onChange,
}: {
  pool: number[];
  slots: (AttributeName | "")[];
  onChange: (next: (AttributeName | "")[]) => void;
}) {
  const used = new Set(slots.filter(Boolean));
  return (
    <div className="assign">
      <p className="hint">Assign each roll to an attribute.</p>
      {pool.map((value, i) => (
        <div key={i} className="assign-row">
          <span className="die-chip small">{value}</span>
          <select
            value={slots[i] ?? ""}
            onChange={(e) => {
              const next = [...slots];
              next[i] = e.target.value as AttributeName | "";
              onChange(next);
            }}
          >
            <option value="">—</option>
            {ATTR_NAMES.map((attr) => (
              <option key={attr} value={attr} disabled={used.has(attr) && slots[i] !== attr}>
                {ATTR_ABBR[attr]}
              </option>
            ))}
          </select>
        </div>
      ))}
    </div>
  );
}

function ReviewStep({
  archetype,
  ancestry,
  assigned,
  abilitySel,
  name,
  busy,
  onCreate,
}: {
  archetype?: Archetype;
  ancestry?: Ancestry;
  assigned?: AttributeBlock;
  abilitySel: Record<string, string[]>;
  name: string;
  busy: boolean;
  onCreate: () => void;
}) {
  const finalScores =
    assigned && ancestry ? applyMods(assigned, ancestry.attributeModifiers) : assigned;

  const chosenAbilities: string[] = [];
  if (archetype) {
    for (const a of archetype.abilities) chosenAbilities.push(a.name);
    for (const g of archetype.abilityChoices ?? []) {
      const ids = abilitySel[g.id] ?? g.options.slice(0, g.pick).map((o) => o.id);
      for (const o of g.options) if (ids.includes(o.id)) chosenAbilities.push(o.name);
    }
  }

  return (
    <div className="step review">
      <h2>Meet {name || "your hero"}</h2>
      <div className="review-head">
        <span className="emblem art lg">
          <ArchetypeEmblem k={archetype?.key} />
        </span>
        <div>
          <strong>{archetype?.name}</strong>
          <span className="review-lineage">
            <span className="emblem art sm">
              <AncestryEmblem k={ancestry?.key} />
            </span>
            {ancestry?.name}
          </span>
        </div>
      </div>
      {finalScores && <AttributeGrid scores={finalScores} />}
      {chosenAbilities.length > 0 && (
        <p className="signature center">{chosenAbilities.join(" · ")}</p>
      )}
      <button type="button" onClick={onCreate} disabled={busy}>
        {busy ? "Forging…" : "Create hero"}
      </button>
    </div>
  );
}
