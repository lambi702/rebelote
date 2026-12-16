# AGENTS.md — La Rebelote

Tournoi de belote en bar (doublettes, 6 à ~64). Même stack et mêmes patterns que `ferme-trophy` (`/opt/ft`). Voir `/root/AGENTS.md` pour le contexte serveur partagé (Caddy, DNS, accès GitHub, persistance tmux).

**v2** : plateforme multi-concours avec comptes (phase 0, branche `v2-phase0`) et **jeu en ligne entre amis** (phase 1, branche `phase1` : `packages/engine`, `packages/bots`, `packages/shared`, `apps/game`). Voir `docs/HANDOVER-plateforme.md`. Pas encore de Redis (un seul process de jeu, écart 30).

## Structure (monorepo pnpm)
```
package.json, pnpm-workspace.yaml, pnpm-lock.yaml   # pnpm 10 via corepack (`corepack enable`)
apps/web/                 # l'app Next.js (@rebelote/web) : prisma/ (schéma partagé avec game), src/, scripts/
apps/game/                # @rebelote/game : serveur de jeu WebSocket autoritaire (lib ws), une table = un acteur en mémoire
packages/tournament/      # @rebelote/tournament : logique pure (ranking, pairing, bracket, prizes, validate-score, score-flow, config)
                          #   + scripts/test-tournament.ts (`pnpm test`)
packages/engine/          # @rebelote/engine : règles de la belote, PUR et importable dans le navigateur (voir « Moteur »)
packages/bots/            # @rebelote/bots : bots heuristiques Ginette / Dédé / Josiane (ne voient que la PlayerView)
packages/shared/          # @rebelote/shared : protocole WS (types + zod), personnages des bots, messages rapides, aides de règles
Dockerfile, docker-compose.yml  # build depuis la racine
```
- `@rebelote/tournament` est importé en source TS (`@rebelote/tournament/ranking`, etc.) et transpilé par Next (`transpilePackages`). Aucune dépendance Prisma. Le déplacement n'a changé **aucune ligne** de logique ; la sortie de `pnpm test` est identique (hors la ligne de temps « pire temps … ms »).
- `@rebelote/engine` et `@rebelote/shared` sont purs et importés tels quels par le navigateur (`transpilePackages`) et par `apps/game` (tsx).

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
TEST_DATABASE_URL=postgresql://…/rebelote_test pnpm test:game   # serveur de jeu de bout en bout (~4 min, dont 30 s de coupure)
pnpm dev:game                                # serveur de jeu en local (GAME_PORT, défaut 3001)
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

