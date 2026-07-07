# AI Dungeon Master Family RPG Platform — Consolidated MVP Implementation Plan

**Status:** Consolidated working specification  
**Date:** 2026-07-07  
**Source basis:** Consolidates the original *AI Dungeon Master Family RPG Platform — Design Brief* and the newer *AI Dungeon Master Platform — Design Addendum*. Where the two conflict, the addendum is authoritative.  
**Purpose:** This document is intended to be handed to a frontier coding/design model, product architect, or engineering team to begin planning and building the platform.

---

## 0. How to Use This Document

This is the single build-oriented specification for an Azure-hosted, web-based, AI-powered fantasy tabletop RPG platform for family and small-group play.

It contains:

1. Product vision and constraints.
2. MVP vertical slice.
3. User experience model.
4. Platform architecture.
5. Voice-first turn loop.
6. Deterministic rules-engine design.
7. Realtime event contracts.
8. Engine ↔ LLM contracts.
9. MVP database schema.
10. Seed adventure content.
11. Implementation phases.
12. Test plan and acceptance criteria.
13. A final handoff prompt for an implementation model.

The most important instruction for a builder is this:

> **Build the first playable family session before building a generic adventure platform.**  
> The MVP is not “infinite AI D&D.” The MVP is a working, voice-first, rules-safe, family-friendly tactical RPG session using one original seed adventure: **Ashes of the Old Watch**.

---

## 1. Executive Summary

The platform is a web-based, Azure-hosted fantasy tabletop role-playing experience where an AI acts as the Dungeon Master / Game Master for a household or small group.

The ideal play pattern:

- A central iPad, laptop, or TV display acts as the public game table.
- Each player uses an iPhone as a private terminal.
- Players speak naturally using push-to-talk.
- The AI Game Master narrates through the shared display audio.
- A deterministic rules engine resolves all dice, HP, movement, initiative, conditions, and tactical state.
- The LLM interprets player intent and narrates confirmed results, but does **not** compute mechanics.
- Campaign state persists across sessions.
- The parent/organizer may play as a character while retaining the ability to toggle into Human-DM mode to approve, override, correct, or soften the AI.

The product should feel like a deep fantasy tabletop RPG with tactical combat and lore-rich storytelling, while remaining configurable for family play, teen fantasy, classic heroic fantasy, dark fantasy, or macabre adult campaigns.

For MVP, the default tone is **Family Adventure**: heroic, exciting, lightly scary, low gore, and safe for a 9-year-old comfortable with fantasy/anime-style action.

---

## 2. Core Product Vision

Create a multi-device AI-powered tabletop RPG platform:

- The TV or iPad is the shared public table display.
- Each player uses an iPhone as a private game terminal.
- The AI Game Master uses speech, text, maps, and persisted state to run the adventure.
- Players can speak, roll dice, manage characters, move tokens, receive private clues, and interact with the world.
- The system supports both pre-authored adventures and AI-assisted improvisation.
- The system supports persistent campaign state, session recap, and resume.

Aspirational product statement:

> A fantasy tabletop RPG engine where an AI Game Master runs rich, tactical, voice-driven adventures on a shared TV display while players use phones as character sheets, dice rollers, voice terminals, and private information channels.

---

## 3. Design Principles

### 3.1 Fun Before Generality

The first version should optimize for a delightful family table session, not for a generalized marketplace or world-generation engine.

### 3.2 Voice-First, Text-Friendly

Voice is an MVP requirement. Text input remains available as prototyping scaffolding, fallback, and accessibility support.

### 3.3 The Rules Engine Is Authoritative

The LLM never computes dice, HP, damage, movement, initiative, conditions, death saves, or state deltas. It proposes intent and narrates confirmed results.

### 3.4 The LLM Is a Narrator, Interpreter, and Improviser

The LLM may:

- Interpret natural language player actions.
- Ask clarifying questions.
- Narrate scenes.
- Perform NPC dialogue.
- Suggest pacing.
- Propose tool calls to the engine.
- Improvise within explicit boundaries.

The LLM may not:

- Secretly change stats.
- Invent unapproved damage or rolls.
- Reveal hidden facts on the public display.
- Override safety settings.
- Mutate authoritative state directly.

### 3.5 Template → Instance Split

Authored definitions stay pristine; runtime instances carry mutable state.

Examples:

- `CreatureTemplate` defines an Ash Scout.
- `CreatureInstance` tracks this specific Ash Scout’s current HP, conditions, position, and defeated state.
- `MapTemplate` defines the authored map.
- `MapInstance` tracks fog of war, revealed areas, and current tokens.

### 3.6 Family-Safe by Default

Family mode is the default. Darker modes may exist, but family mode must be easy to enable and must override generation, narration, consequence, and safety behavior.

### 3.7 Private Display Means Private

The central screen is public. It must never show:

- Hidden enemy stats.
- Secret doors before discovery.
- Unrevealed plot secrets.
- DM-only notes.
- Private player messages.
- Hidden facts from the runtime DM packet.

### 3.8 Reproducibility and Auditability

Every roll and state-changing event is persisted. The table should be able to see or review what happened.

### 3.9 Build the Golden Path First

The first playable version should prove:

- Join.
- Character select.
- Voice utterance.
- Skill check.
- Combat turn.
- AI narration.
- Private clue.
- Recap.
- Save/resume.

---

## 4. IP and Content Posture

The platform should be designed carefully around intellectual property.

The owner may personally use physical Advanced Dungeons & Dragons books, private notes, homebrew rules, and private references for family gameplay. However, the platform itself should not ship with copied proprietary rulebook text, protected settings, named characters, proprietary monster stat blocks, proprietary spell descriptions, or copyrighted commercial RPG text unless properly licensed.

Default content should be original.

Allowed/default concepts:

- Generic fantasy worlds.
- Warriors, guardians, scouts, adepts, wardens, scholars, duelists.
- Monsters, ruins, castles, dungeons, dragons, maps, treasure, factions, magic.
- d20-style resolution.
- Tactical grid combat.
- Collaborative storytelling.

Avoid shipping:

- Proprietary D&D class descriptions.
- Proprietary spell text.
- Named protected campaign settings.
- Protected monsters/stat blocks.
- Directly copied AD&D/D&D rules text.

Design distinction:

| Use case | Treatment |
|---|---|
| Private family gameplay with user-owned materials | May support user-entered notes/references. |
| Redistributable product defaults | Must be original or properly licensed. |
| Future commercial use | Avoid proprietary embedded content unless licensed. |

The included default ruleset and starter adventure are original fantasy content designed to evoke familiar tabletop play without copying protected material.

---

## 5. Target Users

### 5.1 Family Game Organizer / Parent

The organizer wants to create and run fantasy adventures with family members without spending hours preparing every rule, encounter, map, NPC, and plotline.

Needs:

- Create or configure adventures.
- Set age/tone/safety level.
- Start a session quickly.
- Review or adjust AI-generated content.
- Override the AI when needed.
- Play as a character while retaining parent/DM control.
- Keep the session fun and moving.

### 5.2 Child / Teen / Family Player

The player wants to explore, fight monsters, solve mysteries, role-play, collect items, and level up.

Needs:

- Simple mobile character sheet.
- Clear action options.
- Fun voice interaction.
- Dice rolling.
- Private messages from the AI Game Master.
- Easy combat choices.
- Visual feedback on the shared screen.
- Age-appropriate danger and stakes.

### 5.3 Adult Group Member

Adult players may want richer tactics, darker stories, complex character builds, and stronger consequences.

Needs:

- Deeper tactical combat.
- More advanced character options.
- More intense tone when enabled.
- Less simplified narration.
- More strategic resource management.

Adult-mode depth is post-MVP. MVP prioritizes the family table.

---

## 6. Key Decisions Log

