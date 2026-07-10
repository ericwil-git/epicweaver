import { useMemo, useState } from "react";
import type {
  AbilityDef,
  Character,
  CombatActionOutcome,
  CombatView,
  InventoryItem,
} from "@epicweaver/shared-types";
import { api, ApiClientError } from "../lib/api-client.js";
import { ConditionBadges } from "./ConditionBadges.js";

/**
 * The active hero's turn UI (§8.5, combat slice 2). Two paths, both feeding the
 * one generalized /combat/action endpoint:
 *
 *   • Quick attack — tap a foe to strike with your primary weapon.
 *   • Use… — pick a weapon / skill / spell first, then the target list swaps to
 *     foes (attacks) or the party (ally heals). Self-only actions resolve at
 *     once. Empty categories are hidden.
 *
 * "Build deep, reveal shallow": the tap-a-foe path stays one touch for family
 * play; the Use menu exposes the deeper options for tactical play.
 */

type TargetMode = "enemy" | "ally" | "self";

interface UsableAction {
  key: string;
  kind: "weapon" | "ability";
  /** Weapon item id or ability id; omitted for the default primary attack. */
  ref?: string;
  label: string;
  sub: string;
  target: TargetMode;
}

const isWeapon = (i: InventoryItem): boolean =>
  Boolean(i.equipped) && (Boolean(i.weaponSlot) || Boolean(i.damage));

const slotRank = (i: InventoryItem): number =>
  i.weaponSlot === "primary" ? 0 : i.weaponSlot === "secondary" ? 1 : 2;

function weaponActions(me: Character): UsableAction[] {
  return [...me.inventory.filter(isWeapon)]
    .sort((a, b) => slotRank(a) - slotRank(b))
    .map((w) => ({
      key: `weapon:${w.id}`,
      kind: "weapon" as const,
      ref: w.id,
      label: w.name,
      sub: [
        w.weaponSlot === "secondary" ? "Secondary" : "Primary",
        w.range,
        w.damage,
      ]
        .filter(Boolean)
        .join(" · "),
      target: "enemy" as const,
    }));
}

function effectSub(a: AbilityDef): string {
  const e = a.effect!;
  if (e.kind === "heal") {
    return e.target === "ally" ? `Heal ally ${e.amount ?? ""}`.trim() : `Heal ${e.amount ?? ""}`.trim();
  }
  if (e.kind === "buff") {
    const rounds = e.durationRounds ? ` · ${e.durationRounds} rounds` : "";
    return e.target === "enemy"
      ? `Afflict: ${e.condition ?? "staggered"}${rounds}`
      : `Ward: ${e.condition ?? "guarded"}${rounds}`;
  }
  const bonus = e.toHitBonus ? ` · +${e.toHitBonus} hit` : "";
  return `${e.amount ?? "Attack"}${bonus}`;
}

function abilityActions(me: Character, spells: boolean): UsableAction[] {
  return me.abilities
    .filter((a) => a.effect && (spells ? a.kind === "spell" : a.kind !== "spell"))
    .map((a) => ({
      key: `ability:${a.id}`,
      kind: "ability" as const,
      ref: a.id,
      label: a.name,
      sub: effectSub(a),
      target: a.effect!.target,
    }));
}

function resultText(o: CombatActionOutcome): string {
  if (o.kind === "debuff") {
    return `☠️ ${o.actionName} — ${o.targetName} is ${o.condition ?? "afflicted"}.`;
  }
  if (o.kind === "buff") {
    const self = o.targetName === o.actorName;
    return `🛡 ${o.actionName} — ${self ? "you are" : `${o.targetName} is`} ${o.condition ?? "warded"}.`;
  }
  if (o.kind === "heal") {
    if (!o.healed) return `${o.actionName} on ${o.targetName} — already at full health.`;
    return `✨ ${o.actionName} restores ${o.healed} HP to ${o.targetName}.`;
  }
  if (!o.hit) return `${o.actionName} missed ${o.targetName}.`;
  const crit = o.critical ? " (critical!)" : "";
  const fell = o.targetDefeated ? ` — ${o.targetName} falls!` : "";
  return `💥 ${o.actionName} hits ${o.targetName} for ${o.damage}${crit}!${fell}`;
}

/** The implicit "tap a foe" action: default primary weapon, no ref. */
const QUICK_ATTACK: UsableAction = {
  key: "quick",
  kind: "weapon",
  label: "Attack",
  sub: "Primary weapon",
  target: "enemy",
};