## Jeu en ligne (`apps/game` + `/table/{code}`, phase 1)
Parcours : accueil → « Jouer avec des amis » (`POST /api/jeu/tables`, 1001 ou 501, option chrono) → `/table/{code}` (salle d'attente : 4 sièges en face-à-face, lien + QR + Partager, bots au choix, l'hôte lance) → partie → « Revanche » (nouvelle table, mêmes sièges, démarre seule quand tous les humains l'ont rejointe).
- **Identité** (`apps/web/src/lib/game-identity.ts`) : compte Better Auth **ou invité** (prénom seul, cookie httpOnly `rb_guest` = JWT `{gid, name}` 1 an, prénom aussi en localStorage). `playerId` = `u:<userId>` ou `g:<guestId>`.
- **Ticket WS** : `POST /api/jeu/ticket` → JWT HS256 2 min (`aud rebelote-game`, `iss rebelote-web`, secret `GAME_TICKET_SECRET`, défaut `JWT_SECRET`), passé en `?ticket=` à `wss://…/ws`. Aucun cookie n'est lu par le serveur de jeu. `wsUrl` vide = même origine (Caddy) ; `GAME_WS_URL` le force en dev.
- **Serveur** (`apps/game/src`) : `server.ts` (HTTP `/health` + upgrade `/ws`, heartbeat 20 s, anti-flood 120 msg / 5 s, payload max 4 Ko), `table.ts` (l'acteur), `store.ts` (Prisma), `bots.ts`, `seeds.ts`. Toutes les mutations d'une table passent par `Table.run()` (file de promesses : une à la fois, minuteries comprises).
- **Persistance** : `Game` (code, graine secrète, rules, donneur, statut, revanche), `GameSeat` (compte / invité / bot), `GameEvent` (append-only, PK `(gameId, seq)`). Web crée `Game` + le siège de l'hôte ; ensuite **seul game écrit**. Règle d'or : `apply` (moteur) → **INSERT GameEvent** → remplacement de l'état → diffusion. Si l'INSERT échoue, rien n'est diffusé (le joueur reçoit INTERNAL + l'état, un bot réessaie dans 2 s). Si le seq existe déjà (P2002 : un second process écrit la même partie, ce qui ne doit pas arriver), la table rattrape le journal depuis la base au lieu de boucler.
- **Journal** : actions moteur `PASS`/`TAKE`/`PLAY` (avec `by: 'away' | 'timeout'` si un bot a joué pour un humain) et `NEXT_DEAL` (donne suivante après « Continuer » de tous ou 8 s + 1,1 s de pli). Replay = `initialState(rules, graine, donneur)` puis `apply` / `nextDeal(dealSeed(graine, n+1))` : mêmes conventions que `engine.replay`. Au démarrage, toutes les parties `PLAYING` sont rechargées par replay ; les humains ont 60 s de grâce pour revenir.
- **Protocole** (`packages/shared/src/protocol.ts`, zod) : client → `join`, `sit`/`stand`/`setBot`/`start`, `bid`/`play` (avec `actionSeq` = dernier seq connu : doublon ou action périmée → `STALE` + état complet, jamais rejoué), `continue`, `quickChat`, `rematch`, `resync`, `ping`. Serveur → `welcome`, `state` (vue complète), `event` (seq, événement public, nouvelle vue), `table` (méta sans seq : sièges, connexions, chronos), `chat`, `nudge`, `error`, `pong`. Trou de seq côté client → `resync`.
- **Vues** : chaque connexion reçoit `viewFor(state, son siège)` (ou `spectator`) ; jamais `hands` ni `stock`. Testé.
- **Déconnexion** : 60 s de grâce (le jeu attend, les autres voient « Déconnecté · 42 s »), puis Ginette joue à sa place (badge robot) jusqu'à son retour ; la reconnexion renvoie la vue complète. **Sans chrono** par défaut : rappel doux (`nudge`, vibration) toutes les 25 s. **Avec chrono** : 3 min + 5 s par action, temps écoulé → Ginette joue le coup.
- **Bots** : `chooseAction(viewFor(state, siège), niveau)` après 600–1200 ms (+1,1 s après un pli complet), revalidé par `apply` ; filet = première action légale (journalisé).
- **Mélange vérifiable** : `TableInfo.deal.commitment = sha256(dealSeed(graine, n))` publié dès la distribution, `seed` (graine de DONNE) révélé en fin de donne ; le client recalcule le sha256 (« Donne vérifiable ✓ »). La graine de PARTIE n'est jamais révélée (elle donnerait les donnes suivantes).
- **Écran** (`apps/web/src/components/game/`) : `cards.tsx` (jeu SVG maison, figures « bistrot », option 4 couleurs), `avatars.tsx` (les Habitués), `Lobby.tsx`, `GameTable.tsx`, `Hand.tsx` (1er tap = la carte se lève, 2e tap ou glisser vers le haut = elle part ; carte grisée → explication « Tu dois fournir ♣ »), `overlays.tsx` (fin de donne, fin de partie, dernier pli, feuille de marque, messages rapides, menu). Connexion : `src/lib/game/useGame.ts` ; sons WebAudio, vibration, Wake Lock : `src/lib/game/fx.ts`.

## Déploiement
- Dossier `/opt/rebelote`, repo `lambi702/rebelote` (public, comme ferme-trophy). Déployé le 2026-12-09. La clé GitHub du serveur (`/root/.ssh/id_ed25519_github`) est une clé du **compte** lambi702 : elle a déjà accès au dépôt, et GitHub refuse de la rajouter comme deploy key (« key is already in use »).
- Bloc Caddy ajouté en fin de `/etc/caddy/Caddyfile` (sauvegarde : `/etc/caddy/Caddyfile.bak-2026-12-09-avant-rebelote`), sans `encode` pour ne pas gêner le SSE.
- Docker Compose `migrate` (one-shot) + `web` + `game` + `db` (Postgres 16), web sur **`127.0.0.1:8094:3000`**, game sur **`127.0.0.1:8092:3001`** (8093 est déjà pris par godseye, 8095–8099 par finance/twin). Servi par le Caddy système sur **https://belote.lambi-house.be** (enregistrement A chez Hostinger, voir `/root/AGENTS.md`).
- `.env` : `DB_PASSWORD`, `JWT_SECRET`, et depuis la v2 `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` ; facultatifs `SMTP_*`, `GOOGLE_*`, `APPLE_*` (jamais commité, voir `.env.example`).
- **Migrations** : le service `migrate` applique `prisma migrate deploy` puis s'arrête (`Exited (0)` est son état normal). `web` et `game` en dépendent (`service_completed_successfully`) : ils ne démarrent jamais sur une base en retard (c'était l'erreur P2021 du 2026-12-10). Pas de daemon (contrairement à FT).
- **Une seule image**, `<projet>-app` (`rebelote-app` en prod), construite par `migrate` seul et réutilisée par `web` et `game`, qui surchargent ou gardent la commande. Ne pas remettre de `build:` sur les autres : des builds parallèles vers la même étiquette échouent (« already exists »). `docker compose build web` ne construit donc rien (« No services to build ») : utiliser `docker compose build`.
- Comptes : chacun s'inscrit sur `/connexion`. En ligne de commande (sans SMTP, email marqué vérifié) : `docker compose exec web sh -c 'cd /app/apps/web && npx tsx scripts/create-admin.ts email "Prénom" [pseudo]'`.

```bash
# déployer un changement (recrée web ET game : vérifier d'abord qu'aucune partie n'est en cours)
git pull
docker compose build
docker compose run --rm migrate    # si elle échoue, s'arrêter là : l'ancienne version tourne toujours
docker compose up -d               # rejoue migrate (sans effet), puis démarre web et game
```
- Ne pas sauter `run --rm migrate` : pendant `up -d`, les anciens conteneurs sont remplacés **avant** la migration, donc un échec à ce moment laisse le site arrêté.
- Parties en cours : `docker compose exec db psql -U rebelote -c "select code, \"startedAt\" from \"Game\" where status='PLAYING'"`.
- Une nouvelle migration s'applique pendant que l'ancienne version tourne encore : la garder compatible avec elle, ou arrêter `web` et `game` avant.
- Web seul, sans toucher aux parties : `docker compose up -d web` à la place de la dernière ligne.

### Phase 1 : jeu en ligne (à faire une fois)
1. Sauvegarde : `docker compose exec db pg_dump -U rebelote -Fc rebelote > /root/backups/rebelote/avant-phase1-$(date +%F-%H%M).dump`.
2. `.env` : rien d'obligatoire (`GAME_TICKET_SECRET` facultatif, défaut `JWT_SECRET`). **Ne pas** mettre `GAME_WS_URL` en prod.
3. `docker compose build && docker compose up -d` : `migrate` applique la migration `20261210153054_phase1_game` (3 tables neuves, aucune donnée touchée), puis `web` et `game` démarrent, `game` sur **127.0.0.1:8092** (healthcheck `/health`).
4. Caddy : dans le bloc `belote.lambi-house.be` (toujours **sans** `encode`), ajouter AVANT le `reverse_proxy` vers web :
```
	@ws path /ws /ws/*
	handle @ws {
		reverse_proxy 127.0.0.1:8092
	}
```
   Caddy gère l'upgrade WebSocket tout seul. Puis `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`.
5. Vérifier : `curl -s 127.0.0.1:8092/health` → `{"ok":true,…}` ; sur téléphone, « Jouer avec des amis » → la salle d'attente affiche les sièges (si elle reste sur « Connexion à la table… », c'est le bloc Caddy).
6. Redéployer le jeu sans couper les parties : `docker compose up -d --build game` coupe les connexions quelques secondes ; les clients se reconnectent seuls et la partie reprend par replay (grâce de 60 s).

