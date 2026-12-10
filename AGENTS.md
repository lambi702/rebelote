# AGENTS.md — La Rebelote

Tournoi de belote en bar (doublettes, 6 à ~64). Même stack et mêmes patterns que `ferme-trophy` (`/opt/ft`). Voir `/root/AGENTS.md` pour le contexte serveur partagé (Caddy, DNS, accès GitHub, persistance tmux).

**v2 (phase 0, branche `v2-phase0`)** : plateforme multi-concours avec comptes. Voir `docs/HANDOVER-plateforme.md`. Pas encore de moteur de jeu en ligne, de WebSocket ni de Redis.

## Structure (monorepo pnpm)
```
package.json, pnpm-workspace.yaml, pnpm-lock.yaml   # pnpm 10 via corepack (`corepack enable`)
apps/web/                 # l'app Next.js (@rebelote/web) : prisma/, src/, scripts/
packages/tournament/      # @rebelote/tournament : logique pure (ranking, pairing, bracket, prizes, validate-score, score-flow, config)
                          #   + scripts/test-tournament.ts (`pnpm test`)
packages/engine/          # @rebelote/engine : règles de la belote, PUR et importable dans le navigateur (voir « Moteur »)
packages/bots/            # @rebelote/bots : bots heuristiques Ginette / Dédé / Josiane (ne voient que la PlayerView)
Dockerfile, docker-compose.yml, docker-entrypoint.sh  # build depuis la racine
```
- `@rebelote/tournament` est importé en source TS (`@rebelote/tournament/ranking`, etc.) et transpilé par Next (`transpilePackages`). Aucune dépendance Prisma. Le déplacement n'a changé **aucune ligne** de logique ; la sortie de `pnpm test` est identique (hors la ligne de temps « pire temps … ms »).
- Pas de `packages/shared` : rien à partager pour l'instant.

## Commandes (racine)
```bash
corepack enable && pnpm install
pnpm dev | pnpm build | pnpm start          # → apps/web
pnpm typecheck                               # tsc --noEmit dans chaque paquet
pnpm test                                    # pur, sans base
pnpm test:engine                             # moteur : règles + 100 000 donnes aléatoires (~2 min ; DEALS=20000 pour aller vite)
pnpm test:bots                               # tournoi de 2 000 parties entre bots (GAMES=600 pour aller vite)
TEST_DATABASE_URL=postgresql://…/rebelote_test pnpm test:db
BASE_URL=http://127.0.0.1:3123 pnpm test:load
pnpm --filter @rebelote/web exec prisma migrate dev --name xxx
```
Si `tsx` échoue en `EMFILE` (Better Auth charge beaucoup de modules), monter la limite : `ulimit -n 65536`.

## Moteur de jeu (`packages/engine`, phase 1)
- Contrat figé dans `src/types.ts` + signatures de `src/index.ts` ; conventions (graines, replay, redistribution, réserve) en tête de `src/index.ts`. Belote classique sans annonces (`announcements: true` lève une erreur).
- **Graines** : `initialState(rules, gameSeed, dealer)` mélange avec `dealSeed(gameSeed, 1)` ; donne suivante = `nextDeal(state, dealSeed(gameSeed, state.dealNumber + 1))`. `replay` fait pareil avant chaque action. Redistribution (tous passent deux fois) gérée dans `apply`, sans graine externe.
- Pur : pas de `node:crypto` (sha256 et xoshiro128** en TS), pas de `Math.random`, pas de date. `apply` ne mute jamais l'entrée (partage structurel : ne pas muter un état rendu).
- Exports en plus du contrat : `legalCards`, `sortHand`, `cardPoints`, `cardStrength`, `trickWinner`, `fullDeck`, `sha256`, `xoshiro128ss`. `PlayerView.tricks?` (plis de la donne, publics) sert au comptage des bots.
- Règles à retenir : on doit couper/surcouper sauf partenaire maître ; si on ne peut pas surcouper, on sous-coupe quand même (jouer atout) ; à l'atout on monte si possible, même sur le partenaire.
- Bots (`@rebelote/bots`) : `chooseAction(view, 'ginette' | 'dede' | 'josiane', rng?)`. Seuils d'enchères de Josiane réglés avec `packages/bots/scripts/duel.ts`.