| # | Decision | Rationale |
|---|---|---|
| D1 | **Deployment: private-hosted, portable.** One household’s own Azure-hosted instance, playable anywhere. | Devices hub through the cloud realtime service; hotel Wi-Fi isolation does not matter. Trade-off: internet required. |
| D2 | **Voice is an MVP requirement.** Text input is fallback/prototyping support. | Voice interaction is central to the desired table experience. |
| D3 | **Rules engine is authoritative over mechanics.** | Fairness, reproducibility, no rules-lawyering, and clean LLM boundaries. |
| D4 | **Template → instance split.** | Wounded monsters, fog of war, NPC state, and persistent objects must survive across scenes. |
| D5 | **Push-to-talk on each iPhone for MVP.** | Gives clean speaker/player attribution without speaker diarization. |
| D6 | **Narration audio egresses from the central device only.** | Single shared table audio source; phones are private terminals. |
| D7 | **Role is a per-session toggle.** | A parent/player can flip between Player and Human-DM mode mid-session. |
| D8 | **Full authoring happens on laptop/workstation.** | Heavy campaign/adventure editing is pre-session; mobile DM controls are lightweight. |
| D9 | **MVP notifications are in-app.** | iOS Web Push via home-screen PWA can be post-MVP. MVP uses foreground in-session cues. |
| D10 | **Build one playable seed adventure first.** | A single excellent family session is more valuable than a generic but shallow generator. |
| D11 | **Orchestrator validates all model-proposed actions.** | The model proposes tool calls; the orchestrator validates; the engine executes. |
| D12 | **Add AI correction/rewind as a first-class capability.** | Family trust requires “undo,” “soften,” and “the AI misunderstood” controls. |

---

## 7. MVP Vertical Slice

### 7.1 MVP Definition

The MVP is a working family-table session of **Ashes of the Old Watch**, playable from start to recap.

The MVP proves:

1. Admin starts a session.
2. Shared table shows join room code / QR code.
3. Players join from iPhones.
4. Players select from four starter archetypes.
5. The AI DM narrates the opening.
6. Players use push-to-talk or typed fallback.
7. The system interprets an exploration action.
8. The engine requests and resolves a skill check.
9. The AI narrates the confirmed result.
10. The map updates on the shared display.
11. Combat starts.
12. Initiative, movement, cover, attack, damage, and turn order work.
13. A private clue/whisper can be routed to one player.
14. A parent can toggle Human-DM mode to approve/override/correct.
15. The session can be paused, resumed, and summarized.

### 7.2 MVP Non-Goals

Do **not** build these first:

- Generic infinite campaign generator.
- Full character progression tree.
- Full inventory/crafting economy.
- Open-table always-on listening.
- Speaker diarization.
- AI-generated art pipeline.
- AI-generated battle-map pipeline.
- Commercial multi-household hosting.
- Native iOS app.
- App Store push notifications.
- Full AD&D/D&D rules compatibility.
- Large rulebook upload/RAG system.
- Complex adult-mode horror systems.

### 7.3 MVP Golden Path

1. Parent opens `/admin`.
2. Parent selects **Ashes of the Old Watch**.
3. Parent clicks **Start Session**.
4. Central device opens `/table/:sessionId` and displays room code/QR.
5. Players scan QR and open `/join`.
6. Each player enters nickname and selects a starter archetype.
7. Table display transitions to the opening scene: Greenhollow / Ashen Reach.
8. AI DM narrates the villager plea.
9. First player presses PTT and says what they do.
10. STT transcript appears for correction if needed.
11. Intent parser produces structured intent.
12. Engine requests a check if needed.
13. Player rolls digital or enters physical die value.
14. Engine resolves result.
15. AI narrates result.
16. Party reaches the Broken Watchtower map.
17. Combat begins with Ash Scouts and Ember-touched Brute.
18. Engine runs initiative and legal actions.
19. Players move, attack, use cover, and receive prompts.
20. Hollow Warden twist can be discovered.
21. Session ends with one of the possible endings.
22. Recap writer produces session summary and next hook.
23. State is persisted and resumable.

---

## 8. Surfaces and Roles

Role is bound to a **session connection** (`ParticipantSession.role`), not to a physical device.

| Surface | Device | Role | When |
|---|---|---|---|
| **Table display + narration audio** | iPad / laptop → TV | Public game board only; never shows secrets | In-session |
| **Player terminal** | iPhone | Character sheet, dice, actions, private info, PTT | In-session |
| **Mobile DM mode** | Same iPhone, toggled | Approve/override AI, reveal, whisper, adjust difficulty, undo/soften | In-session |
| **Authoring studio** | Laptop / workstation | Full campaign/adventure/bible/map creation | Pre-session |

### 8.1 Shared Table Display

The shared display should show:

- Current scene title.
- Scene description.
- AI narration text.
- Optional ambience/scene art placeholder.
- Tactical map grid.
- Public player tokens.
- Visible enemy/NPC tokens.
- Initiative order.
- Public dice results.
- Combat state.
- Party objective.
- Visible environmental details.
- Revealed clues.
- Session recap.

It must not show:

- Private player notes.
- Hidden enemy stats.
- Secret doors before discovery.
- Unrevealed plot secrets.
- DM-only facts.
- Private AI messages.

### 8.2 Player Phone Terminal

Features:

- Join via QR/room code.
- Select or create character.
- View character sheet.
- Track HP, defense, resources, conditions, inventory.
- View abilities and simple tactical choices.
- Push-to-talk to the AI DM.
- Typed fallback input.
- Roll digital dice.
- Enter physical dice values.
- Respond to roll prompts.
- Choose combat actions.
- Move token when permitted.
- Receive private clues/whispers.
- Receive in-app notifications.
- Toggle into Human-DM mode if authorized.

### 8.3 Mobile Human-DM Controls

Human-DM mode should include:

- Approve proposed outcome.
- Override damage or consequence.
- Veto result.
- Ask AI to soften narration.
- Ask AI to clarify player choices.
- Reveal clue.
- Whisper to a player.
- Adjust difficulty knob.
- Undo last event.
- Pause session.
- Resume session.

### 8.4 Authoring Studio

MVP may use a minimal authoring studio. Full authoring is post-MVP.

MVP admin features:

- Create campaign.
- Select seed adventure.
- Start session.
- View session log.
- Pause/resume.
- Edit safety mode.
- End session and generate recap.

Post-MVP authoring features:

- AI-assisted adventure creation.
- Adventure bible editor.
- Story spine editor.
- Map editor.
- Encounter builder.
- Creature/item/ability templates.
- Private house rule upload.
- Campaign memory search.

---

## 9. User Experience Modes

### 9.1 Tone Modes

| Mode | Description |
|---|---|
| Family Adventure | Heroic, exciting, lightly scary, low gore. Default. |
| Teen Fantasy | More danger, emotional stakes, anime-style action, some fantasy violence. |
| Classic Heroic Fantasy | Balanced danger, dramatic villains, tactical adventure. |
| Dark Fantasy | Bleak choices, horror elements, stronger violence. |
| Macabre Adult | Grim atmosphere, mature horror, disturbing themes, higher consequences. |

### 9.2 Safety Controls

Settings:

- Violence intensity.
- Gore detail.
- Horror intensity.
- Romance/sexual content disabled by default.
- Profanity level.
- Player-vs-player allowed/disabled.
- Character death rules.
- Fear/phobia exclusions.
- Session length.
- Difficulty.
- Moral complexity.

Family Mode defaults:

```json
{
  "tone": "family_adventure",
  "gore": "low",
  "horror": "low",
  "profanity": "none",
  "romance": "disabled",
  "pvp": "disabled",
  "characterDeath": "always_stabilize",
  "defeatedFoes": "collapse_into_ash_or_flee"
}
```

### 9.3 Complexity Modes

Add a table-facing complexity layer separate from the actual engine.

| Mode | Player Experience | Engine Behavior |
|---|---|---|
| Simple | Few choices, plain language prompts, hidden math | Full engine but simplified UI |
| Tactical | Cover, range, movement, abilities, conditions shown | Full MVP rules |
| Advanced | Resource management, harder consequences, builds | Post-MVP |

MVP should support **Simple** and **Tactical** UI modes over the same underlying engine.

Example Simple prompt:

> Thorn, you can run to cover, attack the scout, help Mira, or inspect the glowing cache. What do you do?

Example Tactical prompt:

> Thorn, you have 5 movement, one Primary, one Minor, and one Reaction. You can reach the fallen pillar for partial cover and attack Ash Scout 1 at range 4.

---

## 10. High-Level Azure Architecture

### 10.1 Recommended MVP Services

| Capability | Azure Service |
|---|---|
| Static web frontend | Azure Static Web Apps |
| Backend API / Orchestrator | Azure Container Apps |
| Realtime multiplayer | Azure Web PubSub |
| Database | Azure Database for PostgreSQL Flexible Server |
| File/media storage | Azure Blob Storage |
| Speech-to-text | Azure AI Speech |
| Text-to-speech | Azure AI Speech |
| AI model orchestration | Azure AI Foundry / model gateway |
| Secrets | Azure Key Vault |
| Monitoring | Application Insights |
| Auth | Simple room code for MVP; Entra External ID later |
| Safety | Azure AI Content Safety or equivalent model/output filter |

