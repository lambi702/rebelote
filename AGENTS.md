# AGENTS.md — La Rebelote

Tournoi de belote en bar (doublettes, 6 à ~64). Même stack et mêmes patterns que `ferme-trophy` (`/opt/ft`). Voir `/root/AGENTS.md` pour le contexte serveur partagé (Caddy, DNS, accès GitHub, persistance tmux).

## Déploiement
- Dossier `/opt/rebelote`, repo `lambi702/rebelote` (public, comme ferme-trophy). Déployé le 2026-12-09. La clé GitHub du serveur (`/root/.ssh/id_ed25519_github`) est une clé du **compte** lambi702 : elle a déjà accès au dépôt, et GitHub refuse de la rajouter comme deploy key (« key is already in use »).
- Bloc Caddy ajouté en fin de `/etc/caddy/Caddyfile` (sauvegarde : `/etc/caddy/Caddyfile.bak-2026-12-09-avant-rebelote`), sans `encode` pour ne pas gêner le SSE.
- Docker Compose `web` + `db` (Postgres 16), **`127.0.0.1:8094:3000`** (8093 est déjà pris par godseye, 8095–8099 par finance/twin). Servi par le Caddy système sur **https://belote.lambi-house.be** (enregistrement A chez Hostinger, voir `/root/AGENTS.md`).
- `.env` : `DB_PASSWORD`, `JWT_SECRET` (jamais commité, voir `.env.example`).
- `docker-entrypoint.sh` applique `prisma migrate deploy` puis lance Next. Pas de daemon (contrairement à FT).
- Premier organisateur : `docker compose exec web npx tsx scripts/create-admin.ts email "Prénom"` (saisie masquée). Les suivants se créent dans `/staff/comptes`.

```bash
docker compose build web && docker compose up -d web       # déployer un changement
docker compose run --rm -v /opt/rebelote/prisma:/app/prisma web npx prisma migrate dev --name xxx   # nouvelle migration
```

## Architecture clé (reprise de FT, non négociable)
- **Aucun agrégat stocké** (victoires, diff, classement, exempts déjà reçus) : tout est recalculé dans `getLiveState()` (`src/lib/live.ts`) à partir des matchs, avec cache 1,5 s sur `globalThis` (`src/lib/live-cache.ts`). Appeler `invalidateLive()` après **toute** écriture.
- **Un seul flux live** : `/api/live` + `/api/live/stream` (SSE, diff toutes les 2 s, ping 20 s, repli polling côté client dans `src/lib/useLive.ts`). Le staff ajoute `/api/staff/overview` (prévisualisation, propositions en litige, composition des tableaux), rafraîchi à chaque changement du live.
- **Logique de tournoi en fonctions pures** dans `src/lib/tournament/` (ranking, pairing, bracket, prizes, validate-score, score-flow, config) — aucune dépendance Prisma, testées par `npm test`. `src/lib/engine.ts` ne fait que les orchestrer dans des transactions.
- **Verrous** : toute opération de structure (générer, publier, composer, réinitialiser) prend `SELECT … FOR UPDATE` sur la ligne `Tournament` ; tout encodage de score prend `SELECT … FOR UPDATE` sur le `Match`. L'idempotence (`clientRequestId` unique) est vérifiée **après** le verrou, avec un filet `P2002`.
- **Annonces « une seule fois »** : les dernières confirmations d'un tour arrivent souvent ensemble. L'annonce de fin de tour réserve une clé unique `once:<tournoi>:swiss-<n>` dans `Setting` (le premier gagne, les autres reçoivent P2002) ; la fin de tournoi passe par un `updateMany` conditionnel sur `phase = BRACKETS`. Ces clés sont effacées par « Effacer les tours » / « Tout effacer ». Testé (`npm run test:db`, « Fin de tour simultanée »).
- **Rouvrir une partie après la fin** remet le tournoi en `BRACKETS` (ou `SWISS` s'il n'y a pas eu de tableaux) : il se termine de nouveau tout seul à la revalidation.
- **Soft delete** : rouvrir une partie annule (`cancelledAt`) ses `ScoreSubmission` sans les effacer, et ajoute une ligne `REOPEN`. `ScoreSubmission` est append-only.
- **3 cookies JWT** distincts : `rb_admin_session`, `rb_ref_session` (14 h), `rb_team_session` (24 h). `requireStaff()` = organisateur OU arbitre.

