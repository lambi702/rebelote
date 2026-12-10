#!/bin/sh
set -e
cd /app/apps/web

echo "[entrypoint] applying pending Prisma migrations..."
npx prisma migrate deploy

echo "[entrypoint] starting Next.js..."
exec pnpm start