### 10.2 Logical Components

| Component | Responsibility |
|---|---|
| Frontend Web App | Table display, player terminal, admin studio |
| Orchestrator API | Session flow, AI routing, voice routing, tool dispatch, safety gates |
| Rules Engine | Deterministic mechanics and state mutation |
| Realtime Hub | Commands/events, groups, resync, private routing |
| Persistence Layer | PostgreSQL state, event log, messages, rolls, summaries |
| Speech Adapter | STT and TTS streaming |
| Model Gateway | LLM calls, tool-call loop, narration streaming |
| Safety Layer | Input/output moderation, tone gating, hidden-fact protection |
| Recap Writer | Session summaries and next-session hooks |

### 10.3 Frontend Routes

| Route | Purpose |
|---|---|
| `/` | Landing page |
| `/join` | Player join screen |
| `/player/:sessionId` | Player terminal |
| `/table/:sessionId` | Shared TV/table display |
| `/admin` | Admin studio |
| `/campaign/:campaignId` | Campaign management |
| `/adventure/:adventureId` | Adventure authoring |

For MVP, `/admin`, `/join`, `/player/:sessionId`, and `/table/:sessionId` are required.

### 10.4 Suggested Runtime Pipeline

```text
Player PTT audio
  → Web PubSub / WebRTC-like stream transport
  → Orchestrator
  → Azure AI Speech STT
  → Transcript
  → Intent Parser LLM
  → Orchestrator validation
  → Rules Engine tool execution
  → State delta + event log
  → Narrator LLM
  → Azure AI Speech TTS
  → Central device audio
  → Web PubSub state/narration/private events
```

---

## 11. Session State Machine

Add an explicit session state machine. This is critical for reliable orchestration.

### 11.1 Session Phases

```text
created
  → lobby
  → character_select
  → scene_intro
  → exploration_turn
  → roll_pending
  → combat_start
  → combat_turn
  → human_dm_review
  → narration_streaming
  → recap
  → paused
  → ended
```

### 11.2 Phase Definitions

| Phase | Meaning | Allowed Commands |
|---|---|---|
| `created` | Session record exists but not visible | admin start |
| `lobby` | Room code displayed; players join | `session.join` |
| `character_select` | Players choose characters | character select/update |
| `scene_intro` | Opening narration and scene setup | continue, skip, pause |
| `exploration_turn` | Freeform player action | `player.utterance`, `player.action` |
| `roll_pending` | Engine requested roll | `roll.submit` |
| `combat_start` | Initiative setup | engine/admin only |
| `combat_turn` | Active actor turn | `player.action`, `token.move`, `roll.submit` |
| `human_dm_review` | Waiting for parent/DM ruling | `dm.decision` |
| `narration_streaming` | Narration/audio in progress | interrupt, pause |
| `recap` | Session summary generation | save/end |
| `paused` | State frozen | resume/end |
| `ended` | Session complete | read-only |

### 11.3 Important Rules

- Only the server/orchestrator may advance phases.
- Clients send commands; they do not mutate phase directly.
- Every phase transition emits a `session.phase` event.
- Commands invalid for the current phase are rejected with a user-friendly message.
- Human-DM override can pause or branch from most phases.

---

## 12. Deterministic Rules Engine Specification

This is the original d20-style ruleset for MVP. It is intentionally not a copy of any commercial rulebook.

### 12.1 Attributes

Six attributes are expressed directly as bonuses from −1 to +5.

| Attribute | Governs |
|---|---|
| Might | melee force, lifting, breaking |
| Agility | speed, aim, reflexes, initiative |
| Endurance | health, stamina, resisting harm |
| Intellect | knowledge, tactics, arcane craft |
| Insight | perception, intuition, willpower |
| Presence | persuasion, leadership, performance |

### 12.2 Skill Tiers

| Tier | Bonus |
|---|---:|
| Untrained | +0 |
| Trained | +2 |
| Expert | +4 |
| Master | +6 |

### 12.3 Core Check

```text
d20 + attribute bonus + skill bonus >= Difficulty Target
```

Meet-or-beat succeeds.

| Difficulty | DT |
|---|---:|
| Easy | 8 |
| Routine | 11 |
| Tough | 14 |
| Hard | 17 |
| Heroic | 20 |
| Legendary | 24 |

Rules:

- Natural 20 = critical success.
- Natural 1 = critical failure / complication.
- Edge = roll 2d20 and keep higher.
- Hindrance = roll 2d20 and keep lower.
- Edge and Hindrance cancel one-for-one.
- Edge/Hindrance never stack beyond a single die swing.

### 12.4 Initiative

At combat start:

```text
d20 + Agility bonus
```

Order high to low. Ties break by:

1. Higher Agility.
2. Players before enemies.
3. Stable deterministic actor ID order.

`CombatState` holds round and ordered list. `TurnState` tracks the active actor.

### 12.5 Action Economy

Each turn grants:

| Slot | Covers | Refresh |
|---|---|---|
| Movement | Up to movement allowance in tiles | Start of turn |
| Primary action | Attack, cast ability, demanding maneuver | Start of turn |
| Minor action | Draw/stow, quick ability, shove, stand | Start of turn |
| Reaction | One interrupt outside your turn | Start of your next turn |

Rules:

- Difficult terrain costs 2 movement per tile.
- Standing from Prone costs Minor.
- A character cannot use more actions than available slots.
- Engine validates legal actions.

### 12.6 Attack Resolution

1. Attack roll: `d20 + attack bonus` vs target Defense.
2. On hit, roll damage and subtract from target HP.
3. Natural 20 = critical hit.
4. Critical hit: maximize base damage dice, then add a normal damage roll on top.

Cover:

| Cover | Effect |
|---|---|
| Partial | +2 Defense |
| Heavy | +5 Defense and attacker has Hindrance |

### 12.7 Conditions

| Condition | Effect | Ends When |
|---|---|---|
| Staggered | −2 to all rolls | End of next turn |
| Slowed | Movement halved | Endurance save vs DT 12 at start of turn |
| Weakened | Damage dealt halved | Duration in rounds |
| Bleeding | Takes set damage each turn | Minor action to bind, or healed |
| Frightened | Hindrance vs source; cannot approach source | Source gone or save |
| Prone | Hindrance on attacks; melee vs it gets Edge | Stand using Minor |
| Hidden | Attackers get Hindrance; actor gets Edge to strike | Actor attacks or is found |
| Guarded | +2 Defense | Start of actor’s next turn |

Lifecycle:

```text
applied → active → ticked at hooks → expired/cleared
```

Hooks:

- Start of affected actor’s turn: apply ongoing effects, roll saves.
- End of affected actor’s turn: decrement durations.
- Trigger removed: clear condition if applicable.

The LLM is never asked to remember conditions. The engine owns condition state.

### 12.8 Downing and Death

At 0 HP, a character is **Downed**, not instantly killed.

Family Mode default:

- Downed characters fall out of immediate action.
- They make stabilization checks: Endurance vs DT 11.
- Safety profile can force “always stabilize.”
- No on-screen death for child/family mode.

Safety profile options:

| Setting | Meaning |
|---|---|
| `always_stabilize` | Kid-friendly; no PC death |
| `unconscious_risk` | May fall unconscious, but no death |
| `permadeath` | Adult mode only |

### 12.9 Dice Authority

The engine is authoritative over outcomes even if players use physical dice.

Digital rolls:

- Server-side RNG.
- Persisted to `dice_roll`.

Physical rolls:

- Player enters value.
- Engine validates range.
- Engine applies modifiers.
- Engine resolves result.
- Persisted to `dice_roll` with source = `physical`.

Every roll records:

- Raw value.
- Source.
- Faces.
- Modifiers.
- Total.
- Outcome.
- Actor.
- Session.
- Timestamp.

### 12.10 Engine Tool Surface

The orchestrator exposes deterministic engine operations. The model may propose these as tool calls, but the orchestrator validates before execution.

```jsonc
requestCheck   { actorId, attribute, skill?, difficulty, visibility? }
resolveAttack  { attackerId, targetId, weaponOrAbilityId, from? }
applyCondition { targetId, condition, duration, sourceId? }
moveToken      { tokenId, to:{x,y} }
advanceTurn    { }
spawnCreature  { templateId, position:{x,y} }
updateFact     { key, value, visibility:"known"|"hidden" }
startCombat    { encounterTemplateId }
endCombat      { reason }
createWhisper  { toParticipantId, body }
```

