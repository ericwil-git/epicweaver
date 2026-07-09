# EpicWeaver — Turn Play & Combat System

_Last updated: 2026-07-08 · Status: MVP combat slices 1–2 shipped_

This document describes how initiative, turns, and combat currently work end‑to‑end,
what is data‑driven vs. hardcoded today, and how the system is designed to evolve
(configurable balance, character abilities, items/armor, movement). It is meant to
be the single reference to check when tuning enemies or extending combat.

---

## 1. Design goals

- **The engine owns all math.** The `@epicweaver/rules-engine` package computes every
  die roll, check, attack, and initiative result. The narration layer (AI/mock model)
  only describes outcomes it is handed — it never decides mechanics.
- **Server is authoritative.** All combat state lives in PostgreSQL; clients render a
  view and send intents. Turn order is enforced server‑side.
- **Family‑first pacing.** Combat is turn‑based and button‑driven: on your turn you tap a
  foe to attack; enemies resolve automatically. One clear action per hero turn.
- **Voice‑forward.** Every combat line is logged and spoken aloud at the Table, in order.

---

## 2. Actors, stats, and dice

### Attributes (characters)
`might`, `agility`, `endurance`, `intellect`, `insight`, `presence` — old-school
**3–18** ability scores. The rules act on the derived **modifier**
`abilityModifier(score) = floor((score − 10) / 2)` (3 → −4, 10/11 → 0, 18 → +4), not
the raw score. Defined per archetype in
[packages/seed-content/ashes-of-old-watch/archetypes.json](packages/seed-content/ashes-of-old-watch/archetypes.json);
generation + the modifier live in
[packages/rules-engine/src/character-build.ts](packages/rules-engine/src/character-build.ts).
See [character-system.md](character-system.md) for creation, ancestry, and the roster.

Each character also has: `maxHp` / `currentHp`, `defense`, `movement`, `abilities[]`,
`inventory[]`, `level`, `skills{}`. **Live combat HP** is held on a per-session
`character_instance`, not the persistent sheet ([character-system.md §1](character-system.md)).

### Creatures
Creature **templates** (the "stat block") live in
[packages/seed-content/ashes-of-old-watch/creatures.json](packages/seed-content/ashes-of-old-watch/creatures.json)
and are seeded into the `creature_template` table per adventure. Each has:
`name`, `kind` (`npc` | `enemy` | `boss`), `baseHp`, `defense`, `movement`,
`attack { name, attackBonus, damage, range?, reach? }`, `abilities[]`, `tactics`.

At combat start, live **instances** are spawned into `creature_instance`
(`current_hp`, `conditions`, `position`, `defeated`).

### Dice ([packages/rules-engine/src/dice.ts](packages/rules-engine/src/dice.ts))
- `rollD20(rng, bias)` — d20 with optional **edge/hindrance** (advantage/disadvantage);
  reports `critical: "success" | "failure" | null` for natural 20 / natural 1.
- `rollDamage(rng, expr)` — parses expressions like `"1d8+4"`.
- `rollCriticalDamage(rng, expr)` — maximizes the base dice and adds a normal roll.
- `CryptoRng` — the production RNG (seedable RNG also available for tests).

---

## 3. Checks (skill/attribute tests, used outside combat)

[packages/rules-engine/src/checks.ts](packages/rules-engine/src/checks.ts):
`d20 + attribute + skill tier ≥ Difficulty Target` (meet‑or‑beat).

- **Difficulty targets** (`DIFFICULTY_TARGET` in shared-types):
  easy **8**, routine **11**, tough **14**, hard **17**, heroic **20**, legendary **24**.
- **Skill tiers:** untrained **+0**, trained **+2**, expert **+4**, master **+6**.
- Natural 20 → success (even if it misses the target); natural 1 → failure.

Checks power exploration actions ("I inspect the cache") via the turn loop; they are
not used by the button‑based combat attack path (which uses `resolveAttack`).

---

