FROM node:20-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# openssl requis par Prisma pour détecter la target d'engine sur Debian slim.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
# pnpm à la version épinglée dans package.json (packageManager).
RUN corepack enable

# Monorepo pnpm : manifestes d'abord (cache des dépendances), puis le code.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/game/package.json apps/game/
COPY packages/tournament/package.json packages/tournament/
COPY packages/engine/package.json packages/engine/
COPY packages/bots/package.json packages/bots/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
WORKDIR /app/apps/web
RUN npx prisma generate
RUN pnpm build

# Même image pour `web` (Next, port 3000), `game` (WebSocket, port 3001) et
# `migrate` (prisma migrate deploy) : ces deux derniers surchargent la commande
# (voir docker-compose.yml). L'image seule n'applique donc aucune migration.
EXPOSE 3000 3001
CMD ["pnpm", "start"]