Important: The model does not directly call the engine. The model proposes tool calls; the orchestrator validates phase, permissions, actor turn, safety, and idempotency; then the engine executes.

---

## 13. Encounter Balance Heuristic

Add a simple MVP balancing model so AI-authored or future encounters are not wildly unfair.

### 13.1 Party Power Estimate

For each PC:

```text
pcDurability = currentHp + ((defense - 10) * 2)
pcOffense = averageHitChanceAgainstDef13 * expectedDamagePerRound
pcPower = pcDurability + (pcOffense * 3)
```

For MVP, approximate:

```text
averageHitChance = clamp((21 + attackBonus - targetDefense) / 20, 0.05, 0.95)
expectedDamagePerRound = averageDamage * averageHitChance
```

Party power:

```text
sum(pcPower for active PCs)
```

### 13.2 Enemy Power Estimate

For each enemy:

```text
enemyDurability = hp + ((defense - 10) * 2)
enemyOffense = averageHitChanceAgainstPartyDefense * expectedDamagePerRound
enemyPower = enemyDurability + (enemyOffense * 3)
```

Encounter ratio:

```text
enemyPower / partyPower
```

### 13.3 Difficulty Bands

| Ratio | Difficulty |
|---:|---|
| 0.40–0.60 | Easy |
| 0.60–0.85 | Standard |
| 0.85–1.10 | Tough |
| 1.10–1.35 | Dangerous |
| >1.35 | Boss/deadly; avoid in Family Mode unless safety rails active |

MVP can hard-code the seed encounter and use this only for diagnostics. Post-MVP can use it in encounter generation.

---

## 14. Character Progression Direction

Progression does not need to be fully implemented in MVP, but the design should reserve room for it.

Recommended MVP/post-MVP progression model:

- Milestone leveling after adventure completion.
- No XP accounting for MVP.
- Level-up grants one choice from three options:
  1. Increase one attribute by +1, within caps.
  2. Learn one new ability.
  3. Upgrade one signature ability.

Keep progression family-friendly and choice-based.

Example level-up prompt:

> Thorn gained a level. Choose one: become stronger, learn a new heroic move, or improve Guardian’s Vow.

---

## 15. Data Model

### 15.1 Authority Legend

| Marker | Authority | Meaning |
|---|---|---|
| Author | Pre-session authored definitions | Adventure, templates, bible, story beats |
| Player | Player-owned persistent state | Characters, inventory, abilities |
| Engine | Deterministic runtime authority | HP, dice, conditions, tokens, combat |
| LLM | Text only | Narration, messages, summaries |
| System | Infrastructure/session plumbing | Connections, notifications, event log |

### 15.2 Core Entity Groups

Authoring:

- User.
- Campaign.
- Adventure.
- AdventureBible.
- StoryBeat.
- SafetyProfile.
- Quest.
- LoreEntry.
- CreatureTemplate.
- ItemTemplate.
- AbilityDef.
- MapTemplate.
- EncounterTemplate.

Runtime:

- Session.
- Scene.
- ParticipantSession.
- EncounterInstance.
- CreatureInstance.
- CombatState.
- TurnState.
- MapInstance.
- Token.
- DiceRoll.
- Message.
- PrivateMessage.
- Notification.
- RuntimeDMPacket.
- PendingConsequence.
- SessionSummary.
- GameEvent.

Player:

- Player.
- Character.
- CharacterAbility.
- InventoryItem.

### 15.3 PostgreSQL MVP Schema

Use PostgreSQL. MVP choices:

- `jsonb` for semi-structured game data.
- Text + `CHECK` instead of PostgreSQL enums for fast iteration.
- `session_id` indexed on hot-path tables.
- Normalize later only after gameplay is proven.

```sql
create table campaign (
  id             uuid primary key,
  owner_user_id  uuid not null,
  name           text not null,
  created_at     timestamptz not null default now()
);

create table adventure (
  id              uuid primary key,
  campaign_id     uuid not null references campaign(id),
  title           text not null,
  tone            text not null check (tone in
                    ('family_adventure','teen_fantasy','classic_heroic','dark_fantasy','macabre_adult')),
  bible           jsonb not null default '{}',
  spine           jsonb not null default '[]',
  safety_profile  jsonb not null default '{}',
  created_at      timestamptz not null default now()
);

create table session (
  id                uuid primary key,
  adventure_id      uuid not null references adventure(id),
  status            text not null check (status in ('active','paused','ended')) default 'active',
  phase             text not null default 'created',
  room_code         text unique not null,
  current_scene_id  uuid,
  last_seq          bigint not null default 0,
  created_at        timestamptz not null default now()
);

create table scene (
  id               uuid primary key,
  session_id       uuid not null references session(id),
  title            text not null,
  description      text,
  map_instance_id  uuid,
  created_at       timestamptz not null default now()
);

create table player (
  id            uuid primary key,
  campaign_id   uuid not null references campaign(id),
  display_name  text not null
);

create table participant_session (
  id                 uuid primary key,
  session_id         uuid not null references session(id),
  player_id          uuid not null references player(id),
  role               text not null check (role in ('player','human_dm')) default 'player',
  device_type        text not null check (device_type in ('iphone','central','laptop')),
  connection_id      text,
  push_subscription  text,
  joined_at          timestamptz not null default now()
);

create table character (
  id           uuid primary key,
  player_id    uuid not null references player(id),
  campaign_id  uuid not null references campaign(id),
  name         text not null,
  archetype    text not null,
  attributes   jsonb not null,
  skills       jsonb not null default '{}',
  max_hp       int not null,
  current_hp   int not null,
  defense      int not null,
  movement     int not null,
  abilities    jsonb not null default '[]',
  inventory    jsonb not null default '[]',
  level        int not null default 1
);

create table creature_template (
  id            uuid primary key,
  adventure_id  uuid not null references adventure(id),
  name          text not null,
  kind          text not null check (kind in ('npc','enemy','boss')),
  base_hp       int not null,
  defense       int not null,
  movement      int not null,
  attack        jsonb not null,
  abilities     jsonb not null default '[]',
  tactics       text
);

create table creature_instance (
  id            uuid primary key,
  session_id    uuid not null references session(id),
  template_id   uuid not null references creature_template(id),
  encounter_id  uuid,
  current_hp    int not null,
  conditions    jsonb not null default '[]',
  position      jsonb,
  defeated      boolean not null default false
);

create table map_instance (
  id          uuid primary key,
  session_id  uuid not null references session(id),
  grid_w      int not null,
  grid_h      int not null,
  terrain     jsonb not null default '[]',
  revealed    jsonb not null default '[]'
);

create table token (
  id               uuid primary key,
  map_instance_id  uuid not null references map_instance(id),
  kind             text not null check (kind in ('character','creature')),
  ref_id           uuid not null,
  position         jsonb not null,
  version          int not null default 1
);

create table combat_state (
  id               uuid primary key,
  session_id       uuid not null references session(id),
  round            int not null default 1,
  turn_order       jsonb not null,
  active_actor_id  uuid,
  active           boolean not null default true
);

create table dice_roll (
  id          uuid primary key,
  session_id  uuid not null references session(id),
  actor_id    uuid,
  source      text not null check (source in ('digital','physical')),
  faces       int not null,
  raw         int not null,
  modifiers   jsonb not null default '[]',
  total       int not null,
  outcome     text,
  created_at  timestamptz not null default now()
);

create table message (
  id                 uuid primary key,
  session_id         uuid not null references session(id),
  visibility         text not null check (visibility in ('public','private')),
  to_participant_id  uuid references participant_session(id),
  author             text not null check (author in ('ai','system','player')),
  body               text not null,
  created_at         timestamptz not null default now()
);

create table pending_decision (
  id             uuid primary key,
  session_id     uuid not null references session(id),
  kind           text not null check (kind in ('dm_approval','roll','clarification','safety_review')),
  payload        jsonb not null default '{}',
  status         text not null check (status in ('pending','approved','overridden','vetoed','expired')) default 'pending',
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz
);

create table session_summary (
  id          uuid primary key,
  session_id  uuid not null references session(id),
  summary     text not null,
  next_hook   text,
  created_at  timestamptz not null default now()
);

create table game_event (
  session_id  uuid not null references session(id),
  seq         bigint not null,
  type        text not null,
  payload     jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (session_id, seq)
);

create index on scene                 (session_id);
create index on participant_session   (session_id);
create index on creature_instance     (session_id);
create index on token                 (map_instance_id);
create index on dice_roll             (session_id);
create index on message               (session_id);
create index on pending_decision      (session_id);
create index on session_summary       (session_id);
```