## Déploiement
- Dossier `/opt/rebelote`, repo `lambi702/rebelote` (public, comme ferme-trophy). Déployé le 2026-12-09. La clé GitHub du serveur (`/root/.ssh/id_ed25519_github`) est une clé du **compte** lambi702 : elle a déjà accès au dépôt, et GitHub refuse de la rajouter comme deploy key (« key is already in use »).
- Bloc Caddy ajouté en fin de `/etc/caddy/Caddyfile` (sauvegarde : `/etc/caddy/Caddyfile.bak-2026-12-09-avant-rebelote`), sans `encode` pour ne pas gêner le SSE.
- Docker Compose `web` + `db` (Postgres 16), **`127.0.0.1:8094:3000`** (8093 est déjà pris par godseye, 8095–8099 par finance/twin). Servi par le Caddy système sur **https://belote.lambi-house.be** (enregistrement A chez Hostinger, voir `/root/AGENTS.md`).
- `.env` : `DB_PASSWORD`, `JWT_SECRET`, et depuis la v2 `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` ; facultatifs `SMTP_*`, `GOOGLE_*`, `APPLE_*` (jamais commité, voir `.env.example`).
- `docker-entrypoint.sh` fait `cd apps/web`, applique `prisma migrate deploy` puis lance Next. Pas de daemon (contrairement à FT).
- Comptes : chacun s'inscrit sur `/connexion`. En ligne de commande (sans SMTP, email marqué vérifié) : `docker compose exec web sh -c 'cd /app/apps/web && npx tsx scripts/create-admin.ts email "Prénom" [pseudo]'`.

```bash
docker compose build web && docker compose up -d web       # déployer un changement
```

### Passage v1 → v2 (à faire une fois)
1. Sauvegarde : `docker compose exec db pg_dump -U rebelote -Fc rebelote > /root/backups/rebelote/avant-v2-$(date +%F-%H%M).dump`.
2. Ajouter au `.env` : `BETTER_AUTH_SECRET=$(openssl rand -hex 32)` et `BETTER_AUTH_URL=https://belote.lambi-house.be` (SMTP/Google/Apple plus tard).
3. `docker compose build web && docker compose up -d web` : l'entrypoint applique `20261210150000_v2_multi_tenant`.
4. Vérifier : connexion sur `/connexion` avec l'email et le mot de passe v1 de l'organisateur, puis « Organiser un concours ».
La migration **purge les données de tournoi** (voir écart 13) et garde les organisateurs.

## Architecture clé (reprise de FT, non négociable)
Chemins relatifs à `apps/web/` sauf mention.
- **Aucun agrégat stocké** (victoires, diff, classement, exempts déjà reçus) : tout est recalculé dans `getLiveState(tournamentId)` (`src/lib/live.ts`) à partir des matchs, avec un cache 1,5 s **par concours** sur `globalThis` (`src/lib/live-cache.ts`, LRU 200 concours). Appeler `invalidateLive(tournamentId)` après **toute** écriture.
- **Un seul flux live par concours** : `/api/concours/{slug}/live` + `/live/stream` (SSE, diff toutes les 2 s, ping 20 s, repli polling dans `src/lib/useLive.ts`). Le staff ajoute `/api/concours/{slug}/staff/overview`.
- **Logique de tournoi en fonctions pures** dans `packages/tournament/src/` — aucune dépendance Prisma, testées par `pnpm test`. `src/lib/engine.ts` ne fait que les orchestrer dans des transactions ; **chaque fonction prend `tournamentId`** et `applyScore` vérifie que la partie appartient au concours (404 sinon).
- **Multi-tenant** : toute route `api/concours/[slug]/*` passe par `withConcours()` (`src/lib/api-helpers.ts`) ; droits via `requireOrganizer()` (OWNER, CO_ORGANIZER) ou `requireStaffOf()` (+ REFEREE et arbitres PIN). Création/duplication : `src/lib/concours.ts`.
- **Verrous** : toute opération de structure (générer, publier, composer, réinitialiser) prend `SELECT … FOR UPDATE` sur la ligne `Tournament` **du concours concerné** (les concours ne se bloquent pas entre eux) ; tout encodage de score prend `SELECT … FOR UPDATE` sur le `Match`. L'idempotence (`clientRequestId` unique) est vérifiée **après** le verrou, avec un filet `P2002`.
- **Annonces « une seule fois »** : les dernières confirmations d'un tour arrivent souvent ensemble. L'annonce de fin de tour réserve une clé unique `once:<tournoi>:swiss-<n>` dans `Setting` (le premier gagne, les autres reçoivent P2002) ; la fin de tournoi passe par un `updateMany` conditionnel sur `phase = BRACKETS`. Ces clés sont effacées par « Effacer les tours » / « Tout effacer ». Testé (`npm run test:db`, « Fin de tour simultanée »).
- **Rouvrir une partie après la fin** remet le tournoi en `BRACKETS` (ou `SWISS` s'il n'y a pas eu de tableaux) : il se termine de nouveau tout seul à la revalidation.
- **Soft delete** : rouvrir une partie annule (`cancelledAt`) ses `ScoreSubmission` sans les effacer, et ajoute une ligne `REOPEN`. `ScoreSubmission` est append-only.
- **Comptes** : Better Auth (`src/lib/accounts.ts`, routes `/api/auth/*`, cookie `rb.session_token`). Rôles par concours dans `TournamentRole` (OWNER, CO_ORGANIZER, REFEREE).
- **Sessions PIN par concours** (`src/lib/auth.ts`) : `rb_ref_<tournamentId>` (arbitre sans compte, 14 h) et `rb_team_<tournamentId>` (doublette, 24 h), JWT signés avec `tid` vérifié : un jeton d'un concours est refusé sur un autre, même renommé.

