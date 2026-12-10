# La Rebelote ♠♥♦♣

Tournoi de belote en bar, par doublettes (de 6 à ~64), géré sur téléphone : **La Mêlée** (rondes à fenêtre glissante, sans revanche) puis deux tableaux à élimination directe, le **Tableau d’Atout** et le **Tableau de la Rebelote**. Les doublettes encodent leurs scores elles-mêmes (double validation), un grand écran fait l’ambiance, le staff tranche les litiges.

## Stack
- Monorepo **pnpm** : `apps/web` (Next.js 14 App Router + TypeScript, Tailwind, DA « Tapis vert & comptoir ») et `packages/tournament` (logique de tournoi pure)
- **PostgreSQL 16** + **Prisma** (migrations versionnées, `prisma migrate deploy` au démarrage du conteneur)
- **Better Auth** pour les comptes (email + mot de passe ; lien magique, Google et Apple activés par variables d'environnement)
- **SSE** pour le live, repli automatique en polling
- Déploiement : Docker Compose (`web` + `db`) derrière Caddy, port local **8094**

## Les interfaces
| URL | Pour qui | Contenu |
|---|---|---|
| `/` | Tout le monde | Accueil : organiser un concours, prochains concours publics. |
| `/concours` | Tout le monde | Annuaire des concours publics à venir, filtre par date. |
| `/concours/nouveau` | Compte connecté | Assistant en 4 écrans : infos, format (préréglages), inscriptions, cagnotte ou lots. |
| `/mes-concours`, `/compte` | Compte connecté | Ses concours ; profil, mot de passe, export des données, suppression. |
| `/joueur/{pseudo}` | Tout le monde | Profil public minimal. |
| `/concours/{slug}` | Public, doublettes | Infos, inscription en ligne, « Ma doublette », classement, parties, tableaux, cagnotte. |
| `/d/{slug}` | Une doublette (PIN 5 chiffres) | Encoder « Nous / Eux », confirmer ou contester, personnaliser, historique. |
| `/concours/{slug}/t/{n}` | QR posé sur la table | La partie en cours à cette table → PIN → page de la doublette. |
| `/concours/{slug}/ecran` | Grand écran TV | Appariements, classement, arbres, cagnotte, chrono, annonces. Double-clic = plein écran. |
| `/concours/{slug}/staff` | Organisateurs & arbitres | Tableau de bord, Tour, Parties, Doublettes, Tableaux, Config, Comptes. |
| `/concours/{slug}/qrcodes`, `/affiche` | Staff | Cartes QR + PIN, chevalets ; affiche A4 imprimable. |

## Rôles (par concours)
- **Propriétaire** (OWNER) et **co-organisateur** (CO_ORGANIZER), avec un compte : tout, dont générer et publier les tours, composer les tableaux, la config, les arbitres et la duplication.
- **Arbitre** : soit un compte avec le rôle REFEREE, soit nom + PIN à 4 chiffres **créé par un organisateur**. Suit les parties, tranche les litiges, inscrit des doublettes, gère le chrono. Ne publie rien.
- **Doublette** (PIN à 5 chiffres, sans compte) : encode et confirme ses scores, se personnalise.
- **Public** : lecture seule (sauf concours privé).

## Développement local
```bash
corepack enable && pnpm install
cp .env.example .env          # DATABASE_URL, JWT_SECRET, BETTER_AUTH_SECRET, BETTER_AUTH_URL=http://127.0.0.1:3000
cp .env apps/web/.env         # Prisma et Next lisent apps/web/.env
pnpm --filter @rebelote/web exec prisma migrate deploy
SEED_TEAMS=24 pnpm --filter @rebelote/web seed    # démo : JAMAIS en prod
pnpm dev
```
Démo : `/concours/demo`, organisateur `orga@rebelote.local` / `rebelote-demo`, arbitre « Arbitre » / `1234`.

## Tests
```bash
pnpm test         # fonctions pures, sans base (appariement ×1000 tournois, tableaux 2→64, cagnotte, scores…)
TEST_DATABASE_URL=postgresql://…/rebelote_test pnpm test:db   # concurrence, idempotence, droits, multi-concours, comptes
BASE_URL=http://127.0.0.1:3123 pnpm test:load                 # 80 SSE + un tour entier encodé en même temps
pnpm typecheck
```

## Production
```bash
cp .env.example .env      # DB_PASSWORD, JWT_SECRET, BETTER_AUTH_SECRET, BETTER_AUTH_URL (jamais commité)
docker compose up -d --build
```
Puis créer son compte sur `/connexion`. Voir `AGENTS.md` pour l'architecture, le passage v1 → v2, les choix et les écarts par rapport au handover.

## Déployé sur
https://belote.lambi-house.be
