# La Rebelote ♠♥♦♣

Tournoi de belote en bar, par doublettes (de 6 à ~64), géré sur téléphone : **La Mêlée** (rondes à fenêtre glissante, sans revanche) puis deux tableaux à élimination directe, le **Tableau d’Atout** et le **Tableau de la Rebelote**. Les doublettes encodent leurs scores elles-mêmes (double validation), un grand écran fait l’ambiance, le staff tranche les litiges.

## Stack
- **Next.js 14** (App Router) + TypeScript, **Tailwind** (DA « Tapis vert & comptoir »)
- **PostgreSQL 16** + **Prisma** (vraies migrations versionnées, `prisma migrate deploy` au démarrage du conteneur)
- **SSE** pour le live (`/api/live/stream`), repli automatique en polling
- Déploiement : Docker Compose (`web` + `db`) derrière Caddy, port local **8094**

## Les interfaces
| URL | Pour qui | Contenu |
|---|---|---|
| `/` | Tout le monde (téléphone) | « Ma doublette » (table, adversaire, état), classement, parties du tour, tableaux, cagnotte. |
| `/d/{slug}` | Une doublette (PIN 5 chiffres) | Encoder « Nous / Eux », confirmer ou contester le score adverse, personnaliser (nom, couleur, symbole, joueurs), historique. |
| `/t/{n}` | QR posé sur la table | La partie en cours à cette table → PIN → page de la doublette. |
| `/ecran` | Grand écran TV | Appariements (figés 3 min en début de tour), classement, arbres, cagnotte, chrono, annonces plein écran. Double-clic = plein écran. |
| `/staff` | Organisateurs & arbitres | Tableau de bord + check-list, Tour, Parties (litiges), Doublettes, Tableaux, Config, Comptes. |
| `/qrcodes` | Staff | Cartes QR + PIN par doublette, chevalets QR par table, à imprimer. |

## Rôles
- **Organisateur** (`AdminUser`, email + mot de passe) : tout, dont générer/publier les tours, composer les tableaux, la config et les comptes.
- **Arbitre** (`Referee`, nom + PIN à 4 chiffres, **créé par un organisateur uniquement**) : suit les parties, tranche les litiges, inscrit des doublettes, gère le chrono.
- **Doublette** (`Team`, PIN à 5 chiffres stocké en clair, retrouvable par le staff) : encode et confirme ses scores, se personnalise.
- **Public** : lecture seule.

## Développement local
```bash
cp .env.example .env    # DATABASE_URL vers un Postgres local, JWT_SECRET
npm install
npx prisma migrate deploy
SEED_TEAMS=24 npx tsx prisma/seed.ts   # démo : JAMAIS en prod
npm run dev
```
Compte de démo du seed : `orga@rebelote.local` / `rebelote-demo`, arbitre « Arbitre » / `1234`.

## Tests
```bash
npm test            # fonctions pures, sans base (appariement ×1000 tournois, tableaux 2→64, cagnotte, scores…)
npm run test:db     # avec Postgres : concurrence, idempotence, droits, tournois complets (base <nom>_test recréée)
npm run test:load   # contre un serveur lancé : 80 SSE + un tour entier encodé en même temps
```

## Production
```bash
cp .env.example .env      # DB_PASSWORD, JWT_SECRET (jamais commité)
docker compose up -d --build
docker compose exec web npx tsx scripts/create-admin.ts toi@exemple.be "Prénom"
```
Voir `AGENTS.md` pour l’architecture, les choix et les écarts par rapport au handover.

## Déployé sur
https://belote.lambi-house.be