## Règles métier (où regarder)
- **Appariement** (`pairing.ts`) : glouton depuis le haut avec retour arrière, échecs mémorisés (sous-ensembles déjà prouvés impossibles), budget de 200 000 nœuds ; si rien sans revanche dans la fenêtre W, on élargit W ; si toujours rien, on minimise le nombre de revanches. Déterministe. Mesuré sur 1 000 tournois simulés : pire cas ~1 ms, 99 % des paires dans la fenêtre.
- **Tour 1** : tirage au sort (crypto), qui fixe aussi `seedOrder` (dernier départage, stable).
- **R** = ceil(log2 N) + 1 borné à [3, 7] et ≤ N − 1, modifiable dans la config.
- **Verrou de tour** : pas de tour n+1 tant que le tour n n'est pas entièrement validé. La prévisualisation est invisible du public jusqu'à publication.
- **Tableaux** (`bracket.ts`) : têtes de série classiques (1 et 2 ne se croisent qu'en finale), exempts aux meilleures têtes de série, petite finale, vagues (Atout sur les tables basses, Rebelote après), option `eagerBracket`.
- **Classement final** : places du Tableau d'Atout, puis de la Rebelote, puis le reste au classement de la Mêlée, puis les abandons. Les ex-aequo d'un même tour d'élimination sont départagés par la Mêlée.
- **Simulation** (`Tournament.simulation`, par concours) : remplit des scores plausibles à chaque publication. **Doit rester OFF en prod** — la check-list du tableau de bord le signale en rouge.

## ⚠️ Écarts volontaires par rapport au handover
1. **Vraisemblance : 160 points/donne minimum au lieu de 162.** Beaucoup de bars notent les scores arrondis à la dizaine ; 162 × 12 = 1944 rejetterait un total de 1940 parfaitement honnête. C'est un **avertissement** (« Vous êtes sûrs ? »), pas un refus ; le max reste 272/donne (+1 donne en tableau pour départager).
2. **Chrono global sur `Tournament`** (`timerLabel`, `timerStartedAt`, `timerDurationSec`, `timerPausedAt`, `timerPausedSec`) au lieu d'un chrono par `Round` : un seul chrono est affiché à la fois (tour de Mêlée ou vague), et une vague couvre deux rounds (Atout + Rebelote).
3. **Petite finale = `Match.isThirdPlace` dans le bracket `MAIN`**, pas d'enum `THIRD_PLACE` : elle est alimentée par `loserNextMatchId` des demies et se joue dans la même vague que la finale. Pas de petite finale si une demie est un exempt (cas n = 3).
4. **`Team.pin` unique par tournoi** (`@@unique([tournamentId, pin])`) et non global, pour que l'archivage (qui crée un nouveau tournoi) n'empêche pas de réutiliser des PIN. Toujours **en clair**, retrouvable par le staff (`GET /api/teams`, jamais sans authentification).
5. **Pas de `Team.hadBye` ni de `Round.wave`** : les exempts déjà reçus se recalculent depuis les matchs (pas d'agrégat stocké) et la vague = le numéro de tour dans chaque tableau.
6. **`Match.calledAt`** : marque une partie de tableau appelée en avance (`eagerBracket`) alors que son tour n'est pas publié. Une partie est jouable si `round.publishedAt` OU `calledAt`.
7. **Composition des tableaux stockée en brouillon** (`Tournament.bracketDraft`, JSON `{ main: ids[], losers: ids[] }`) jusqu'à la publication ; l'orga peut échanger des têtes de série.
8. **Cagnotte avec moins de doublettes que de places primées** (ex. 6 doublettes, grille sur 8 places) : les places impossibles sont retirées et leur part redistribuée au prorata des autres (avertissement affiché). Tout est arrondi à l'euro inférieur, le reliquat va au 1er. Le prix du vainqueur de la Rebelote est rattaché au champion de ce tableau.
9. **Archivage** (v1) : remplacé en v2 par « Dupliquer ce concours » (écart 16).
10. **Doublette en retard** : acceptée tant que le tour 2 n'est pas publié, elle démarre à 0 victoire. L'option « défaite par forfait pour les tours manqués » n'est pas implémentée (V2 si besoin).
11. **Cookie `secure` uniquement si `NODE_ENV=production`** (pour pouvoir tester en HTTP local).
12. **Arbitres : nom + PIN 4 chiffres, créés par un organisateur uniquement** (`/concours/{slug}/staff/comptes`). `/api/concours/{slug}/referee/login` **vérifie seulement** : ne jamais y réintroduire d'auto-création (c'est le trou de sécurité corrigé dans FT).

### v2 — phase 0
13. **Migration v1 → v2 avec purge** (décision de Romain, 2026-12-10 : le concours en prod était un test). `20261210150000_v2_multi_tenant` copie chaque `AdminUser` en `user` + `account` (fournisseur `credential`, **hash bcrypt recopié tel quel**, `emailVerified = true`, pseudo dérivé du nom avec suffixe en cas de collision), **vide** `Tournament` (et donc doublettes, tours, parties, soumissions, activités), `Referee` et `Setting`, puis supprime `AdminUser`. Testée sur une copie de `pre-v2-2026-12-10-1411.dump` : le compte survit avec un hash identique, et un compte témoin v1 se connecte avec son ancien mot de passe. Les anciennes URL (`/staff/*`, `/ecran`, `/qrcodes`, `/t/{n}`) redirigent vers le dernier concours de l'utilisateur (ou l'unique concours, sinon `/mes-concours` ou `/connexion`) ; elles ne plantent pas.
14. **Better Auth hache en bcrypt** (et non scrypt, son défaut) pour garder les mots de passe v1 sans réinitialisation.
15. **`Setting.simulation` devient la colonne `Tournament.simulation`**. `Setting` ne sert plus qu'aux clés « once » (préfixées par l'id du concours).
16. **« Dupliquer ce concours »** remplace l'archivage : même config, lieu et visibilité, date + 1 mois, co-organisateurs et arbitres PIN repris (mêmes noms, mêmes PIN), sans doublettes ni tours. Celui qui duplique devient OWNER ; l'ancien propriétaire devient CO_ORGANIZER. Un concours PUBLIC redevient UNLISTED si l'email de celui qui duplique n'est pas vérifié. Plus de « concours actif » : tout est adressé par slug.
17. **PUBLIC exige un email vérifié.** Sans SMTP, pas de vérification possible : on crée en UNLISTED (lien direct) ou PRIVATE. Les comptes créés par `create-admin.ts` ou repris de v1 sont vérifiés d'office.
18. **PRIVATE** : page, live, SSE et inscription en ligne invisibles (404) sauf pour le staff du concours et les doublettes déjà connectées par PIN. UNLISTED : tout est visible par lien, seulement absent de l'annuaire et `noindex`.
19. **Case « 16 ans »** : vérifiée côté serveur pour l'inscription email (`hooks.before` sur `/sign-up/email`). Pour Google/Apple, l'UI exige la case en mode inscription mais le serveur ne peut pas la contrôler ; `ageConfirmedAt` est posé à la création du compte. Le lien magique **ne crée pas de compte** (`disableSignUp`), donc pas de contournement par ce biais.
20. **Pseudo** : `^[a-z0-9][a-z0-9_.-]{2,23}$`, en minuscules, unique ; profil public `/joueur/{pseudo}` (nom affiché, région, concours publics organisés). Pas d'avatar.
21. **Suppression de compte = anonymisation** : nom « Joueur supprimé », email et pseudo remplacés, sessions, méthodes de connexion et **rôles** effacés. Les concours dont il était propriétaire restent (résultats publics), `ownerId` inchangé : un co-organisateur peut continuer, mais personne ne peut plus ajouter de co-organisateur (à traiter en phase 1 : transfert de propriété).
22. **Supprimer un concours** : OWNER uniquement, et seulement avant la publication du premier tour.
23. **Préréglages de l'assistant** : « Concours classique 4 × 12 donnes » = 4 tours de Mêlée en 12 donnes sans tableaux (classement à la Mêlée) ; « Mêlée + tableaux » = config v1 par défaut ; « Personnalisé » n'expose que mode/donnes/tours/minutes/tableaux/points ; tout le reste se règle dans Config.
24. **Lieu** : nom + adresse en texte ; `venueLat`/`venueLng` existent mais ne sont pas saisis (pas de carte ni de recherche par distance en phase 0). L'annuaire `/concours` filtre par date seulement.
25. **Inscription en ligne** (modes ONLINE ou BOTH, phase SETUP, avant le complet `maxTeams`) : nom libre sans compte, le PIN est affiché une seule fois et la session doublette est ouverte ; limite 10 inscriptions par IP et par heure (mémoire du process). Le staff peut toujours inscrire au comptoir.
26. **Affiche A4** : page imprimable (`/concours/{slug}/affiche`) avec QR vers la page du concours ; pas d'image pour les réseaux sociaux.
27. **Le seed ne purge plus tout** : il recrée le seul concours `demo` (et le compte de démo), sans toucher aux autres concours ni comptes. Toujours **jamais en prod**.
28. **Ajout de rôles par pseudo** : la personne crée d'abord son compte. Le propriétaire ajoute arbitres et co-organisateurs, un co-organisateur ajoute seulement des arbitres.

