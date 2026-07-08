# EpicWeaver

An Azure-hosted, voice-first AI Dungeon Master platform for family and small-group tabletop RPG play. A shared TV/table display shows the public game board while each player uses a phone as a private terminal. A deterministic rules engine owns all mechanics; the LLM only narrates confirmed results.

> MVP target: one excellent playable session of the original seed adventure **Ashes of the Old Watch** — lobby to recap.

See [AI-Dungeon-Master-MVP-Implementation-Plan.md](AI-Dungeon-Master-MVP-Implementation-Plan.md) for the authoritative specification.

## Stack

- **Monorepo:** pnpm workspaces + Turborepo
- **Frontend:** React 19 + Vite (`apps/web`) → Azure Static Web Apps
- **Backend:** Node.js + Fastify (`apps/api`) → Azure Container Apps
- **Database:** PostgreSQL (Flexible Server)
- **Realtime:** Azure Web PubSub
- **AI:** Azure AI Speech (STT/TTS) + configurable LLM gateway
- **IaC:** Bicep (`infra/bicep`)

## Layout

```
apps/
  api/            Fastify orchestrator + migrate/seed scripts
  web/            React + Vite (admin, join, player, table routes)
packages/
  shared-types/   Domain, engine, command, event, api, llm types
  rules-engine/   Deterministic dice/checks/combat/movement/conditions
  seed-content/   Ashes of the Old Watch JSON + typed loaders
infra/
  bicep/          Azure infrastructure
  scripts/        SQL migrations
```

## Getting started

```bash
# Prerequisites: Node 20+, pnpm (via corepack), Docker (for local Postgres)
corepack enable
pnpm install

# Build and test everything
pnpm build
pnpm test
pnpm typecheck

# Local database
docker compose up -d
cp .env.example .env   # DATABASE_URL points at the local container by default
export DATABASE_URL="postgres://epicweaver:epicweaver_dev@localhost:5432/epicweaver"
pnpm --filter @epicweaver/api migrate
pnpm --filter @epicweaver/api seed

# Run the API and web dev servers
pnpm --filter @epicweaver/api dev     # http://localhost:8080/health
pnpm --filter @epicweaver/web dev     # http://localhost:5173
```

## Deploying infrastructure

```bash
az group create -n epicweaver-rg -l eastus2
POSTGRES_PASSWORD='<strong-password>' \
  az deployment group create -g epicweaver-rg \
    -f infra/bicep/main.bicep -p infra/bicep/main.bicepparam
```

## Status

Phase 0 (scaffold, types, seed, schema, IaC) and Phase 1 (deterministic rules engine, 53 unit tests) are complete. Next: Phase 2 — session persistence and the event log.
