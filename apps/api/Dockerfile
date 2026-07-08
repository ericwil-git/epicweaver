# EpicWeaver API — multi-stage build for Azure Container Apps.
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

# --- Install dependencies (workspace-aware) ---
FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/rules-engine/package.json packages/rules-engine/
COPY packages/seed-content/package.json packages/seed-content/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile=false

# --- Build ---
FROM deps AS build
COPY . .
RUN pnpm --filter @epicweaver/shared-types build \
 && pnpm --filter @epicweaver/rules-engine build \
 && pnpm --filter @epicweaver/seed-content build \
 && pnpm --filter @epicweaver/api build

# --- Runtime ---
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/apps/api
EXPOSE 8080
CMD ["node", "dist/index.js"]
