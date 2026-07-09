# EpicWeaver — Character System (sheet, instance, creation & growth)

How a hero comes to exist, fights, survives, and returns. Companion to
[combat-and-turns.md](combat-and-turns.md); this doc owns the **character** half.

Guiding principle, same as combat: **build deep, reveal shallow.** The model is
always crunchy; the guided/family flow just curates what a player sees or decides.

---

## 1. Two things named "character"

A hero is split into a durable half and a per-session half — mirroring the proven
`creature_template` → `creature_instance` split.

| | Persistent **sheet** (`character`) | Per-session **instance** (`character_instance`) |
| --- | --- | --- |
| Scope | player + campaign (no `session_id`) | one row per `(session_id, character_id)` |
| Holds | name, archetype, attributes, skills, `maxHp`, `defense`, movement, abilities, inventory, level, XP | live `current_hp`, `max_hp`, `conditions`, `position`, `defeated` |
| Mutated by | character creation / leveling | **combat** |
| Lifetime | forever (the campaign roster) | the session |

**Why:** combat must never scar the sheet. `performAttack` writes the *instance*,
so a carefully-built hero is never damaged on paper. Within a session, injuries
carry across encounters (one instance per session, created idempotently); a **new**
session starts each hero at full HP (a fresh instance).

- Table + backfill: [infra/scripts/migrations/004_character_instance.sql](../infra/scripts/migrations/004_character_instance.sql)
- Persistence: `ensureCharacterInstance`, `listCharacterInstances`,
  `updateCharacterInstanceHp` in
  [apps/api/src/persistence/combat.ts](../apps/api/src/persistence/combat.ts)
- Combat reads live HP from the instance (overlaying the sheet) in
  `loadRoster` / `buildCombatView`; writes it in `performAttack`
  ([apps/api/src/orchestrator/combat-service.ts](../apps/api/src/orchestrator/combat-service.ts)).

---

## 2. The campaign roster & recruiting

Characters belong to a **campaign** (`character.campaign_id`). Reuse is
**campaign-scoped** (a "Realm" tier above campaigns is a parked future idea).

- `selectCharacter(...)` — creates a **new** hero from an archetype and spawns its
  per-session instance at full HP.
- `listRecruitableCharacters(sessionId)` — the campaign's existing heroes.
- `recruitCharacter({ sessionId, participantId, characterId })` — bring an existing
  hero into this session: control passes to the recruiting participant, the sheet is
  reused as-is, and a fresh instance spawns at full HP. Guarded so a hero can only be
  recruited within its own campaign.
- Routes: `GET /api/sessions/:id/characters/available`,
  `POST /api/sessions/:id/characters/recruit`.

All in [apps/api/src/orchestrator/session-service.ts](../apps/api/src/orchestrator/session-service.ts).

> Recruiting reassigns the character's `player_id` to the recruiting participant —
> one hero, one controller. The shared campaign roster means "whoever last played the
> hero controls it," which suits family play.

---

## 3. Ability scores — old-school 3–18

Abilities are the classic **3–18** range (AD&D-flavored). The rules never act on the
raw score — they act on its derived **modifier**:

```
abilityModifier(score) = floor((score - 10) / 2)   // 3 → -4, 10/11 → 0, 18 → +4
```

The score is the *deep truth*; the modifier is the *shallow* value combat/checks
consume. Everything (archetypes, rolled heroes, combat) speaks 3–18 today; combat
folds `abilityModifier(score)` into the hero's attack/damage/initiative.

Constants + helper: `MIN_ABILITY_SCORE`, `MAX_ABILITY_SCORE`, `abilityModifier` in
[packages/rules-engine/src/character-build.ts](../packages/rules-engine/src/character-build.ts).

### Rolling — a menu of classic methods
Generation offers a menu (data, not code — `ROLL_METHODS`), from grim to
larger-than-life:

| Method | Roll | Feel |
| --- | --- | --- |
| **Classic** | 3d6 straight down (no swapping) | grim, honest |
| **Standard** *(default)* | 4d6, drop the lowest, assign freely | the familiar one |
| **Heroic** | 4d6, reroll 1s, drop the lowest | beefier |
| **Legendary** | 2d6 + 6 → every score 8–18 | larger-than-life |

Every die is preserved for the reveal. Deterministic under `SeededRng`.

- `rollAttributeValue` / `rollAttributePool` — roll.
- `assignAttributes(rolls, order)` — manual (crunchy) pairing of rolls to attributes.
- `assignByPriority(rolls, priority)` — the automation layer: highest rolls flow to an
  archetype's stat priorities for a no-fiddle guided placement.

---

## 4. Ancestry — seven lineages

Ancestry adjusts the rolled scores and grants flavor/mechanical traits. Content, not
code — tune in seed content.

