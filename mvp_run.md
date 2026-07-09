# Running the EpicWeaver MVP — "Ashes of the Old Watch"

This is the step-by-step guide to run the MVP **locally on your Mac** and play a full
session (lobby → recap) with a shared display (iPad) and player phones (iPhone).

> **Is this running locally?** Yes. Everything runs on your machine:
> - **Web app** (React/Vite) on `http://localhost:5173`
> - **API + realtime WebSocket** (Fastify) on `http://localhost:8080`
> - **PostgreSQL** in a local Docker container
>
> No Azure resources are required for the MVP. The LLM uses a built-in deterministic
> mock gateway and voice falls back to the browser's speech engine, so it works fully
> offline. (Azure AI Speech / a real LLM are optional upgrades — see the end.)

---

## 1. One-time setup

```bash
cd /Users/ericwilson/Projects/epicweaver/epicweaver

# Enable pnpm and install dependencies
corepack enable
pnpm install

# Start the local Postgres container
docker compose up -d

# Point the app at the local database
export DATABASE_URL="postgres://epicweaver:epicweaver_dev@localhost:5432/epicweaver"

# Create the schema and load the seed adventure
pnpm --filter @epicweaver/api migrate
pnpm --filter @epicweaver/api seed
```

---

## 2. Start the servers

Open **two terminals** (keep both running).

**Terminal A — API + realtime (port 8080):**

```bash
cd /Users/ericwilson/Projects/epicweaver/epicweaver
export DATABASE_URL="postgres://epicweaver:epicweaver_dev@localhost:5432/epicweaver"
pnpm --filter @epicweaver/api dev
# → EpicWeaver API listening on :8080
```

**Terminal B — Web app (port 5173):**

```bash
cd /Users/ericwilson/Projects/epicweaver/epicweaver
pnpm --filter @epicweaver/web dev
# → Local:   http://localhost:5173
```

Sanity check (in a third terminal): `curl http://localhost:8080/health` should return OK.

> **Testing on one machine? Use `localhost`.** The simplest way to try the MVP is to
> open every view in its own browser tab/window on the Mac using `http://localhost:5173`.
> All the URLs below use `localhost`.
>
> **Want real phones/iPad over Wi‑Fi?** Start the web server with `pnpm --filter
> @epicweaver/web dev -- --host`, then use `http://<your-mac-ip>:5173` (find it with
> `ipconfig getifaddr en0`). If the IP doesn't load, it's almost always the macOS
> firewall — allow incoming connections for `node` under System Settings → Network →
> Firewall. (Note: iPhone mic capture is blocked over plain `http` LAN; typed actions
> and voice‑out still work.)

---

## 3. Open each view (localhost)

### 1. Host / Game Master — start the session
Open the Admin studio and click **Start Session**:

- http://localhost:5173/admin

Starting a session creates a **session ID** and a **6-character room code** and drops
you onto the player view. Everything you need to build the other URLs is in that
player URL, e.g.:

```
http://localhost:5173/player/<SESSION_ID>?room=<ROOM_CODE>&nick=<name>
```

### 2. Table (shared display) — build the URL from the player URL
There is no button for this yet, so build it by hand. Take the player URL, change
`/player/` to `/table/`, keep the same `<SESSION_ID>` and `room=<ROOM_CODE>`, and drop
the `&nick=` part:

```
http://localhost:5173/table/<SESSION_ID>?room=<ROOM_CODE>
```

**Worked example** — from this player URL:

```
http://localhost:5173/player/bfae293c-e61f-4910-b84a-268848362e68?room=VXXPG7&nick=Grog
```

the Table URL is:

```
http://localhost:5173/table/bfae293c-e61f-4910-b84a-268848362e68?room=VXXPG7
```

The Table shows the public board, map, party, and narration (and speaks it aloud).
It never shows private info or secrets.

### 3. Players — join with the room code
Additional players open the **Join** page (path is `/join`) and enter the room code:

- http://localhost:5173/join

From there: enter a nickname → pick a starter hero → you land on your private
player terminal (character sheet, dice, push‑to‑talk, actions).

> **Known gap (backlog):** The Admin page can only *start* a new session — it can't
> list or rejoin running sessions yet, and it doesn't display ready-made Table/player
> links. Until that's built, copy the session ID + room code from the player URL as
> shown above. Tracked as a follow-up feature.

---

## 4. Play a session (lobby → recap)

1. **Lobby** — Host opens `/admin` and clicks **Start Session**; open the Table URL
   (built from the player URL as shown above) in another tab.
2. **Character select** — Each player opens `/join`, enters the room code, picks a hero
   (Guardian, Ember Adept, Frost Adept, Ranger, Shadow Scout, Rogue, or Warden — see
   [docs/character-system.md](docs/character-system.md)).
3. **Scene** — Host advances the scene; the Table narrates the opening.
4. **Play** — On a phone, type or hold-to-talk an action (e.g. *"I inspect the glowing
   cache for hidden runes"*). The engine resolves the check and the Table narrates the
   result out loud. Secrets never leak to the Table.
5. **Human‑DM (optional)** — A parent can toggle DM mode on their phone to approve,
   soften, veto, override, or undo any outcome before it reaches the Table.
6. **Recap** — On the Table, press **"Wrap up & Recap"** to generate the session
   summary and next‑time hook. Pause/resume and save/resume are supported at any time.

---

## 5. Stopping / resetting

```bash
# Stop the dev servers: Ctrl+C in Terminals A and B

# Stop the database (data is preserved)
docker compose down

# Full reset (wipes the database volume, then re-migrate + re-seed)
docker compose down -v && docker compose up -d
pnpm --filter @epicweaver/api migrate && pnpm --filter @epicweaver/api seed
```

---

## 6. Notes & optional upgrades

- **Fully offline by default.** The LLM is a deterministic mock and voice uses the
  browser's built-in text-to-speech, so no cloud keys are needed to play.
- **Real voice (Azure AI Speech):** set `SPEECH_KEY` and `SPEECH_REGION` in `.env`
  before starting the API to enable Azure STT/TTS.
- **Real LLM:** set `MODEL_GATEWAY_ENDPOINT`, `MODEL_GATEWAY_API_KEY`, and
  `MODEL_GATEWAY_DEPLOYMENT` to use an OpenAI-compatible model instead of the mock.
- **iPhone microphone:** browsers only allow mic capture over `https` or `localhost`.
  Over plain `http://192.168.4.52`, push-to-talk may be blocked — typed actions always
  work, and voice-out (narration on the Table) still plays.
- **Firewall:** if devices can't connect, allow incoming connections for Node on the
  Mac (System Settings → Network → Firewall).