Questions ouvertes du handover, défauts pris : belote classique ; Mêlée en 12 donnes, tableaux en 1001 points ; consolante (pas de double élimination, mais `loserNextMatchId` la permettrait) ; cagnotte en argent avec lots en nature possibles (avertissement loi belge dans la config) ; nom « La Rebelote », domaine à confirmer.

## Tests
- `pnpm test` : pur, sans base (paquet `@rebelote/tournament`, 23 674 assertions). Appariement (N 4→64, 1 000 tournois avec abandons, force brute N ≤ 10 pour le minimum de revanches, déterminisme, fenêtre), classement, tableaux (n 2→64 joués jusqu'au bout), cagnotte, scores, flux à deux clés.
- `pnpm test:db` : base `<db>_test` **recréée à chaque fois** (refuse de tourner sur une base dont le nom ne finit pas par `_test`). 32 soumissions simultanées (accord → VALIDATED, désaccord → DISPUTED), idempotence, droits, litige, réouverture, tournois complets 6/13/24 doublettes. v2 (`scripts/test-helpers.ts`, routes API appelées en direct avec de vrais cookies) : comptes (case 16 ans, pseudo unique, connexion d'un compte repris en bcrypt), deux concours en parallèle sans fuite (live, scores, sessions doublette et arbitre refusées sur l'autre, jetons renommés), droits par rôle, duplication, concours privé, inscription en ligne, cache par concours, simulation par concours, anonymisation. 225 assertions.
- `pnpm test:load` : contre un serveur lancé (`BASE_URL`, `SLUG=demo`), 80 SSE + tout un tour encodé en même temps (avec renvois en double), latences affichées.

## Charge
Mesuré le 2026-12-09 en local (`next start` + Postgres 16 en Docker, 32 doublettes) : 80 clients SSE, 16 propositions simultanées puis 16 confirmations simultanées (+ 8 renvois en double) → tout validé, aucun doublon, encodage médiane 56 ms / p95 60 ms, `/api/live` sous charge médiane 17 ms / p95 20 ms, chaque client SSE reçoit la mise à jour. À refaire sur le VPS après le premier déploiement.
v2, 2026-12-10, image Docker `rebelote-v2-check` contre un Postgres jetable, même scénario : tout vert, encodage médiane 659 ms / p95 1 157 ms, `/api/live` médiane 210 ms / p95 307 ms (machine partagée et chargée au moment de la mesure, à refaire à froid).

## Rejouer la démo — ⚠️ jamais en prod
```bash
SEED_TEAMS=24 pnpm --filter @rebelote/web seed
```
Recrée le concours `/concours/demo` (organisateur `orga@rebelote.local` / `rebelote-demo`, arbitre `Arbitre` / `1234`). En prod, utiliser la zone sensible de `/concours/{slug}/staff/config` : « Effacer les tours » (garde les doublettes), « Tout effacer » (garde rôles et config), « Dupliquer ce concours ».

## Git
```bash
git add -A && git commit -m "..." && git push
```