## 4. Turn play (initiative & turn walking)

Session phase during combat is `combat_turn`; it returns to `exploration_turn` when
combat ends. State is persisted in `combat_state` (`round`, `turn_order` JSONB,
`active_actor_id`, `active`).

### Starting combat
`startCombat()` ([apps/api/src/orchestrator/combat-service.ts](apps/api/src/orchestrator/combat-service.ts)):
1. Gather the party (all session characters) + up to `MAX_ENEMIES` (**3**) enemy templates
   for the adventure; spawn a `creature_instance` for each.
2. **Roll initiative** (`rollInitiative`, [packages/rules-engine/src/turn-state.ts](packages/rules-engine/src/turn-state.ts)):
   `d20 + Agility`, sorted high→low. Ties break by: higher Agility → **players before
   enemies** → stable actor‑id order.
3. Persist the turn order, set phase `combat_turn`, then hand the initiative to the
   first **living hero** (auto‑running any faster foes first).

> Creatures have no Agility attribute, so initiative uses a proxy of
> `round(movement / 2)`.

### Whose turn / advancing
`resolveTurnsUntilHero(cursor)` walks the initiative order from a cursor and:
- **Skips** any defeated actor.
- On a **creature**, auto‑resolves its attack (see §6) and continues.
- On a **living hero**, stops — that hero is now active (persisted + broadcast).
- Increments the **round** when the order wraps.

