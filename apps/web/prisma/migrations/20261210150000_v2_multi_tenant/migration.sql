-- v2 Phase 0 : comptes (Better Auth) + concours multi-tenant.
--
-- Décision de Romain (2026-12-10) : le concours présent en prod était un test.
-- Ses données (tournoi, doublettes, tours, parties, soumissions, activités,
-- arbitres, réglages) sont PURGÉES. Seuls les comptes organisateurs (AdminUser)
-- sont conservés : chacun devient un "user" Better Auth + un "account"
-- credential qui garde SON hash bcrypt (le mot de passe actuel reste valable).

-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('PUBLIC', 'UNLISTED', 'PRIVATE');

-- CreateEnum
CREATE TYPE "RegistrationMode" AS ENUM ('ONSITE', 'ONLINE', 'BOTH');

-- CreateEnum
CREATE TYPE "TournamentRoleKind" AS ENUM ('OWNER', 'CO_ORGANIZER', 'REFEREE');

-- CreateTable
CREATE TABLE "TournamentRole" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "TournamentRoleKind" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TournamentRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "username" TEXT,
    "displayUsername" TEXT,
    "region" TEXT,
    "ageConfirmedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- Reprise des AdminUser -> user + account (credential, hash bcrypt conservé).
-- Pseudo = nom affiché « slugifié » (suffixe si collision), modifiable dans /compte.
-- emailVerified = true : comptes organisateurs existants, de confiance (documenté).
WITH base AS (
  SELECT a.*,
         NULLIF(trim(both '-' from regexp_replace(lower(translate(a."displayName",
           'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ',
           'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY')), '[^a-z0-9]+', '-', 'g')), '') AS slug
  FROM "AdminUser" a
), named AS (
  SELECT b.*, left(coalesce(b.slug, 'orga'), 24) AS u,
         row_number() OVER (PARTITION BY left(coalesce(b.slug, 'orga'), 24) ORDER BY b."createdAt") AS rn
  FROM base b
)
INSERT INTO "user" ("id", "name", "email", "emailVerified", "username", "displayUsername", "ageConfirmedAt", "createdAt", "updatedAt")
SELECT n."id", n."displayName", lower(n."email"), true,
       CASE WHEN n.rn = 1 THEN n.u ELSE n.u || '-' || n.rn END,
       CASE WHEN n.rn = 1 THEN n.u ELSE n.u || '-' || n.rn END,
       NULL, n."createdAt", CURRENT_TIMESTAMP
FROM named n;

INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
SELECT 'acc_' || a."id", a."id", 'credential', a."id", a."passwordHash", a."createdAt", CURRENT_TIMESTAMP
FROM "AdminUser" a;

-- Purge des données de tournoi (cascade : Team, Round, Match, ScoreSubmission, Activity).
DELETE FROM "Tournament";
DELETE FROM "Referee";
DELETE FROM "Setting";

-- DropIndex
DROP INDEX "Referee_name_key";

-- AlterTable
ALTER TABLE "Referee" ADD COLUMN     "tournamentId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Tournament" DROP COLUMN "archivedAt",
ADD COLUMN     "clubId" TEXT,
ADD COLUMN     "duplicatedFromId" TEXT,
ADD COLUMN     "maxTeams" INTEGER,
ADD COLUMN     "ownerId" TEXT NOT NULL,
ADD COLUMN     "registrationMode" "RegistrationMode" NOT NULL DEFAULT 'ONSITE',
ADD COLUMN     "simulation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "slug" TEXT NOT NULL,
ADD COLUMN     "startsAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "venueAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "venueLat" DOUBLE PRECISION,
ADD COLUMN     "venueLng" DOUBLE PRECISION,
ADD COLUMN     "venueName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "visibility" "Visibility" NOT NULL DEFAULT 'UNLISTED';

-- DropTable
DROP TABLE "AdminUser";

-- CreateIndex
CREATE INDEX "TournamentRole_userId_idx" ON "TournamentRole"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TournamentRole_tournamentId_userId_key" ON "TournamentRole"("tournamentId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_username_key" ON "user"("username");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "session"("token");

-- CreateIndex
CREATE INDEX "session_userId_idx" ON "session"("userId");

-- CreateIndex
CREATE INDEX "account_userId_idx" ON "account"("userId");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "Referee_tournamentId_name_key" ON "Referee"("tournamentId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Tournament_slug_key" ON "Tournament"("slug");

-- CreateIndex
CREATE INDEX "Tournament_visibility_startsAt_idx" ON "Tournament"("visibility", "startsAt");

-- CreateIndex
CREATE INDEX "Tournament_ownerId_idx" ON "Tournament"("ownerId");

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentRole" ADD CONSTRAINT "TournamentRole_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentRole" ADD CONSTRAINT "TournamentRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Referee" ADD CONSTRAINT "Referee_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