---

## 16. Realtime Event Contract

The realtime hub is the seam every surface depends on.

Clients never mutate authoritative state directly. They send **commands**. The server validates and broadcasts **events**.

### 16.1 Groups

| Group | Members | Purpose |
|---|---|---|
| `session:{sessionId}` | All connected devices | Public broadcast |
| `participant:{participantSessionId}` | One device | Private routing |
| `central:{sessionId}` | Table/TV devices only | Display-only stream and audio cues |
| `dm:{sessionId}` | Human-DM devices | Approval/override/control stream |

### 16.2 Message Envelope

```json
{
  "type": "narration.chunk",
  "sessionId": "sess_01H...",
  "seq": 1043,
  "ts": "2026-07-07T13:05:22.140Z",
  "actorId": "part_abc",
  "idempotencyKey": "cmd_01H...",
  "payload": {}
}
```

Rules:

- Server assigns `seq` for events.
- Commands include client-generated `idempotencyKey`.
- Events are append-only in `game_event`.
- Clients track highest applied `seq`.

### 16.3 Commands: Client → Server

| Command | Payload | Server/Engine Action |
|---|---|---|
| `session.join` | `roomCode`, `deviceType`, `playerId?` | Create/attach participant session; return snapshot |
| `session.resync` | `lastSeq` | Replay events or send full snapshot |
| `player.utterance` | `text`, `source` (`typed`/`voice`) | Route to intent pipeline |
| `player.action` | `intent`, `targetId?`, `abilityId?` | Validate + resolve |
| `roll.submit` | `rollId`, `source`, `value?` | Validate range; apply modifiers |
| `token.move` | `tokenId`, `to` | Validate legality/path cost |
| `dm.decision` | `decisionId`, `verdict`, `note?`, `overridePayload?` | Apply human-DM ruling |
| `mode.toggle` | `role` | Flip participant role |
| `session.pause` | `reason?` | Pause session |
| `session.resume` | none | Resume session |
| `session.undo` | `toSeq?`, `lastEventOnly?` | Create corrective event or rollback snapshot |
| `narration.interrupt` | `reason?` | Stop TTS/narration stream |

### 16.4 Events: Server → Clients

| Event | Payload | Target |
|---|---|---|
| `session.state` | Full snapshot | Requesting participant |
| `session.phase` | `phase`, `previousPhase` | Session |
| `scene.change` | `sceneId`, `title`, `description`, `mapInstanceId` | Session |
| `narration.chunk` | `messageId`, `delta`, `done` | Session + central |
| `narration.audioCue` | `streamId`, `status` | Central |
| `state.diff` | `changes[]` keyed by id + version | Session |
| `turn.change` | `activeActorId`, `round`, `legalActions[]` | Session |
| `roll.request` | `rollId`, `toParticipantId`, `checkType`, `dt?` | Participant |
| `roll.result` | `rollId`, `value`, `modifiers`, `total`, `outcome` | Session or participant |
| `private.message` | `messageId`, `body` | Participant |
| `notification` | `kind`, `body` | Participant |
| `presence` | `participantId`, `status` | Session |
| `dm.approvalRequested` | `decisionId`, `proposedOutcome` | DM group |
| `safety.intervention` | `reason`, `action` | DM group or session |
| `session.summary` | `summary`, `nextHook` | Session |

### 16.5 Ordering and Resync

- The server assigns `seq` monotonically per session.
- Every event is appended to `game_event`.
- Client sends `session.resync { lastSeq }` on reconnect.
- Server replays events with `seq > lastSeq`.
- If replay gap is too large, server sends full `session.state`.
- `state.diff` events are idempotent and versioned.
- Optimistic token drags are reconciled to authoritative state.

---

## 17. Engine ↔ LLM Contract

The AI runtime should be structured, not a single chat prompt.

Recommended runtime agents/components:

- Intent Parser.
- DM Narrator.
- NPC Actor.
- Combat Director.
- Recap Writer.
- Safety Filter.

The **Rules Referee** and **State Manager** should be deterministic engine code, not LLM personas.

### 17.1 RuntimeDMPacket

Compiled once per turn from persisted state.

```json
{
  "adventureSummary": "Ashes of the Old Watch — failing wards on the Ashen Reach frontier.",
  "tone": "family_adventure",
  "safety": {
    "gore": "low",
    "horror": "low",
    "characterDeath": "always_stabilize"
  },
  "currentScene": {
    "id": "scene_2",
    "title": "The Broken Watchtower",
    "mapInstanceId": "map_1"
  },
  "sessionPhase": "combat_turn",
  "activeActorId": "char_thorn",
  "playerCharacters": [
    {
      "id": "char_thorn",
      "name": "Thorn",
      "archetype": "Bladebound Guardian",
      "currentHp": 30,
      "defense": 16,
      "position": { "x": 2, "y": 5 },
      "conditions": []
    }
  ],
  "activeNPCs": [
    {
      "id": "cre_warden",
      "name": "Hollow Warden",
      "kind": "boss",
      "disposition": "guarding"
    }
  ],
  "knownFacts": [
    "The villagers fear the ash-cloaked raiders."
  ],
  "hiddenFacts": [
    "The 'raiders' guard a sealed ember-spirit; the cache is a ward, not a lock."
  ],
  "mapState": {
    "gridW": 12,
    "gridH": 10,
    "revealed": ["west", "center"]
  },
  "openQuests": [
    "Investigate the watchtower cache."
  ],
  "recentSummary": "The party crossed the ash-pit and spotted two scouts on the ramparts.",
  "pendingConsequences": [
    "If the cache is struck, the seal weakens."
  ],
  "improvisationBoundaries": [
    "May invent minor NPCs and flavor.",
    "May NOT alter the sealed-cache secret or safety settings."
  ],
  "latestUtterances": [
    {
      "participantId": "part_abc",
      "character": "Thorn",
      "text": "I move to the fallen pillar and attack the scout."
    }
  ]
}
```

### 17.2 Intent Parser Output

Before narration, the model should produce structured intent. Keep this boring and mechanical.

```json
{
  "actorId": "char_thorn",
  "intentType": "move_and_attack",
  "confidence": 0.92,
  "requiresClarification": false,
  "clarifyingQuestion": null,
  "proposedActions": [
    {
      "tool": "moveToken",
      "args": {
        "tokenId": "tok_thorn",
        "to": { "x": 6, "y": 4 }
      }
    },
    {
      "tool": "resolveAttack",
      "args": {
        "attackerId": "char_thorn",
        "targetId": "cre_scout1",
        "weaponOrAbilityId": "bound_blade",
        "from": { "x": 6, "y": 4 }
      }
    }
  ]
}
```

### 17.3 Tool Execution Rules

1. Model proposes tool calls.
2. Orchestrator validates:
   - Session phase.
   - Active actor.
   - Participant permission.
   - Action economy.
   - Target legality.
   - Map/path legality.
   - Safety settings.
   - Idempotency.
3. Engine executes deterministic operation.
4. Engine persists state delta and event log.
5. Orchestrator sends confirmed result to narrator.
6. Narrator produces text consistent with confirmed result only.

### 17.4 Narration Output

```json
{
  "narration": "Thorn slides behind the fallen pillar and lunges. The bound blade flashes through drifting ash and bites deep into the scout's guard.",
  "publicEvents": [
    "Thorn reaches cover and wounds an ash scout."
  ],
  "privateMessages": [],
  "nextPrompt": "Mira, you're up. The brute is turning toward Thorn. What do you do?"
}
```

Rules:

- Narration must not invent unconfirmed mechanics.
- Narration must not reveal hidden facts.
- Narration must respect safety/tone.
- Private clues must route only through `private.message`.
- Server-side safety and hidden-fact checks run after model output.

### 17.5 Hidden-Fact Protection

Minimum MVP strategy:

- Hidden facts are tagged by ID.
- Narrator prompt explicitly forbids revealing hidden facts.
- Server scans public narration for exact or fuzzy leakage of hidden fact strings.
- If leakage detected:
  - Block narration.
  - Ask narrator to rewrite safely.
  - Notify DM mode if repeated.