export function CombatActions({
  sessionId,
  me,
  combat,
  onError,
}: {
  sessionId: string | undefined;
  me: Character;
  combat: CombatView;
  onError: (message: string) => void;
}) {
  const [selected, setSelected] = useState<UsableAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CombatActionOutcome | null>(null);

  const weapons = useMemo(() => weaponActions(me), [me]);
  const skills = useMemo(() => abilityActions(me, false), [me]);
  const spells = useMemo(() => abilityActions(me, true), [me]);

  const foes = combat.order.filter((a) => a.kind === "creature" && !a.defeated);
  // Ally heals can target any party member — including a downed hero (revive)
  // and yourself.
  const party = combat.order.filter((a) => a.kind === "character");

  // Range gating: on this hero's turn the server lists which foes sit within
  // reach (melee = adjacent, ranged = across the grid). Out-of-reach foes stay
  // visible but can't be struck until you close the distance. Positionless
  // scenes (no list) leave every foe tappable — the classic one-touch flow.
  const myTurn = combat.activeActorId === me.id;
  const inReach = (foeId: string): boolean =>
    !myTurn || !combat.targetableIds || combat.targetableIds.includes(foeId);

  async function resolve(action: UsableAction, targetId?: string) {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const outcome = await api.useAction(sessionId, {
        attackerId: me.id,
        kind: action.kind,
        ref: action.ref,
        targetId,
      });
      setResult(outcome);
      setSelected(null);
    } catch (e) {
      onError(
        e instanceof ApiClientError ? e.message : "Couldn't act — try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function choose(action: UsableAction) {
    setResult(null);
    // Self-only actions need no target — fire immediately.
    if (action.target === "self") {
      void resolve(action);
      return;
    }
    setSelected(action);
  }

  // ---- Target-picker step (an action has been chosen) ----
  if (selected) {
    const targets = selected.target === "ally" ? party : foes;
    return (
      <section className="combat-actions targeting">
        <div className="ca-target-head">
          <button
            type="button"
            className="ca-back"
            onClick={() => setSelected(null)}
            disabled={busy}
          >
            ‹ Back
          </button>
          <h3>
            {selected.label} — {selected.target === "ally" ? "choose an ally" : "choose a target"}
          </h3>
        </div>
        <div className={selected.target === "ally" ? "foe-list ally-list" : "foe-list"}>
          {targets.map((t) => {
            const reachable = selected.target === "ally" || inReach(t.actorId);
            return (
              <button
                key={t.actorId}
                type="button"
                disabled={busy || !reachable}
                title={reachable ? undefined : "Out of range — move closer"}
                onClick={() => void resolve(selected, t.actorId)}
              >
                {selected.target === "ally" ? "➕" : "⚔️"} {t.name}
                {t.actorId === me.id ? " (you)" : ""}{" "}
                <span className="foe-hp">
                  {t.currentHp}/{t.maxHp}
                </span>
                {!reachable && <span className="foe-range">out of range</span>}
                <ConditionBadges conditions={t.conditions} compact />
              </button>
            );
          })}
          {targets.length === 0 && (
            <p className="hint">
              {selected.target === "ally" ? "No allies to aid." : "No foes remain."}
            </p>
          )}
        </div>
      </section>
    );
  }

  // ---- Default step: quick attack + the Use menu ----
  return (
    <section className="combat-actions">
      <div className="ca-quick">
        <h3>Attack a foe</h3>
        <div className="foe-list">
          {foes.map((foe) => {
            const reachable = inReach(foe.actorId);
            return (
              <button
                key={foe.actorId}
                type="button"
                disabled={busy || !reachable}
                title={reachable ? undefined : "Out of range — move closer"}
                onClick={() => void resolve(QUICK_ATTACK, foe.actorId)}
              >
                ⚔️ {foe.name}{" "}
                <span className="foe-hp">
                  {foe.currentHp}/{foe.maxHp}
                </span>
                {!reachable && <span className="foe-range">out of range</span>}
                <ConditionBadges conditions={foe.conditions} compact />
              </button>
            );
          })}
          {foes.length === 0 && <p className="hint">No foes remain.</p>}
        </div>
      </div>

      <div className="ca-use">
        <h3>Use…</h3>
        <ActionCategory title="Weapons" actions={weapons} busy={busy} onPick={choose} />
        <ActionCategory title="Skills" actions={skills} busy={busy} onPick={choose} />
        <ActionCategory title="Spells" actions={spells} busy={busy} onPick={choose} />
      </div>

      {result && <p className="hit-result">{resultText(result)}</p>}
    </section>
  );
}

function ActionCategory({
  title,
  actions,
  busy,
  onPick,
}: {
  title: string;
  actions: UsableAction[];
  busy: boolean;
  onPick: (a: UsableAction) => void;
}) {
  if (actions.length === 0) return null;
  return (
    <div className="ca-category">
      <h4>{title}</h4>
      <div className="ca-actions">
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            className="ca-action"
            disabled={busy}
            onClick={() => onPick(a)}
          >
            <span className="ca-action-name">{a.label}</span>
            <span className="ca-action-sub">{a.sub}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