### Passage v1 → v2 (à faire une fois)
1. Sauvegarde : `docker compose exec db pg_dump -U rebelote -Fc rebelote > /root/backups/rebelote/avant-v2-$(date +%F-%H%M).dump`.
2. Ajouter au `.env` : `BETTER_AUTH_SECRET=$(openssl rand -hex 32)` et `BETTER_AUTH_URL=https://belote.lambi-house.be` (SMTP/Google/Apple plus tard).
3. `docker compose build && docker compose up -d web` : `migrate` applique `20261210150000_v2_multi_tenant`.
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

### v2 — phase 1 (jeu en ligne)
29. **Phase 1 recentrée sur la table privée entre amis** : pas de matchmaking, de cote ni de cadences (phase 2). Le bouton « Abandon » et le compteur d'abandons ne sont pas faits : quitter = Ginette joue à ta place jusqu'à ton retour, sans limite de donnes.
30. **Pas de Redis** : un seul process `game`, les tables vivent dans sa mémoire (`GameServer.tables`). Tout est déjà adressé par code de table ; pour plusieurs process, il faudra un routage par table (Redis ou hash du code dans Caddy).
31. **Invités sans compte** : prénom seul (1 à 16 caractères, pas unique), identité = cookie `rb_guest` du navigateur. Changer de téléphone ou vider ses cookies = nouvel invité (il ne retrouve pas son siège ; Ginette le remplace). Les comptes restent facultatifs.
32. **Sièges** : en salle d'attente, un humain qui tape un siège de bot prend sa place ; seul l'hôte ajoute/retire des bots et lance. L'invité arrivé par le lien est assis d'office à la première place libre (il peut en changer).
33. **Fin de donne** : donne suivante quand les 4 ont cliqué « Continuer » (bots et absents comptent comme prêts) ou après 8 s **+ 1,1 s** (le temps de voir le dernier pli ramassé).
34. **Chronos non persistés** : en option « avec chrono », la réserve de chacun est remise à 3 min après un redémarrage du process de jeu. Le rappel doux (sans chrono) n'est qu'un signal, jamais une sanction.
35. **Messages rapides** : 6 phrases sans information de jeu + 6 emojis, anti-spam 1,5 s, non persistés. Pas de chat libre, même après la partie (phase 4).
36. **`GameSeat.guestName`** stocke aussi le nom affiché des comptes (premier mot du nom) ; l'anonymisation d'un compte le remplace par « Joueur supprimé ».
37. **Revanche** : nouvelle table (nouveau code, nouvelle graine, donneur suivant) avec les mêmes sièges, bots compris ; elle démarre seule dès que tous les humains y sont connectés (ou quand l'hôte appuie sur Lancer).
38. **Tables évincées de la mémoire** après 30 min sans connexion si elles ne sont pas en cours (salle d'attente ou finie) ; elles se rechargent depuis la base au prochain `join`.

Questions ouvertes du handover, défauts pris : belote classique ; Mêlée en 12 donnes, tableaux en 1001 points ; consolante (pas de double élimination, mais `loserNextMatchId` la permettrait) ; cagnotte en argent avec lots en nature possibles (avertissement loi belge dans la config) ; nom « La Rebelote », domaine à confirmer.

## Tests
- `pnpm test` : pur, sans base (paquet `@rebelote/tournament`, 23 674 assertions). Appariement (N 4→64, 1 000 tournois avec abandons, force brute N ≤ 10 pour le minimum de revanches, déterminisme, fenêtre), classement, tableaux (n 2→64 joués jusqu'au bout), cagnotte, scores, flux à deux clés.
- `pnpm test:db` : base `<db>_test` **recréée à chaque fois** (refuse de tourner sur une base dont le nom ne finit pas par `_test`). 32 soumissions simultanées (accord → VALIDATED, désaccord → DISPUTED), idempotence, droits, litige, réouverture, tournois complets 6/13/24 doublettes. v2 (`scripts/test-helpers.ts`, routes API appelées en direct avec de vrais cookies) : comptes (case 16 ans, pseudo unique, connexion d'un compte repris en bcrypt), deux concours en parallèle sans fuite (live, scores, sessions doublette et arbitre refusées sur l'autre, jetons renommés), droits par rôle, duplication, concours privé, inscription en ligne, cache par concours, simulation par concours, anonymisation. 225 assertions.
- `pnpm test:game` (`apps/game/scripts/test-game.ts`, base `_test` recréée, vrai process `src/main.ts` lancé et tué par le test) : **A.** 4 clients WS scriptés jouent jusqu'à 1001 (13 donnes, ~450 événements) ; seul l'hôte lance ; doublon d'action (même `actionSeq` envoyé deux fois) → un seul GameEvent ; action périmée et hors tour refusées ; aucune vue ne contient `hands`/`stock`, les 4 mains sont disjointes, le spectateur ne voit rien ; un client coupe 30 s puis revient sans bot ni désynchro ; **kill -9** du serveur en pleine donne puis redémarrage → seq, mains, score et tour identiques ; replay du journal = score final ; revanche avec les mêmes sièges. **B.** 1 humain + Ginette, Dédé, Josiane jusqu'au bout. **C.** grâce de 1,5 s : Ginette joue pour l'absent (`by: 'away'`), plus rien à sa place après son retour. 464 assertions, ~45 s (délais des bots à 0 par variables `GAME_*`).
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