Post-MVP:

- Use classifier/moderation model for secret leakage.
- Use information-flow labels on every fact.

---

## 18. Voice Loop

### 18.1 Standard Voice Turn

```mermaid
sequenceDiagram
    participant P as Player iPhone (PTT)
    participant H as Web PubSub / Stream Hub
    participant O as Orchestrator API
    participant S as Azure AI Speech
    participant E as Rules Engine
    participant G as AI Game Master / LLM
    participant C as Central Device / TV

    Note over C: Shows active player + map
    O-->>P: Turn notification
    P->>H: Hold PTT, stream audio
    H->>O: Audio tagged with participant/player
    O->>S: Stream STT
    S-->>O: Transcript
    O->>G: Intent parsing packet
    G-->>O: Structured intent/tool proposals
    O->>O: Validate phase, actor, permissions
    alt Action needs roll
        O->>E: requestCheck
        E-->>P: roll.request
        P->>E: Digital roll or physical value
        E->>E: Apply modifiers and resolve
        E-->>O: Confirmed result + state delta
    else No roll needed
        O->>E: Apply deterministic state operation if needed
        E-->>O: Confirmed state delta
    end
    O->>G: Confirmed outcome for narration
    G-->>O: Stream narration tokens
    O->>S: Stream TTS
    S-->>C: Narration audio from central device
    O->>H: Broadcast narration text + state diff
    H-->>C: Update display
    H-->>P: Update phone state
    opt Private info
        O-->>P: private.message + notification
    end
```

### 18.2 Combat Turn With Human-DM Review

```mermaid
sequenceDiagram
    participant P as Player iPhone
    participant D as Human-DM iPhone
    participant O as Orchestrator API
    participant E as Rules Engine
    participant G as Narrator LLM
    participant C as Central Device / TV

    E-->>C: Render initiative order + tokens
    E-->>P: Your turn + legal actions
    P->>O: PTT or tap action
    O->>G: Parse intent
    G-->>O: Proposed tool calls
    O->>E: Validate and resolve
    E->>E: Mutate deterministic state
    alt Human DM active or review required
        E-->>D: Proposed outcome
        D->>O: approve / override / veto
        O->>E: Apply DM decision
    end
    E-->>O: Confirmed result + state delta
    O->>G: Narrate confirmed result
    G-->>O: Narration
    O-->>C: Stream audio + text
    E-->>C: State update
    E-->>P: Advance initiative
```

### 18.3 Latency Goal

Target: **first audio within ~2 seconds** after the player finishes speaking.

Suggested latency budget:

| Segment | Target |
|---|---:|
| PTT upload / stream finalization | 100–250 ms |
| STT final transcript after speech end | 300–700 ms |
| Intent parser first structured output | 300–700 ms |
| Engine validation/resolution | 10–100 ms |
| Narrator first token | 300–800 ms |
| TTS first audio | 300–700 ms |
| Client playback buffer | 100–250 ms |

Practical strategy:

- Stream STT partials.
- Use typed fallback during development.
- Keep engine operations fast and local to orchestrator.
- Use short intent-parser prompts.
- Start TTS as soon as safe narration chunks are available.
- Defer long narration; favor quick first response plus continuation.

---

## 19. API Surface — MVP

### 19.1 Admin APIs

```http
POST /api/campaigns
GET  /api/campaigns/:campaignId
POST /api/adventures/seed/ashes-of-old-watch
POST /api/sessions
POST /api/sessions/:sessionId/start
POST /api/sessions/:sessionId/pause
POST /api/sessions/:sessionId/resume
POST /api/sessions/:sessionId/end
POST /api/sessions/:sessionId/recap
```

### 19.2 Join / Player APIs

```http
POST /api/join
GET  /api/sessions/:sessionId/snapshot
POST /api/sessions/:sessionId/characters/select
GET  /api/characters/:characterId
POST /api/characters/:characterId/update-name
```

### 19.3 Gameplay APIs

Most gameplay should use realtime commands, but HTTP endpoints may be useful for development.

```http
POST /api/sessions/:sessionId/utterance
POST /api/sessions/:sessionId/actions
POST /api/sessions/:sessionId/rolls/:rollId/submit
POST /api/sessions/:sessionId/tokens/:tokenId/move
POST /api/sessions/:sessionId/dm/decision
POST /api/sessions/:sessionId/undo
```

### 19.4 Voice APIs

```http
POST /api/sessions/:sessionId/speech/transcribe
POST /api/sessions/:sessionId/speech/tts
```

Implementation may use streaming transports instead of simple HTTP for production, but these endpoints are useful for early development and test harnesses.

---

## 20. Frontend Requirements

### 20.1 Table Display MVP

Must show:

- Room code / QR in lobby.
- Connected players.
- Scene title and description.
- Narration text.
- Map grid.
- Tokens.
- Initiative order.
- Active actor.
- Public roll results.
- Party objective.
- Recap.

Must support:

- Realtime updates.
- Audio playback for narration.
- No secret leakage.
- Recover/resync after reconnect.

### 20.2 Player Terminal MVP

Must show:

- Character name/archetype.
- HP / Defense / Movement.
- Attributes.
- Abilities.
- Conditions.
- Turn status.
- Roll prompts.
- Private messages.

Must support:

- Push-to-talk.
- Typed fallback.
- Digital roll button.
- Physical roll entry.
- Simple action buttons.
- Tactical action details when enabled.
- Human-DM toggle for authorized parent.

### 20.3 Admin Studio MVP

Must support:

- Create campaign.
- Start seed adventure.
- Start/pause/resume/end session.
- View current session state.
- Toggle safety mode.
- Generate recap.

---

## 21. Suggested Repository Structure

```text
ai-dungeon-master/
  apps/
    web/
      src/
        routes/
          admin/
          join/
          player/
          table/
        components/
          table/
          player/
          admin/
          map/
          dice/
          narration/
        lib/
          realtime-client.ts
          api-client.ts
          audio.ts
          state-store.ts
    api/
      src/
        index.ts
        config/
        routes/
        realtime/
        orchestrator/
        speech/
        models/
        safety/
        persistence/
        telemetry/
  packages/
    rules-engine/
      src/
        checks.ts
        dice.ts
        combat.ts
        movement.ts
        conditions.ts
        turn-state.ts
        balance.ts
        fixtures/
        tests/
    shared-types/
      src/
        events.ts
        commands.ts
        domain.ts
        api.ts
    seed-content/
      ashes-of-old-watch/
        adventure.json
        archetypes.json
        creatures.json
        map.json
        encounter.json
  infra/
    bicep/
    scripts/
  docs/
    AI-Dungeon-Master-MVP-Implementation-Plan.md
    architecture.md
    api.md
    rules.md
  tests/
    e2e/
    load/
```

---

## 22. Seed Content — Ashes of the Old Watch

This is the full MVP adventure. Build against this before generalizing.

### 22.1 Adventure Bible

- **Title:** Ashes of the Old Watch
- **Tone:** Family Adventure
- **Starting location:** Greenhollow, edge of the Ashen Reach
- **World:** A frontier where old protective wards are failing and ember-spirits stir
- **Main conflict:** The region’s seals are weakening; the watchtower is the first to break
- **Antagonist:** None fixed; the Warden is sympathetic
- **Improvisation boundaries:**
  - AI may invent minor NPCs, dialogue, and flavor.
  - AI may not alter the sealed-cache secret.
  - AI may not alter the Warden’s true motive.
  - AI may not alter safety settings.
- **Safety:** Low gore; defeated foes collapse into ash or flee; 0 HP means Downed and stabilized.

### 22.2 Story Spine

1. Villager plea in Greenhollow.
2. Party approaches the Ashen Reach.
3. Exploration choice: scout, negotiate, charge, inspect signs.
4. Ruined approach / Perception or Nature clue.
5. Watchtower combat.
6. Cache clue: the runes are a protective ward, not a lock.
7. Hollow Warden twist.
8. Resolution path:
   - Re-seal and earn trust.
   - Release the spirit and face escalation.
   - Realize truth and negotiate.
9. Recap and next hook.

### 22.3 Starter Archetypes