This is invoked after `startCombat`, after a hero attacks, and by the Table's **Next
Turn** button (which simply passes the current hero's turn).

**Key consequence:** the game always rests on a living hero's turn between actions.
If only one hero is alive, every round correctly returns to them (last hero standing),
and the surviving foes act in between — this is expected, not a bug.

### Ending combat
- **Victory** — all foes defeated (checked after a hero attack).
- **Defeat** — all heroes down (checked after each enemy attack).
- Either way `endCombat(line)` deactivates combat, returns the phase to
  `exploration_turn`, and broadcasts a closing line.

---

## 5. Attack resolution (the core combat math)

`resolveAttack(rng, input)` ([packages/rules-engine/src/combat.ts](packages/rules-engine/src/combat.ts)):

1. Effective defense = `targetDefense + cover bonus` (partial +2, heavy +5; heavy also
   imposes hindrance on the attacker).
2. Attack roll = `rollD20(bias) + attackBonus`.
3. **Hit** if natural 20 (critical, auto‑hit) OR `attackTotal ≥ effectiveDefense`,
   unless natural 1 (auto‑miss).
4. **Damage** on hit: normal `rollDamage`, or `rollCriticalDamage` on a crit.
5. Returns `{ hit, critical, damageRolled, targetHpBefore, targetHpAfter, targetDefeated }`.

`performAttack()` in the service then:
- Persists HP to the per-session **`character_instance.current_hp`** (heroes) or
  `creature_instance.current_hp` (foes) and the `defeated` flag — the persistent
  character sheet is never touched. Appends an `attack.resolved` game event.
- Broadcasts the combat line (spoken + logged) and a refreshed combat view. The line
  is **presentation-aware** (§8.5): family prose, standard outcome, or an expert roll
  breakdown; victory/defeat lines follow the same dial.

### Where the attack numbers come from today
- **Hero basic attack** is the deep `StatValue` model, derived in
  [apps/api/src/orchestrator/hero-attack.ts](apps/api/src/orchestrator/hero-attack.ts)
  + equipped gear:
  `attackBonus = [ Proficiency +3, abilityModifier(best of Mgt/Agi/Int), equipped weapon mods ]`;
  `damage = equipped weapon damage  ??  1d8 + max(1, that ability modifier)`;
  `defense = sheet defense + equipped armor mods`. Each contributes typed `Modifier`s,
  so expert presentation can show the whole breakdown.
- **Creature attack** — taken directly from the template's `attack { attackBonus, damage }`.

---

## 6. Enemy behavior (auto‑turns)

When initiative reaches a living creature, the server resolves its turn automatically:
- **Target selection:** the **most‑wounded living hero** (lowest current HP).
- Resolves one attack via `performAttack`, applies damage, and broadcasts the line.
- If that drops the last hero, combat ends in defeat.

There is no positioning yet, so "nearest hero" targeting and movement are deferred to
the token‑movement slice (§9). Enemy special abilities in the stat block are **not**
used yet — only the basic `attack`.

---

## 7. Player & Table experience

- **Player (phone):** on your turn, an **"Attack a foe"** panel lists living enemies with
  HP; tapping one resolves the attack and shows an instant **"💥 You hit X for N!"**
  banner. A **"⏳ Not your turn"** popup blocks out‑of‑turn free‑form actions (combat is
  button‑based). Your sheet HP decrements live as you take damage.
- **Table (shared screen):** a **turn‑order rail** (initiative, name, foe/hero, HP, active
  highlight), a **Combat log**, the party roster with inline connection dots, and
  **Start / Next Turn / End Combat** controls. Every combat line is **spoken in order**
  via a serialized speech queue.

### Realtime plumbing
- **Ephemeral broadcasts** (not replayed): `session.phase`, `turn.change`,
  `state.diff` (entity `combat` → full `CombatView`), `notification { kind: "combat" }`
  (the log/speech lines).
- **Durable game events** (event log, replayable): `combat.started`, `turn.advanced`,
  `attack.resolved`, `combat.ended`. The full combat view is also rebuilt into the
  session snapshot on join/resync.

Inspect a real fight:
```sh
docker exec epicweaver-postgres psql -U epicweaver -d epicweaver -c \
 "select seq,type,payload::text from game_event where session_id='<id>' \
  and type in ('combat.started','turn.advanced','attack.resolved','combat.ended') \
  order by seq;"
```

---

## 8. Configurability — current state and the "second pass"

The intent is that **nerfing/buffing enemies and tuning balance never requires code
changes.** Here is what is already data‑driven vs. still hardcoded, and the proposed
direction.

### Already data‑driven (edit JSON, reseed — no code) ✅
- **Creature stat blocks** — HP, defense, movement, attack bonus & damage dice, abilities,
  tactics, kind (enemy/boss) — in `creatures.json`.
- **Character archetypes** — attributes, HP, defense, movement, abilities — in
  `archetypes.json`.
- **Encounter composition** — which creatures/placements — in `encounter.json`.
- **Difficulty targets & skill tiers** — central constants (one edit point).

### Still hardcoded (should move to a "rules profile" / config) ⚠️
| Knob | Where | Proposed home |
| --- | --- | --- |
| `MAX_ENEMIES = 3` per fight | `combat-service.ts` | encounter/rules config |
| Hero basic‑attack formula (`3 + best attr`, `1d8+…`) | `basicHeroAttack` | derived from equipped weapon/ability (§9), with a config fallback |
| Creature initiative proxy `round(movement/2)` | `combat-service.ts` | optional `agility` field on the creature template |
| Enemy targeting = most‑wounded | `resolveTurnsUntilHero` | a `tactics`/targeting policy on the template |
| Global enemy scaling (nerf/buff dial) | _none_ | a per‑adventure/session **RulesProfile** (e.g. `enemyDamageMultiplier`, `enemyToHitMod`, `enemyHpMultiplier`) applied in `performAttack`/spawn |

**Recommended next step for tuning:** introduce a `RulesProfile` object (a small JSON,
selectable per campaign/session — e.g. "Story", "Standard", "Heroic") that the engine
reads for multipliers and caps. That gives you a single, safe dial to nerf/buff without
touching stat blocks or code, and lets a parent pick a difficulty for the table.

---

## 8.5 Architecture: one deep engine, two dials (family ↔ grognard)

EpicWeaver must serve **both** gentle family play **and** crunchy tabletop play
(XP, `+2 Dex`, `+1 ancestry`, `+3 magic dagger`). These are **not** two rule sets — they
are one deep engine with two independent dials on top. Guiding principle:
**build deep, reveal shallow.**

### The engine is always crunchy (deep model)
Every numeric stat is modeled as a list of **typed, sourced modifiers**, never a bare
number:

```
attackBonus = [
  { source: "base",        type: "proficiency", value: 3 },
  { source: "Dexterity",   type: "ability",     value: 2 },
  { source: "Elf",         type: "ancestry",    value: 1 },
  { source: "Magic Dagger",type: "item",        value: 3 },
]  →  total +9
```

A plain number is just a one-item `untyped` modifier, so **all existing numeric JSON
keeps working unchanged** — the same backward-compat trick as tier scaling (§8, §9).
Types: `Modifier` / `ModifierType` / `StatValue` in
[packages/shared-types/src/domain.ts](packages/shared-types/src/domain.ts); resolution
(`resolveStat`, `toModifiers`) in
[packages/rules-engine/src/modifiers.ts](packages/rules-engine/src/modifiers.ts).

### Two orthogonal dials on top (the `RulesProfile`)
| Dial | Field | Family | Standard / Expert |
| --- | --- | --- | --- |
| **1 — Presentation** (how much you SEE) | `presentation` | "You hit! 9 damage." | "1d20+9 (3 prof +2 Dex +1 Elf +3 dagger) vs 15" |
| **2a — Progression** (leveling trigger) | `progression` | milestone (auto at story beats) | XP thresholds |
| **2b — Character build** (how much you DECIDE) | `characterBuild` | guided (auto-assigned) | manual (pick ASI / feats) |
| Enemy tuning | `enemyScaling` | gentler (`×0.75` dmg, `−1` hit) | as authored |

Presentation is **pure UI** — the server computes the identical result; only the detail
surfaced differs. Nothing is removed in family mode; the full `+2 Dex / +1 race /
+3 dagger` breakdown always exists, family mode just displays the `+9` total.

### XP is always tracked
`Character.experience` accrues continuously regardless of mode. `progression: "milestone"`
reads the same XP but levels at narrative beats (and may hide the number);
`progression: "xp"` shows the bar and gates on the threshold. One field, two triggers —
you never lose XP.

### The AI DM is the obfuscator
Uniquely, the engine can know a foe is *Bloodied at 4 HP, Frightened (−2), flanked (+2)*
while, in family presentation, the **AI narrates it as prose** ("the brute is bleeding and
afraid — an easy target now"). Expert presentation can surface the same numbers. Same
simulation, two audiences.

Scaffolding for all of the above lives in `RulesProfile` (+ `FAMILY_RULES_PROFILE` /
`STANDARD_RULES_PROFILE` presets) in
[packages/shared-types/src/domain.ts](packages/shared-types/src/domain.ts). It is now
**wired** into combat: `resolveRulesProfile(sessionId)` (env `EPICWEAVER_RULES_PROFILE=
family|standard`, default standard) is threaded through `startCombat`/`attack`, and:
- **Presentation** drives the combat-line + victory/defeat verbosity
  (`formatAttackLine` / `formatOutcomeLine`), including the expert roll breakdown.
- **Enemy scaling** (`hpMultiplier`, `damageMultiplier`, `toHitModifier`, `maxEnemies`,
  optional `tier`) is applied to creatures only at spawn/attack.

Still on the roadmap for the dials: `progression` (XP vs milestone surfacing) and
`characterBuild` (guided vs manual creation) — see §9 and
[character-system.md](character-system.md).

---

## 9. How combat evolves (roadmap hooks)

The rules‑engine already contains tested building blocks that combat does **not** yet
use; wiring them in is the growth path. The **modifier foundation** (§8.5 —
`Modifier`/`StatValue`/`resolveStat`) is the spine everything below hangs off:

- **Rules profile & presentation** — `RulesProfile` (§8.5) is defined but not yet read by
  `combat-service.ts`. Wiring it means: apply `enemyScaling` at spawn/attack, honor
  `maxEnemies`, and make the combat-line/UI verbosity read `presentation`.
- **Character abilities** — archetypes list abilities (e.g. Ember Bolt "+6, 1d8+4 fire",
  Shield Break). These should become selectable attacks/actions that feed `resolveAttack`
  (replacing the generic `basicHeroAttack`), each contributing typed `Modifier`s.
- **Items & armor** — `inventory[]` exists but is inert. Armor contributes an `item`
  modifier to `defense`; weapons supply `item` modifiers to attack/damage; consumables
  become minor actions. This is where the hero attack stops being a formula and becomes a
  resolved `StatValue`.
- **Action economy** — `turn-state.ts` has `freshTurnState` + primary/minor/reaction/
  movement spending. Today a hero gets exactly one attack per turn (implicit). Next: real
  per‑turn budgets so a turn can be move + attack + minor.
- **Conditions** — `conditions.ts` models staggered/slowed/bleeding/prone/hidden/etc. with
  durations and tick damage. Attacks/abilities apply them as `status` modifiers; the turn
  walker should tick them each round.
- **Downing vs. death** — `downing.ts` models death saves. Today a hero at 0 HP is simply
  skipped; a proper down/stabilize/revive loop makes defeats less abrupt and family‑friendly.
- **Tokens & movement** — `movement.ts` + the `token`/`map_instance` tables + the `MapGrid`
  component enable grid positions, movement ranges, and **position‑aware** targeting
  (real "nearest foe", reach/range, cover from terrain). Encounter placements already
  carry start positions.
- **Encounter balance** — `balance.ts` computes a difficulty band from party vs. enemy
  stats; surface it to the DM and/or feed the `RulesProfile`.

---

## 10. Known simplifications (today)

- One attack per hero turn; no move/minor/reaction budget enforced.
- Heroes use a generic derived attack, not their listed abilities or weapons.
- Enemies use only their basic `attack`; special abilities/tactics text are cosmetic.
- Targeting is HP‑based, not position‑based (no map yet).
- A hero at 0 HP is "down" (skipped), with no death‑save/revive loop.
- `startCombat`/`endCombat` set the phase directly rather than walking the strict phase
  machine (a deliberate shortcut for the combat_turn/exploration_turn transition).

---

## 11. File map (quick reference)

| Concern | File |
| --- | --- |
| Attack math, cover, damage | [packages/rules-engine/src/combat.ts](packages/rules-engine/src/combat.ts) |
| Initiative, turn order, action economy | [packages/rules-engine/src/turn-state.ts](packages/rules-engine/src/turn-state.ts) |
| Dice / crit | [packages/rules-engine/src/dice.ts](packages/rules-engine/src/dice.ts) |
| Checks | [packages/rules-engine/src/checks.ts](packages/rules-engine/src/checks.ts) |
| Conditions / downing / movement / balance | `packages/rules-engine/src/{conditions,downing,movement,balance}.ts` |
| Combat orchestration (start/attack/advance/end) | [apps/api/src/orchestrator/combat-service.ts](apps/api/src/orchestrator/combat-service.ts) |
| Combat persistence | [apps/api/src/persistence/combat.ts](apps/api/src/persistence/combat.ts) |
| Combat routes | [apps/api/src/routes/combat.ts](apps/api/src/routes/combat.ts) |
| Creature/character/archetype content | `packages/seed-content/ashes-of-old-watch/*.json` |
| Table UI (rail, log, controls) | [apps/web/src/routes/Table.tsx](apps/web/src/routes/Table.tsx) |
| Player UI (attack panel, banners) | [apps/web/src/routes/Player.tsx](apps/web/src/routes/Player.tsx) |
| Client combat state | [apps/web/src/lib/state-store.ts](apps/web/src/lib/state-store.ts) |
| Speech (serialized combat TTS) | [apps/web/src/lib/audio.ts](apps/web/src/lib/audio.ts) |