`applyAncestry(scores, modifiers)` adds per-attribute deltas and clamps to 3–18
([character-build.ts](../packages/rules-engine/src/character-build.ts)). Roster in
[packages/seed-content/ashes-of-old-watch/ancestries.json](../packages/seed-content/ashes-of-old-watch/ancestries.json),
exported as `ashesAncestries`.

| Ancestry | Adjustments | Notes |
| --- | --- | --- |
| **Human** | — | versatile; extra skill, no penalties |
| **High Elf** | +2 Int, −1 End · move 6 | arcane attunement, trance |
| **Wood Elf** | +2 Agi, −1 Mgt · move 7 | fleet, mask of the wild |
| **Dark Elf** | +1 Agi, +1 Int, −1 Pre · move 6 | darkvision, sun-sensitive, shadowcraft |
| **Dwarf** | +2 End, −1 Agi · move 4 | resilient, poison-resistant |
| **Hobbit** (Little Folk) | +2 Agi, −1 Mgt · small · move 4 | lucky, brave, nimble |
| **Pixie** | +2 Ins, +1 Agi, −2 Mgt, −1 End · small · move 5 | **flight**, glamour, frail |

Type: `Ancestry` in
[packages/shared-types/src/domain.ts](../packages/shared-types/src/domain.ts)
(`attributeModifiers` are simple per-attribute deltas; ±2 score points ≈ one
`abilityModifier` step).

---

## 5. Starter archetypes — seven

Attributes on the 3–18 scale; each carries two signature abilities and an equipped
weapon + light armor. Data in
[archetypes.json](../packages/seed-content/ashes-of-old-watch/archetypes.json)
(`ashesArchetypes`); client choice list in
[apps/web/src/lib/archetypes.ts](../apps/web/src/lib/archetypes.ts).

| Archetype | Role | Primary | Weapon | Signature |
| --- | --- | --- | --- | --- |
| **Guardian** | paladin-esque tank | Might 16 | Warded Blade 1d10+2 | Guardian's Vow, Shield Break |
| **Ember Adept** | fire mage | Int 18 | Ember Focus 1d8+2 | Ember Bolt, Cinder Burst |
| **Frost Adept** | cold mage | Int 18 | Rime Focus 1d8+2 | Frost Bolt, Rime Nova |
| **Ranger** | archer | Agi 16 | Yew Longbow 1d8+2 | Hunter's Mark, Twin Shot |
| **Shadow Scout** | stealth skirmisher | Agi 18 | Twin Daggers 1d6+2 | Ghost Step, Precision Strike |
| **Rogue** | flanking opportunist | Agi 18 | Rondel Dagger 1d6+2 | Backstab, Cunning Action |
| **Warden** | nature healer | Ins 16 | Warden's Stave 1d8+1 | Mend Wounds, Snaring Vines |

Scout vs Rogue: the **Scout** leans stealth (Ghost Step → Hidden); the **Rogue** leans
positioning (Backstab off a flanking ally + Cunning Action).

---

## 6. The guided creation flow (status)

"Crunchy first, then automate": the deep engine is built; the guided, curated,
step-by-step UI is the reveal layer. The `RulesProfile.characterBuild` dial
(`guided` | `manual`) picks how much a player decides.

| Step | Status | Where |
| --- | --- | --- |
| 1. Roll attributes (method menu, 3–18) | ✅ built | `character-build.ts` |
| Scale migration (archetypes + combat speak 3–18) | ✅ built | `archetypes.json`, `hero-attack.ts` |
| 2. Ancestry | ✅ model + content | `applyAncestry`, `ancestries.json` |
| — Archetype roster (7) | ✅ built | `archetypes.json` |
| 3. Spells / ability picks | ⬜ pending | *new concept — archetypes carry a fixed ability list today* |
| 4. Draft state machine + persistence | ⬜ pending | *server-side step-by-step draft → finalize into a character; wires archetype + roll method + attribute assignment + ancestry + picks; replaces the instant `selectCharacter` clone* |
| 5. Guided presentation / mobile UI | ⬜ pending | + list endpoints for archetypes/ancestries |

**Nurture (growth):** XP already accrues on `Character.experience`; leveling is a later
slice.

---

## 7. Combat's view of a hero (bridge)

For the full combat model see [combat-and-turns.md](combat-and-turns.md). In brief,
a hero's basic attack is the **deep `StatValue` model** (a list of typed modifiers),
resolved by `hero-attack.ts` + equipped gear:

```
attackBonus = [ Proficiency +3, <best ability modifier>, <equipped weapon item mods> ]
damage      = equipped weapon damage  ??  1d8 + max(1, best ability modifier)
defense     = sheet defense + equipped armor item mods
initiative  = d20 + abilityModifier(agility)
```

Expert presentation surfaces the whole breakdown in the combat log
(`Thor hits Ash Scout: d20 15 +3 Proficiency +2 Might +1 Warded Blade = 21 vs def 13 → 8 damage.`);
family/standard show just the outcome. Same simulation, curated reveal.