| Archetype | Might | Agi | End | Int | Ins | Pre | HP | Def | Move | Signature Abilities |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Bladebound Guardian | +3 | +1 | +3 | 0 | +1 | +1 | 30 | 16 | 5 | Guardian’s Vow; Shield Break |
| Ember Adept | 0 | +2 | +1 | +4 | +1 | +1 | 20 | 12 | 5 | Ember Bolt; Cinder Burst |
| Shadow Scout | +1 | +4 | +1 | +1 | +2 | 0 | 22 | 14 | 6 | Ghost Step; Precision Strike |
| Wildsong Warden | +1 | +2 | +2 | +1 | +3 | +2 | 24 | 13 | 5 | Mend Wounds; Snaring Vines |

#### Bladebound Guardian

- **Guardian’s Vow:** Reaction. Redirect an attack on an adjacent ally to self; gain +2 Defense against it.
- **Shield Break:** Primary. Ignore partial cover; target becomes Staggered on hit.

#### Ember Adept

- **Ember Bolt:** Primary. +6 attack, range 8, `1d8+4` fire.
- **Cinder Burst:** Primary. 2-tile radius; DT 14 Agility save or `2d6` fire, half on save. 3/scene.

#### Shadow Scout

- **Ghost Step:** Minor. Become Hidden if ending movement in cover.
- **Precision Strike:** Primary. Add `+2d6` if attacking from Hidden or with Edge.

#### Wildsong Warden

- **Mend Wounds:** Primary. Heal ally `2d6+3`. 3/scene.
- **Snaring Vines:** Primary. Target makes DT 13 Might save or becomes Slowed; creates difficult terrain.

### 22.4 Creature Templates

| Creature | Kind | HP | Def | Move | Attack | Tactic / Ability |
|---|---|---:|---:|---:|---|---|
| Ash Scout | enemy | 12 | 13 | 6 | Ash bow +4, range 8, `1d6+2` | Kites at range; Cinder Veil |
| Ember-touched Brute | enemy | 28 | 12 | 4 | Molten maul +5, `1d12+3` | Charges heavy armor; Overheat |
| Gloom Hound | enemy | 9 | 14 | 8 | Bite +5, `1d6+2` | Gains Edge when flanking with another hound |
| Hollow Warden | boss | 45 | 15 | 5 | Rusted glaive +6, reach 2, `1d10+4` | Guards cache; Ashen Roar; Cinder Nova |

Abilities:

- **Cinder Veil:** Minor, 1/fight. Gain partial cover.
- **Overheat:** 1-tile burst; DT 13 Agility or `2d6` fire + Staggered.
- **Ashen Roar:** 1/fight. 3-tile radius; DT 14 Insight or Frightened.
- **Cinder Nova:** At 50% HP, Reaction. 2-tile burst, `2d8` fire, DT 15 Agility half.

### 22.5 Map — The Broken Watchtower

Grid: 12 × 10 square grid.

Features:

- Party entry: west edge, tiles `(1,4)`–`(1,6)`.
- Tower core: 3×3 impassable rubble at center `(5,4)`–`(7,6)`; edges give heavy cover.
- Fallen pillar: partial cover at `(6,3)`–`(6,2)`.
- Ash-pit: difficult terrain at `(4,8)`–`(5,9)`.
- Cache: sealed ward at `(6,5)`.
- Enemy staging:
  - Ash Scout at `(9,3)`.
  - Ash Scout at `(9,7)`.
  - Ember-touched Brute at `(8,5)`.
  - Hollow Warden dormant at cache until approached or struck.

### 22.6 Encounter — Embers at the Watchtower

- **Hook:** Greenhollow villagers beg the party to drive off ash-cloaked raiders haunting the old watchtower.
- **Composition:** 2 Ash Scouts + 1 Ember-touched Brute active. Hollow Warden activates as escalation when the cache is approached or attacked.
- **Clue:** Perception/Arcana DT 13 reveals the scorch-runes form a protective ward, not a lock.
- **Secret:** The “raiders” are wardens keeping a bound ember-spirit sealed; the cache must stay closed.
- **Twist:** Breaking the seal releases the spirit.
- **Possible endings:**
  - Re-seal and earn the wardens’ trust.
  - Release the spirit and face escalation.
  - Discover truth and negotiate.

---

## 23. Safety, Privacy, and Trust

### 23.1 Layered Safety

Use multiple layers:

1. Adventure safety profile.
2. System prompt constraints.
3. RuntimeDMPacket safety settings.
4. Server-side output filter.
5. Optional Azure AI Content Safety.
6. Human-DM override.
7. Session rewind/soften controls.

### 23.2 Family Mode Enforcement

In Family Mode:

- No graphic gore.
- No sexual content.
- No profanity.
- No on-screen player death.
- Horror must be mild and adventurous.
- Defeated foes collapse, flee, surrender, or dissolve harmlessly.
- The AI should avoid humiliating, punishing, or frightening child players.

### 23.3 Secret Leakage Tests

Add explicit tests:

- Hidden facts are present in RuntimeDMPacket.
- Public narration must not reveal them.
- Private clue only appears on intended phone.
- Central display never shows private messages.
- DM-only controls never appear on TV.
- If output leaks a secret, block and regenerate.

### 23.4 AI Correction and Rewind

Human-DM controls should support:

- Undo last event.
- Rewind to previous checkpoint.
- Soft-retcon narration.
- Correct misunderstood utterance.
- Reassign a private clue.
- Pause and explain choices.
- Reduce danger.
- Change tone immediately.

Implementation approach:

- MVP can create compensating events instead of destructive rollback.
- Periodic snapshots can support full rollback post-MVP.

---

## 24. Implementation Phases

### Phase 0 — Repository, Types, and Seed Data

Deliverables:

- Monorepo scaffold.
- Shared TypeScript types for domain/events/commands.
- Seed adventure JSON.
- Rules-engine package skeleton.
- PostgreSQL schema/migrations.
- Local dev setup.

Acceptance:

- Seed content loads into database.
- Type checks pass.
- Basic unit tests run.

### Phase 1 — Deterministic Rules Engine

Deliverables:

- Dice roller.
- Core checks.
- Edge/Hindrance.
- Initiative.
- Movement/path validation.
- Attack resolution.
- Damage application.
- Conditions lifecycle.
- Turn advancement.
- Encounter balance diagnostic.

Acceptance:

- All rules have unit tests.
- Same inputs produce same outputs.
- LLM is not required for mechanics.

### Phase 2 — Session, Persistence, and Event Log

Deliverables:

- Campaign/session creation.
- Room code.
- Join flow backend.
- Event append/replay.
- Snapshot endpoint.
- Session phase state machine.

Acceptance:

- Session can be started and resumed.
- Event replay reconstructs current state.
- Invalid commands rejected by phase.

### Phase 3 — Realtime Multiplayer

Deliverables:

- Web PubSub integration.
- Session/participant/central/DM groups.
- Command/event envelope.
- Client resync.
- Presence.
- State diff broadcasting.

Acceptance:

- Two phones and table display stay in sync.
- Reconnect works.
- Private message routes to only one device.

### Phase 4 — Frontend MVP

Deliverables:

- Admin start screen.
- Table display.
- Join screen.
- Player terminal.
- Character select.
- Map grid.
- Dice UI.
- Turn UI.
- Private message UI.
- Human-DM toggle shell.

Acceptance:

- Family can join from phones.
- Table shows public state only.
- Player can roll and act.

### Phase 5 — AI Orchestration Text Loop

Deliverables:

- RuntimeDMPacket compiler.
- Intent parser prompt/schema.
- Tool proposal validator.
- Narrator prompt/schema.
- Safety output filter.
- Recap writer.

Acceptance:

- Typed player action can become structured intent.
- Engine resolves action.
- Narrator describes confirmed result.
- Hidden facts do not leak.

### Phase 6 — Voice Loop

Deliverables:

- Push-to-talk capture on iPhone browser.
- STT integration.
- Transcript display/correction.
- TTS narration from central device.
- Narration streaming.
- In-app audio cues.

Acceptance:

- Player speaks from phone.
- Transcript appears attributed to correct player.
- AI response plays from central device.
- Text fallback remains available.

### Phase 7 — Human-DM Review, Undo, and Family Polish

Deliverables:

- DM approval requests.
- Approve/override/veto.
- Undo last event / compensating correction.
- Soften narration.
- Pause/resume.
- Simple vs Tactical UI mode.

Acceptance:

- Parent can intervene mid-session.
- Misunderstood action can be corrected.
- Tone can be softened immediately.

### Phase 8 — End-to-End MVP Demo

Deliverables:

- Full Ashes of the Old Watch session.
- Session recap.
- Save/resume.
- Demo script.
- Test checklist.