## Règles métier (où regarder)
- **Appariement** (`pairing.ts`) : glouton depuis le haut avec retour arrière, échecs mémorisés (sous-ensembles déjà prouvés impossibles), budget de 200 000 nœuds ; si rien sans revanche dans la fenêtre W, on élargit W ; si toujours rien, on minimise le nombre de revanches. Déterministe. Mesuré sur 1 000 tournois simulés : pire cas ~1 ms, 99 % des paires dans la fenêtre.
- **Tour 1** : tirage au sort (crypto), qui fixe aussi `seedOrder` (dernier départage, stable).
- **R** = ceil(log2 N) + 1 borné à [3, 7] et ≤ N − 1, modifiable dans la config.
- **Verrou de tour** : pas de tour n+1 tant que le tour n n'est pas entièrement validé. La prévisualisation est invisible du public jusqu'à publication.
- **Tableaux** (`bracket.ts`) : têtes de série classiques (1 et 2 ne se croisent qu'en finale), exempts aux meilleures têtes de série, petite finale, vagues (Atout sur les tables basses, Rebelote après), option `eagerBracket`.
- **Classement final** : places du Tableau d'Atout, puis de la Rebelote, puis le reste au classement de la Mêlée, puis les abandons. Les ex-aequo d'un même tour d'élimination sont départagés par la Mêlée.
- **Simulation** (`Setting.simulation`) : remplit des scores plausibles à chaque publication. **Doit rester OFF en prod** — la check-list du tableau de bord le signale en rouge.

## ⚠️ Écarts volontaires par rapport au handover
1. **Vraisemblance : 160 points/donne minimum au lieu de 162.** Beaucoup de bars notent les scores arrondis à la dizaine ; 162 × 12 = 1944 rejetterait un total de 1940 parfaitement honnête. C'est un **avertissement** (« Vous êtes sûrs ? »), pas un refus ; le max reste 272/donne (+1 donne en tableau pour départager).
2. **Chrono global sur `Tournament`** (`timerLabel`, `timerStartedAt`, `timerDurationSec`, `timerPausedAt`, `timerPausedSec`) au lieu d'un chrono par `Round` : un seul chrono est affiché à la fois (tour de Mêlée ou vague), et une vague couvre deux rounds (Atout + Rebelote).
3. **Petite finale = `Match.isThirdPlace` dans le bracket `MAIN`**, pas d'enum `THIRD_PLACE` : elle est alimentée par `loserNextMatchId` des demies et se joue dans la même vague que la finale. Pas de petite finale si une demie est un exempt (cas n = 3).
4. **`Team.pin` unique par tournoi** (`@@unique([tournamentId, pin])`) et non global, pour que l'archivage (qui crée un nouveau tournoi) n'empêche pas de réutiliser des PIN. Toujours **en clair**, retrouvable par le staff (`GET /api/teams`, jamais sans authentification).
5. **Pas de `Team.hadBye` ni de `Round.wave`** : les exempts déjà reçus se recalculent depuis les matchs (pas d'agrégat stocké) et la vague = le numéro de tour dans chaque tableau.
6. **`Match.calledAt`** : marque une partie de tableau appelée en avance (`eagerBracket`) alors que son tour n'est pas publié. Une partie est jouable si `round.publishedAt` OU `calledAt`.
7. **Composition des tableaux stockée en brouillon** (`Tournament.bracketDraft`, JSON `{ main: ids[], losers: ids[] }`) jusqu'à la publication ; l'orga peut échanger des têtes de série.
8. **Cagnotte avec moins de doublettes que de places primées** (ex. 6 doublettes, grille sur 8 places) : les places impossibles sont retirées et leur part redistribuée au prorata des autres (avertissement affiché). Tout est arrondi à l'euro inférieur, le reliquat va au 1er. Le prix du vainqueur de la Rebelote est rattaché au champion de ce tableau.
9. **Archivage** : `archivedAt` sur le tournoi + création d'un nouveau tournoi avec la même config ; le tournoi actif est le plus ancien non archivé.
10. **Doublette en retard** : acceptée tant que le tour 2 n'est pas publié, elle démarre à 0 victoire. L'option « défaite par forfait pour les tours manqués » n'est pas implémentée (V2 si besoin).
11. **Cookie `secure` uniquement si `NODE_ENV=production`** (pour pouvoir tester en HTTP local).
12. **Arbitres : nom + PIN 4 chiffres, créés par un organisateur uniquement** (`/staff/comptes`). `/api/referee/login` **vérifie seulement** : ne jamais y réintroduire d'auto-création (c'est le trou de sécurité corrigé dans FT).

Questions ouvertes du handover, défauts pris : belote classique ; Mêlée en 12 donnes, tableaux en 1001 points ; consolante (pas de double élimination, mais `loserNextMatchId` la permettrait) ; cagnotte en argent avec lots en nature possibles (avertissement loi belge dans la config) ; nom « La Rebelote », domaine à confirmer.

## Tests
- `npm test` : pur, sans base. Appariement (N 4→64, 1 000 tournois avec abandons, force brute N ≤ 10 pour le minimum de revanches, déterminisme, fenêtre), classement, tableaux (n 2→64 joués jusqu'au bout), cagnotte, scores, flux à deux clés.
- `npm run test:db` : base `<db>_test` **recréée à chaque fois** (refuse de tourner sur une base dont le nom ne finit pas par `_test`). 32 soumissions simultanées (accord → VALIDATED, désaccord → DISPUTED), idempotence, droits, litige, réouverture, tournois complets 6/13/24 doublettes jusqu'au classement final et à la cagnotte.
- `npm run test:load` : contre un serveur lancé (`BASE_URL`), 80 SSE + tout un tour encodé en même temps (avec renvois en double), latences affichées.

## Charge
Mesuré le 2026-12-09 en local (`next start` + Postgres 16 en Docker, 32 doublettes) : 80 clients SSE, 16 propositions simultanées puis 16 confirmations simultanées (+ 8 renvois en double) → tout validé, aucun doublon, encodage médiane 56 ms / p95 60 ms, `/api/live` sous charge médiane 17 ms / p95 20 ms, chaque client SSE reçoit la mise à jour. À refaire sur le VPS après le premier déploiement.

## Rejouer la démo — ⚠️ jamais en prod
```bash
SEED_TEAMS=24 docker compose exec web npx tsx prisma/seed.ts
```
Purge TOUT (comptes compris : identifiants de démo `orga@rebelote.local` / `rebelote-demo`, arbitre `Arbitre` / `1234`). En prod, utiliser la zone sensible de `/staff/config` : « Effacer les tours » (garde les doublettes), « Tout effacer » (garde comptes et config), « Archiver ».

## Git
```bash
git add -A && git commit -m "..." && git push
```