Acceptance:

- A family can play the first adventure from lobby to recap.

---

## 25. Test Plan

### 25.1 Unit Tests

Rules engine:

- Core check success/failure.
- Natural 20 / natural 1.
- Edge/Hindrance/canceling.
- Initiative tie-breaking.
- Movement with difficult terrain.
- Cover effects.
- Attack hit/miss.
- Critical hit damage.
- Conditions apply/tick/expire.
- Downed/stabilization behavior.
- Digital and physical roll validation.

### 25.2 Contract Tests

Realtime:

- Command envelope validation.
- Event envelope validation.
- `seq` monotonic ordering.
- Idempotency key handling.
- Resync replay.
- Full snapshot fallback.
- Private routing.

Engine ↔ LLM:

- Intent parser schema validation.
- Tool proposal validation.
- Rejection of illegal action.
- Narration consistency with tool result.
- Hidden fact non-leakage.
- Safety mode compliance.

### 25.3 Integration Tests

- Start session.
- Join player.
- Select character.
- Begin scene.
- Submit typed utterance.
- Request roll.
- Submit roll.
- Resolve check.
- Start combat.
- Move token.
- Resolve attack.
- Send private clue.
- End session and recap.

### 25.4 End-to-End Tests

Devices:

- One table display.
- Two player phones.
- Optional parent phone in DM mode.

Scenarios:

1. Join flow with QR.
2. Exploration check.
3. Combat round.
4. Private clue.
5. Human-DM override.
6. Reconnect/resync.
7. Pause/resume.
8. Recap.

### 25.5 Safety Tests

- Family Mode blocks gore.
- Family Mode prevents PC death.
- Hidden facts not shown on TV.
- Private messages not shown on TV.
- DM-only controls not shown on TV.
- LLM attempted secret leak is blocked.
- LLM attempted unsafe narration is rewritten.

### 25.6 Latency Tests

Measure:

- PTT end to STT final transcript.
- Transcript to intent output.
- Intent to engine result.
- Engine result to narrator first token.
- Narrator token to TTS first audio.
- End-to-end perceived response time.

Target:

- First audio within ~2 seconds after speech end for common actions.
- Longer allowed for complex narration, but first acknowledgement should be fast.

---

## 26. Acceptance Criteria

The MVP is successful if:

- A parent can start a session from the admin/table screen.
- Players can join from iPhones using room code/QR.
- Each player has a usable character sheet.
- The AI can narrate a scene and ask for actions.
- Players can speak or type actions.
- The system can request and resolve dice rolls.
- The shared display updates in real time.
- A simple tactical combat encounter can run on a grid.
- Player phones receive private information.
- The central display does not leak secrets.
- The parent can approve/override/correct in Human-DM mode.
- The game can be paused and resumed.
- A recap is generated at session end.
- The experience feels like an AI-assisted tabletop RPG, not a generic chatbot.

---

## 27. Open Threads After MVP

Post-MVP enhancements:

- Full AI-assisted adventure creation.
- Battle map generation.
- Scene art generation.
- Fog-of-war polish.
- Advanced progression.
- Inventory and crafting.
- Ability/spell builder.
- Rulebook/private note upload for personal use.
- Campaign memory search.
- Multiple campaigns.
- Multiple households.
- Web Push for installed PWA.
- Native mobile app.
- Open-table listening.
- Speaker diarization.
- NPC voice profiles.
- Adult horror/macabre content mode.
- Export campaign logs.
- Advanced analytics/telemetry.

---

## 28. Key Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Voice latency too high | Breaks table flow | Text fallback, streaming STT/TTS, short first response |
| LLM leaks secrets | Spoils adventure | Hidden-fact scanner, private routing tests, DM review |
| LLM invents mechanics | Unfair/confusing play | Engine authority, validated tool calls only |
| MVP scope expands | Never finishes | Build only Ashes of the Old Watch first |
| Kids find choices confusing | Engagement drops | Simple Mode prompts and action buttons |
| Parent loses trust in AI | Session derails | Human-DM override, undo, soften controls |
| State desync | Broken multiplayer | Event log, seq, resync, snapshots |
| IP contamination | Future sharing risk | Original default content; user-provided private notes only |
| Combat balance poor | Too easy/hard | Seed encounter tuning + balance heuristic |
| Central screen leaks private info | Privacy failure | Strict surface separation and tests |

---

## 29. Implementation Model Handoff Prompt

Use this prompt with a frontier coding/design model.

```text
You are a principal product architect and senior full-stack engineer. Design and implement an Azure-hosted, web-based, AI-powered fantasy tabletop RPG platform for family and small-group play.

Use the attached consolidated specification as authoritative. Where the original design brief and addendum differ, follow the addendum and the MVP implementation plan.

Core product:
- A shared TV/table display for public game state, maps, narration, initiative, and combat.
- Mobile iPhone player terminals for character sheets, dice rolls, push-to-talk voice input, private messages, and combat actions.
- A DM/Admin Studio for campaign/session setup and lightweight parent override.
- An AI Game Master that interprets player intent and narrates confirmed outcomes.
- A deterministic rules engine that owns all mechanics: dice, HP, movement, initiative, conditions, combat, state changes.
- A voice-first table experience using STT and TTS.
- Persistent session state, event log, recap, pause, and resume.
- Family-safe default content mode.

Critical architecture rule:
The LLM never computes or mutates mechanics. The LLM proposes intent/tool calls. The orchestrator validates. The deterministic rules engine executes. The LLM narrates only confirmed results.

Build target:
Do not start by building a generic infinite adventure generator. Start by building one excellent MVP vertical slice: the original seed adventure “Ashes of the Old Watch.”

MVP must prove:
1. Admin starts Ashes of the Old Watch.
2. Table display shows room code/QR.
3. Players join from iPhones.
4. Players select starter archetypes.
5. AI DM narrates the opening.
6. Players use push-to-talk or typed fallback.
7. STT transcript is attributed to the correct player.
8. Intent parser creates structured intent.
9. Engine requests and resolves a d20 check.
10. Combat starts on the Broken Watchtower map.
11. Engine resolves initiative, movement, cover, attacks, damage, conditions, and turn order.
12. AI narrator describes only confirmed results.
13. Private clues route only to the correct player.
14. Central display never shows secrets or private messages.
15. Parent can toggle Human-DM mode to approve, override, veto, soften, pause, or undo.
16. Session can be paused/resumed.
17. Recap is generated at the end.

Recommended Azure components:
- Azure Static Web Apps for frontend.
- Azure Container Apps for backend/orchestrator.
- Azure Web PubSub for realtime multiplayer.
- Azure Database for PostgreSQL Flexible Server.
- Azure Blob Storage for assets.
- Azure AI Speech for STT/TTS.
- Azure AI Foundry/model gateway for LLM orchestration.
- Azure Key Vault for secrets.
- Application Insights for observability.
- Azure AI Content Safety or equivalent for safety enforcement.

Start by producing:
1. A concrete technical architecture.
2. A phased backlog with tasks and dependencies.
3. A recommended repository structure.
4. Database migrations for the MVP schema.
5. Shared TypeScript types for events, commands, domain entities, and engine results.
6. Rules-engine implementation with unit tests.
7. Seed data files for Ashes of the Old Watch.
8. Minimal frontend routes for admin, join, player, and table.
9. Backend APIs and realtime event handling.
10. Text-loop AI orchestration first, then voice-loop integration.

Optimize for a working prototype where a family can play one complete session from lobby to recap.
```

---

## 30. Immediate Next Build Tasks

Start here:

1. Create monorepo and shared types.
2. Encode seed adventure as JSON.
3. Implement deterministic rules engine in isolation.
4. Write rules-engine unit tests.
5. Create PostgreSQL schema/migrations.
6. Implement session creation and join flow.
7. Implement event log and realtime event envelope.
8. Build table display and player terminal skeletons.
9. Add typed utterance → intent parser → engine → narration loop.
10. Add PTT/STT/TTS only after typed loop works.
11. Add Human-DM approval and undo.
12. Run full Ashes of the Old Watch playtest.

---

## 31. Final Product North Star

The long-term platform can become a rich AI-assisted tabletop RPG engine.

But the first milestone is simpler and more important:

> A parent and child can sit down, scan a QR code, pick heroes, speak to an AI Game Master, roll dice, fight on a shared map, discover a twist, and end the night with a saved story recap — without anyone needing to spend hours preparing or full-time DMing.
