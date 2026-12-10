# HANDOVER v2 — Rebelote, la plateforme de belote (façon chess.com)

> Passation pour l'agent du VPS. Ce document **étend** le projet existant `lambi702/rebelote` (déployé sur `belote.lambi-house.be`). Lire d'abord `AGENTS.md` du repo : tout ce qui y est marqué « non négociable » reste valable. Le moteur de tournoi IRL (`src/lib/tournament/*`) est **conservé tel quel** et devient un module de la plateforme.
>
> Ce handover est volontairement découpé en **phases livrables** (§14). Ne pas tout attaquer en même temps : chaque phase doit être en prod et testée avant la suivante.

---

## 0. Vision en une phrase

**Ce que chess.com est aux échecs, Rebelote l'est à la belote** : jouer en ligne (contre des humains ou des bots), avoir un classement, revoir ses parties avec une analyse, progresser avec des problèmes, retrouver ses amis et son club, **et organiser ses propres concours en vrai** dans un bar avec l'outil qui existe déjà.

### Correspondance chess.com → Rebelote

| chess.com | Rebelote | Phase |
|---|---|---|
| Play Online (Bullet/Blitz/Rapid/Daily) | **Jouer** : Rapide / Normale / Tranquille (§5.3) | 1–2 |
| Play a Friend | **Table privée** : lien d'invitation, sièges vides remplis par des bots | 1 |
| Play Computer (bots à personnalité) | **Les Habitués du Café** : bots à personnalité et à niveau (§7) | 1 (facile) → 2 |
| Rating Elo par cadence | **Cote** par variante et par cadence, système bayésien pour équipes (§6) | 2 |
| Game Review / Analysis | **Revue de partie** : chaque carte notée, précision % (§8) | 3 |
| Puzzles / Puzzle Rush / Daily Puzzle | **Problèmes** / **Rush** / **Problème du jour** (§9) | 3 |
| Lessons | **Leçons** : règles, comptage, signalisation légale | 3 |
| Tournaments (Arena, Swiss) | **Tournois en ligne** : Arène + Mêlée suisse (réutilise `pairing.ts`) | 4 |
| Clubs | **Clubs** (un bar peut être un club) | 4 |
| Watch / TV | **La Vitrine** : parties en direct, avec retard (§10.3) | 4 |
| — (n'existe pas chez chess.com) | **Concours IRL** : n'importe quel inscrit organise son tournoi en bar | 1 |

---

## 1. Ce qui change fondamentalement par rapport à v1

| v1 (aujourd'hui) | v2 |
|---|---|
| Un seul tournoi actif, mono-organisateur | **Multi-tenant** : des milliers de tournois IRL, chacun avec son organisateur |
| Pas de comptes joueurs (PIN de doublette) | **Comptes utilisateurs** (profil, amis, cote, historique). Le PIN de doublette **reste** pour les joueurs de bar sans compte |
| On ne joue pas dans l'app, on encode des scores | **Moteur de jeu temps réel** : l'app distribue, fait respecter les règles, compte les points |
| HTTP + SSE suffisent | **WebSocket** obligatoire (4 joueurs, latence < 200 ms, reconnexion) |
| Tout tient dans un process Next.js | **Serveur de jeu séparé** (état en mémoire, autoritaire) + Redis |

---

## 2. Architecture cible

### 2.1 Monorepo

Passer le repo en **monorepo pnpm workspaces** (Turborepo optionnel) :

```
apps/
  web/        Next.js 14 (l'app actuelle, déplacée) — pages, API REST, auth, SSE des concours IRL
  game/       Serveur de jeu Node.js + TypeScript, WebSocket (lib `ws`), autoritaire
  worker/     Jobs asynchrones : analyse des parties, génération de problèmes, recalcul de stats
packages/
  engine/     Règles de la belote — PUR, sans I/O, déterministe (§4)
  tournament/ Code actuel de src/lib/tournament/ déplacé tel quel (pairing, bracket, ranking…)
  rating/     Cote (wrapper OpenSkill + mapping d'affichage) (§6)
  bots/       Bots : heuristiques + PIMC (§7)
  solver/     Solveur « double-dummy » (toutes cartes connues) (§7.3) — TS d'abord, Rust/WASM si trop lent
  shared/     Types partagés client/serveur (messages WS, DTO), schémas zod
```

Pourquoi un serveur de jeu séparé et pas des WebSocket dans Next.js : Next.js (App Router) n'a pas de support WebSocket natif propre, et surtout **l'état d'une table doit vivre en mémoire dans un seul process** (une table = un acteur). Mélanger ça avec les rendus SSR complique les déploiements (redémarrer le web ne doit pas couper les parties en cours).

### 2.2 Infra (même VPS au début)

- `web` (Next.js), `game` (WS), `worker`, `db` (Postgres 16), **`redis`** (nouveau) dans Docker Compose.
- Caddy : `belote.lambi-house.be` → web ; `/ws` → game (WebSocket upgrade, **sans `encode`**, comme pour le SSE).
- Redis sert à : files de matchmaking, présence (qui est en ligne), pub/sub entre `game` et `web` (notifications), rate limiting, cache.
- Un seul process `game` au début. Pour scaler plus tard : sharding par `tableId` (un process possède une table ; Redis indique qui la possède). **Concevoir dès le départ** pour que toute table soit identifiée et routée par `tableId`.

### 2.3 Le principe le plus important : serveur autoritaire + journal d'événements

- **Le client ne connaît jamais les cartes des autres.** Le serveur envoie à chaque joueur une **vue filtrée** de l'état (sa main, les cartes jouées, les annonces publiques). Jamais l'état complet. C'est la base de l'anti-triche : un client modifié ne peut rien voir de plus.
- **Une partie = une graine + une liste d'actions.** `Game { seed, rules, seats }` + `GameEvent[]` (`BID`, `PLAY`, `ANNOUNCE`, `TIMEOUT`, `ABANDON`…), append-only en base. L'état se reconstruit en rejouant les événements dans `packages/engine`. Ça donne gratuitement : relecture, revue de partie, reprise après crash du serveur, audit des litiges, tests de non-régression.
- **Mélange équitable vérifiable** (« provably fair », cheap et bon pour la confiance) : au début de la donne, le serveur publie `sha256(seed_donne)` ; à la fin, il révèle `seed_donne` ; n'importe qui peut vérifier que la distribution découlait bien de cette graine. Mélange = Fisher-Yates avec un PRNG seedé (ex. `xoshiro256**`) depuis `seed_donne` généré par `crypto.randomBytes`.

---

## 3. Comptes, profils, social

- **Auth** : email + mot de passe, lien magique par email, Google et Apple. Utiliser une lib maintenue (ex. Better Auth ou Auth.js) plutôt que les JWT maison de v1 pour les joueurs. Les sessions staff/arbitre/doublette des concours IRL restent comme en v1.
- **Pseudo unique**, avatar (upload ou avatar généré façon carte à jouer), pays/région (drapeau), bio, club.
- **Profil public** : cotes par cadence, graphe d'évolution, nombre de parties, % de victoires, partenaires favoris, derniers concours IRL, badges.
- **Amis** : demandes, en ligne / en partie, inviter à une table.
- **Blocage / signalement**.
- **RGPD** (on est en Belgique) : politique de confidentialité, export et suppression de compte (anonymisation des parties : le joueur devient « Joueur supprimé », la partie reste pour les autres), consentement cookies minimal. Âge minimum à fixer (13 ou 16 ans), voir §13.

---

## 4. Le moteur de jeu (`packages/engine`)

**Pur, déterministe, sans I/O, testé à 100 %.** Toute la plateforme en dépend (serveur, bots, solveur, analyse, relecture).

### 4.1 Interface

```ts
type Seat = 0 | 1 | 2 | 3            // équipes : {0,2} contre {1,3}
type Card = { suit: 'S'|'H'|'D'|'C', rank: '7'|'8'|'9'|'10'|'J'|'Q'|'K'|'A' }

initialState(rules: Rules, seed: Uint8Array, dealer: Seat): State
legalActions(state: State, seat: Seat): Action[]
apply(state: State, action: Action): State          // throw si illégal
viewFor(state: State, seat: Seat | 'spectator'): PlayerView   // ce qu'un joueur a le droit de voir
score(state: State): DealResult                      // à la fin d'une donne
```

L'ordre de jeu est **anti-horaire** (convention française) : le joueur suivant est `(seat + 1) % 4` dans l'affichage anti-horaire.

### 4.2 Règles — Belote classique (variante par défaut)

**Cartes** : 32 (7 à As). Valeurs :

| Rang | Atout (ordre ↓ / points) | Hors atout (ordre ↓ / points) |
|---|---|---|
| Valet | 1er / **20** | 5e / 2 |
| 9 | 2e / **14** | 6e / 0 |
| As | 3e / 11 | 1er / 11 |
| 10 | 4e / 10 | 2e / 10 |
| Roi | 5e / 4 | 3e / 4 |
| Dame | 6e / 3 | 4e / 3 |
| 8 | 7e / 0 | 7e / 0 |
| 7 | 8e / 0 | 8e / 0 |

Total : 62 (atout) + 3 × 30 = 152, + **10 de der** (dernier pli) = **162** par donne.

**Distribution** : 3 + 2 cartes à chacun (5), la 21e carte est **retournée**.
- **1er tour d'enchères** : chacun à son tour peut **prendre** (l'atout = couleur de la retourne) ou passer.
- **2e tour** : chacun peut prendre **dans une autre couleur** (« à deux ») ou passer.
- Tous passent deux fois → on redistribue (le donneur suivant).
- Le preneur reçoit la retourne + 2 cartes, les autres 3 cartes. Tout le monde a 8 cartes.

**Jeu de la carte** (c'est là que les variantes « maison » diffèrent, d'où des flags) :
1. On doit **fournir** la couleur demandée.
2. Si on ne peut pas fournir, on doit **couper** (jouer atout)…
   - … sauf si le partenaire est **maître** du pli : flag `partnerMasterExempt` (défaut **true**, règle FFB).
3. À l'atout, on doit **monter** (jouer un atout plus fort que le plus fort déjà posé) si on le peut : flag `mustOvertrump` (défaut true). Quand on coupe par-dessus un adversaire qui a coupé, on doit aussi surcouper si possible.
4. Si on ne peut ni fournir ni couper → on **défausse** (« pisser ») n'importe quelle carte.

**Belote-rebelote** : Roi + Dame d'atout dans la même main = **20 points**, à annoncer en jouant la 1re des deux (« belote ») puis la 2e (« rebelote »). Flag `beloteInviolable` (défaut true : les 20 points restent à l'équipe qui l'a, même si elle chute).

**Annonces** (flag `announcements`, défaut **false** en ligne pour la V1, comme les concours IRL « sans annonces sauf belote ») : tierce 20, cinquante 50, cent 100, carré de valets 200, carré de 9 150, carrés As/10/R/D 100. Annoncées au 1er pli ; seule l'équipe qui a la plus forte annonce marque.

**Marque d'une donne** :
- L'équipe preneuse doit faire **strictement plus de points que la défense** (> 81 sans annonces, en comptant belote et annonces si actives).
- Réussi → chaque équipe marque ses points.
- **Dedans** (chute) → la défense marque **162** + toutes les annonces ; le preneur marque 0 (sauf belote si `beloteInviolable`).
- **Litige** (81–81) → la défense marque 81 ; les 81 du preneur sont **mis en réserve** et vont à l'équipe qui gagne la donne suivante.
- **Capot** (tous les plis) → **250** (+ belote). Flag `capotValue` (250 par défaut ; certaines tables comptent 252, voir le §6 du handover v1 pour la vérif des scores IRL).

**Fin de partie** : première équipe à **1001** points (`targetScore` configurable : 501 pour les parties rapides). Si les deux dépassent sur la même donne, la plus haute gagne ; égalité parfaite → une donne de plus.

### 4.3 Variante Contrée (phase 4)

Pas de retourne, 8 cartes distribuées (3-3-2), enchères 80, 90 … 160, puis capot ; **contre** (×2) et **surcontre** (×4). Contrat réussi si points faits (+ belote) ≥ annonce. Les barèmes varient beaucoup selon les clubs : **figer une table de règles avec l'utilisateur avant de coder**. Le moteur doit être conçu pour que la contrée soit un 2e `Rules` + un 2e module d'enchères, pas un fork.

### 4.4 Tests du moteur
- Tests unitaires de chaque règle (obligation de fournir, couper, monter, partenaire maître, belote, litige, dedans, capot).
- **Tests de propriétés** (fast-check) : pour 100 000 donnes aléatoires jouées par des bots aléatoires légaux → total des points de cartes = 162 ; `legalActions` n'est jamais vide quand c'est notre tour ; `apply(legalAction)` ne throw jamais ; `viewFor` ne contient jamais une carte d'une autre main.
- Rejouabilité : `replay(seed, events)` reproduit exactement l'état final.

---

## 5. Jouer en ligne (`apps/game`)

### 5.1 Types de tables
- **Classée** (via matchmaking) : compte pour la cote.
- **Amicale / privée** : créée par un joueur, **lien d'invitation**, sièges vides remplis par des bots au choix. Non classée.
- **Contre les bots** : le joueur + 1 bot partenaire contre 2 bots, niveau choisi.

### 5.2 Matchmaking
- **File solo** : le joueur est apparié avec un partenaire et 2 adversaires de cote proche. Équilibrage : minimiser |(cote A1 + cote A2) − (cote B1 + cote B2)|, puis l'écart individuel. Fenêtre de cote qui **s'élargit avec l'attente** (± 50 à 0 s, + 50 toutes les 10 s, plafond ± 400), puis proposer « Compléter avec un bot ? » après 60 s (partie alors non classée).
- **File en duo** : 2 amis s'inscrivent ensemble comme équipe. Leur cote d'équipe = combinaison des deux (§6).
- **Interdits en classé** : deux comptes du même appareil/IP à la même table (anti-collusion, §11) ; rejouer contre les mêmes 3 personnes plus de N fois par jour.
- Files dans Redis (sorted set par cadence × variante, score = cote), un tick de matchmaking toutes les 2 s.

### 5.3 Cadences (équivalent Bullet/Blitz/Rapid/Daily)

| Cadence | Réserve + incrément par carte | Partie | Cote séparée |
|---|---|---|---|
| **Rapide** | 60 s + 3 s | 501 pts | oui |
| **Normale** | 3 min + 5 s | 1001 pts | oui |
| **Tranquille** (« par correspondance ») | 24 h par action | 1001 pts | oui |

Le temps d'enchère compte comme une action. La Tranquille correspond au « Daily » de chess.com : on joue une carte, on revient le lendemain (notifications push PWA).

### 5.4 Temps écoulé, déconnexion, abandon

Point délicat : contrairement aux échecs, **3 autres personnes** subissent l'abandon d'un joueur.
- **Temps écoulé** : le serveur joue automatiquement (le bot « Mémé Ginette » joue la plus petite carte légale). Pas de défaite immédiate.
- **Déconnexion** : 60 s de grâce (timer qui continue), reconnexion transparente (le serveur renvoie la vue complète). Au-delà → un **bot prend le siège** jusqu'au retour du joueur.
- **Abandon** (bouton ou > 3 donnes avec un bot à sa place) : défaite classée pour son équipe ; pour son **partenaire**, la partie est notée « annulée » (pas de perte de cote, car il n'y est pour rien) ; les adversaires gagnent avec une cote réduite (on ne peut pas récompenser pleinement une victoire contre un bot).
- **Sanctions progressives** : compteur d'abandons sur 30 jours → 5 min, 1 h, 24 h d'interdiction de file classée. Affiché sur le profil (« fiabilité »).

### 5.5 Protocole WebSocket (`packages/shared`)

Messages typés et validés par zod, versionnés.
- Client → serveur : `join(tableId)`, `bid(...)`, `play(card)`, `announce(...)`, `quickChat(id)`, `resign()`, `ping`. Chaque action porte `actionSeq` (numéro attendu) → **idempotence** et rejet des doublons ou actions périmées.
- Serveur → client : `state(PlayerView, seq)` complet à la connexion, puis `event(seq, publicEvent)` incrémentaux ; le client détecte un trou de `seq` → redemande l'état complet.
- Auth WS : ticket court signé obtenu via l'API web (pas de cookie tiers).
- Persistance : chaque événement est écrit en base **avant** d'être diffusé (une perte de process ne perd jamais une carte jouée). Reprise après redémarrage : recharger les tables actives depuis `GameEvent`.

### 5.6 L'écran de jeu (cœur de l'UX)

- Table vue de dessus, **tapis vert** (thème v1 conservé : feutrine, bois, laiton, cartes crème). Le joueur est toujours en bas, le partenaire en face.
- Main en éventail en bas, **cartes jouables mises en avant, cartes illégales grisées** (le client calcule ça avec `legalActions` sur sa vue, le serveur revalide).
- Jouer : tap ou glisser vers le centre. Option « confirmer la carte » pour les débutants.
- Pli en cours au centre, **dernier pli consultable** (règle de la belote : on peut revoir le dernier pli).
- Bandeau : atout (gros symbole), preneur, score de la donne et de la partie, chronos des 4 joueurs.
- Animations : distribution, pli ramassé vers l'équipe gagnante, « Belote ! », « Rebelote ! », « Capot ! », « Dedans ! ».
- Sons discrets (cartes, pli), coupables.
- Mobile d'abord (portrait), desktop ensuite.

---

## 6. Le classement (`packages/rating`)

### 6.1 Le problème spécifique de la belote
1. **C'est un jeu d'équipe à partenaires variables** : un Elo individuel classique ne sait pas répartir la victoire entre deux partenaires.
2. **Énormément de hasard** (la distribution) : une partie isolée dit peu de chose sur le niveau. Il faut une **incertitude** explicite qui baisse avec le nombre de parties.
3. Partenaire tiré au hasard en file solo : il faut que mal tomber coûte peu à long terme.

### 6.2 Choix : OpenSkill (Weng-Lin), pas Elo

**OpenSkill** est l'implémentation open source (MIT) du modèle bayésien de Weng & Lin (2011). Chaque joueur a une gaussienne `(μ, σ)` : μ = niveau estimé, σ = incertitude. Le modèle gère **nativement les équipes** : l'équipe est modélisée comme la somme des niveaux de ses joueurs, et après la partie chaque joueur est mis à jour selon **sa part d'incertitude** (un nouveau joueur avec un grand σ bouge beaucoup, un vétéran avec un petit σ bouge peu). C'est exactement ce que fait TrueSkill (Microsoft, sous brevet/marque), mais en open source et plus rapide. Paquet npm `openskill`.

Pourquoi pas Elo par moyenne d'équipe : ça marche mais ça n'a pas d'incertitude, donc un nouveau joueur met très longtemps à trouver sa place et un joueur fort qui revient après un an est classé comme s'il n'avait jamais arrêté. Glicko-2 règle l'incertitude mais pas les équipes. OpenSkill règle les deux.

### 6.3 Paramétrage
- Une cote par **(variante × cadence)** : `classique-rapide`, `classique-normale`, `classique-tranquille`, puis `contree-*`. Plus une cote **IRL** séparée (§12.4).
- Résultat = victoire/défaite de la partie entière (pas des donnes). Une donne seule est trop bruitée.
- **β (bruit de performance) élevé** pour refléter le hasard des cartes. À **calibrer sur données réelles** : après ~5 000 parties, mesurer la log-loss des prédictions de victoire et ajuster β et τ (dérive d'incertitude dans le temps). C'est un vrai sujet ML : prévoir un notebook de calibration dans `apps/worker`.
- **τ (dynamique)** : petite augmentation de σ à chaque partie et avec l'inactivité (un joueur absent 6 mois redevient « incertain »).

### 6.4 Affichage (le chiffre que les gens voient)
- Les gens veulent un nombre type « 1 200 » comme aux échecs. Afficher `cote = 1500 + 60 × (μ − 25)` et classer les leaderboards sur l'**ordinal conservateur** `μ − 3σ` (sinon un joueur à 3 parties chanceuses serait 1er).
- **Provisoire** (« ? » après la cote) tant que σ > seuil (≈ 20 premières parties), comme chess.com.
- Après chaque partie : « +12 » / « −9 » affiché pour chacun.
- **Leaderboards** : global, pays, région (Liège, Hainaut…), club, amis. Minimum 20 parties et actif dans les 30 derniers jours.

---

## 7. Les bots — « Les Habitués du Café »

### 7.1 Personnages (comme les bots à personnalité de chess.com)

Chaque bot a un nom, un avatar illustré, une phrase d'accroche, une cote affichée et un style. Exemples :

| Bot | Cote | Moteur | Style |
|---|---|---|---|
| **Mémé Ginette** | ~600 | aléatoire légal + 2 règles | gentille, oublie l'atout |
| **Dédé du comptoir** | ~1000 | heuristiques | prend trop souvent, « j'ai le valet, j'y vais » |
| **Josiane** | ~1300 | heuristiques + comptage | prudente, défense solide |
| **Le Patron** | ~1600 | PIMC rapide (50 tirages) | joue juste, sans génie |
| **Le Professeur** | ~1900 | PIMC complet (300 tirages) | compte tout, rarement en défaut |
| **La Légende** | ~2200 | PIMC + enchères simulées | le niveau max du moment |

Les cotes affichées doivent être **mesurées** (faire jouer les bots entre eux et contre les humains, cote OpenSkill réelle), pas inventées.

### 7.2 Niveaux de moteur
1. **Heuristiques** (V1) : règles d'experts codées : jouer maître si possible, ne pas couper le partenaire maître, défausser les petites cartes, faire tomber les atouts quand on est preneur avec la majorité, compter les atouts sortis.
2. **PIMC — Perfect Information Monte Carlo** (V2) : c'est l'approche classique des jeux de cartes à information cachée (bridge, skat, belote).
   - On ne connaît pas les mains adverses. On **tire N distributions cohérentes** avec ce qu'on sait : cartes déjà jouées, **chicanes révélées** (un joueur qui n'a pas fourni n'a plus cette couleur), un joueur qui n'a pas coupé alors qu'il le devait n'a plus d'atout, la retourne est chez le preneur, etc.
   - Pour chaque distribution, on résout le jeu **cartes sur table** avec le solveur double-dummy (§7.3) : « si je joue cette carte, combien de points mon équipe fait-elle avec un jeu parfait des deux côtés ? ».
   - On joue la carte qui maximise la **moyenne** sur les N tirages.
   - Limite connue : PIMC suppose qu'on saura tout au coup suivant (« strategy fusion »), il sous-estime donc la valeur de l'information et ne bluffe jamais. Pour la belote c'est un défaut mineur, et ça reste très fort.
   - **Enchères** : pour décider de prendre, simuler M distributions des cartes restantes, jouer chaque donne avec le bot de jeu, mesurer l'espérance de points en prenant contre en passant.
3. **V3 (projet ML, optionnel)** : réseau de politique/valeur entraîné en self-play (type ISMCTS + réseau, ou imitation sur les parties humaines puis RL). Gros chantier, mais c'est aussi ce qui rendrait la Revue de partie meilleure que PIMC. À garder pour plus tard.

### 7.3 Solveur double-dummy (`packages/solver`)
- Problème : à information parfaite, avec au maximum 8 plis restants à 4 joueurs. Recherche **alpha-beta** sur le différentiel de points, avec :
  - table de transposition (hash Zobrist de l'état) ;
  - **regroupement des cartes équivalentes** (deux cartes consécutives dans la même main, une fois les cartes intermédiaires jouées, sont interchangeables → on n'en explore qu'une) : c'est le gain le plus important ;
  - ordre des coups (cartes maîtresses d'abord) pour couper plus tôt.
- Objectif de perf : une main complète (8 plis) résolue en < 50 ms en moyenne. Si TS ne suffit pas → réécrire en **Rust compilé en WASM** (utilisable par `game`, `worker` et même côté navigateur pour l'analyse locale).
- Le solveur est la brique commune aux bots, à la revue de partie et aux problèmes : **investir dans ses tests** (comparaison avec une recherche exhaustive naïve sur des fins de donne à 3-4 cartes).

---

## 8. Revue de partie (le « Game Review » de chess.com)

Lancée en asynchrone par `worker` à la fin de chaque partie (ou à la demande).

- Pour **chaque décision** d'un joueur (enchère ou carte), on évalue, **depuis l'information qu'avait ce joueur à ce moment-là** (PIMC sur son ensemble d'information, pas en trichant avec les mains cachées) :
  - l'espérance de points de la carte jouée ;
  - celle de la meilleure carte ;
  - la **perte** = différence.
- Classification (seuils à calibrer) : **Brillant !!** (seul coup qui gagne, et non évident), **Meilleur**, **Bon**, **Imprécision** (perte > 5 pts), **Erreur** (> 15), **Gaffe ??** (> 30 ou fait chuter le contrat).
- **Précision %** par joueur et par donne : `100 × exp(−k × perte moyenne)` (k calibré pour qu'un joueur moyen tourne autour de 75 %).
- Vue revue : relecture pli par pli, **toutes les mains dévoilées** (option), graphe d'avantage au fil de la donne, flèche « il fallait jouer ça », phrase d'explication courte générée par règles (« Le 10 de cœur était maître : il fallait l'encaisser avant de couper »). Pas de LLM au début : des explications par motifs (maître, coupe du partenaire, défausse d'un honneur…) sont plus fiables.
- Coût CPU : une partie ≈ 4 joueurs × ~60 décisions × N tirages × solveur. Mettre en file, limiter les revues gratuites par jour (c'est ce que fait chess.com, et c'est un levier pour un éventuel abonnement, §15).

---

## 9. Problèmes (Puzzles)

- **Génération automatique** depuis les vraies parties : positions où **une seule carte** est nettement meilleure (écart d'espérance > seuil) et où la position est **résoluble par le comptage** (fin de donne avec 3-4 cartes par main, ou toutes les cartes déductibles des chicanes). On les vérifie au solveur.
- Format : « Tu es Sud, atout ♥, il reste 3 plis. Que joues-tu ? » → on joue la carte, réponse immédiate + explication + relecture de la suite.
- **Cote de problème** séparée (Glicko-2 suffit ici, problème vs joueur en 1 contre 1).
- **Problème du jour** (le même pour tout le monde, partageable, série de jours d'affilée).
- **Rush** : enchaîner un max de problèmes en 3 min, 3 erreurs max.
- **Leçons** : règles de base, valeur des cartes, obligation de couper/monter, compter les atouts, signalisation légale entre partenaires (le « langage des cartes »), quand prendre. Interactives, avec mini-donnes scénarisées dans le moteur.

---

## 10. Social & communauté (phase 4)

### 10.1 Discussion et triche à la parole
- **Pendant une partie : uniquement des messages rapides prédéfinis** (« Bien joué ! », « Désolé partenaire », « Bonne chance », emojis). **Pas de chat libre** pendant une donne : en belote, parler à son partenaire de son jeu est de la triche (« parler à table »). Les messages prédéfinis ne doivent porter **aucune information** sur le jeu (pas de « j'ai de l'atout »).
- Chat libre **après** la partie, entre amis, et dans les clubs. Filtre d'insultes, signalement, mute.

### 10.2 Clubs
- Un club = un groupe (un bar, une bande d'amis, un club de belote existant). Page, membres, classement interne, **tournois en ligne réservés au club**, et **concours IRL rattachés** (le bar crée ses concours sous son club).

### 10.3 La Vitrine (spectateurs)
- Regarder des parties en cours. **Risque** : un joueur qui regarde sa propre table avec un 2e compte verrait les mains de tout le monde. Donc :
  - les spectateurs voient **uniquement les cartes jouées** en direct ;
  - les mains sont dévoilées **à la fin de la donne** ;
  - les parties « vitrine » (meilleurs joueurs, finales de tournoi) peuvent être montrées mains ouvertes avec un **retard d'une donne**.

### 10.4 Tournois en ligne
- **Mêlée suisse en ligne** : réutilise `packages/tournament` (fenêtre glissante, tableaux, cagnotte… sans argent, §13). Différence : les scores ne sont plus encodés par les joueurs, ils viennent directement du moteur. Le flux « double clé » de v1 ne sert donc qu'en IRL.
- **Arène** (format lichess/chess.com) : durée fixe (ex. 1 h), on relance une partie dès qu'on a fini, points par victoire, bonus de série. Équipes formées au hasard à chaque partie en solo, ou doublettes fixes.
- Tournois programmés (« Le Mardi de la Belote, 20h »), tournois de club, tournois créés par les joueurs.

---

## 11. Anti-triche

La belote en ligne a une triche spécifique beaucoup plus simple qu'aux échecs : **la collusion**.

| Triche | Contre-mesure |
|---|---|
| Client modifié qui lit les mains | Impossible : le serveur n'envoie jamais les mains des autres (§2.3) |
| **Partenaires qui se parlent** (Discord, téléphone, même canapé) | En solo, partenaire tiré au hasard (le risque baisse fortement). En duo, **détection statistique** : comparer le jeu du duo à ce que ferait un joueur qui voit la main de son partenaire (PIMC « partenaire visible ») contre « partenaire caché ». Un duo qui colle systématiquement au jeu omniscient est signalé. Revue humaine avant sanction |
| **Adversaires qui s'entendent** (un joueur de chaque équipe complice) | Interdire en classé deux comptes du même appareil / IP / sous-réseau à la même table ; même détection statistique, appliquée en croisé |
| Multi-comptes / smurfs (descendre exprès pour écraser des débutants) | Empreinte d'appareil, vérification email, cote provisoire qui monte vite (σ élevé) |
| Bot qui joue à la place de l'humain | Comparer la précision aux bots maison sur de nombreuses parties ; temps de réflexion trop réguliers |
| Farming de cote entre amis | Limite de parties classées contre les mêmes joueurs par jour |

Tout ça s'appuie sur le journal d'événements (§2.3) : chaque partie est rejouable et analysable a posteriori. Prévoir une **file de modération** dans l'admin.

---

## 12. Concours IRL multi-organisateurs

C'est la v1 actuelle, ouverte à tous les inscrits.

### 12.1 Ce qui change dans le modèle
- `Tournament` gagne `ownerId` (User), `slug` (URL publique `/concours/{slug}`), `clubId?`, `visibility` (public listé / non listé / privé), `venue` (nom du lieu, adresse, coordonnées), `startsAt`, `status`.
- **Fin du « tournoi actif unique »** : toutes les routes v1 deviennent scopées par tournoi. `/staff/*` → `/concours/{slug}/staff/*`, `/ecran` → `/concours/{slug}/ecran`, `/d/{slug}` reste (le slug de doublette est déjà unique), `/t/{n}` → `/concours/{slug}/t/{n}`.
- Le **cache live** `getLiveState()` devient `getLiveState(tournamentId)` (Map sur `globalThis`, éviction LRU), et le SSE est par tournoi.
- Les **organisateurs** v1 (`AdminUser`) deviennent des **rôles sur un tournoi** : `TournamentRole { tournamentId, userId, role: OWNER | CO_ORGANIZER | REFEREE }`. Les arbitres sans compte (nom + PIN) restent possibles. On garde la règle v1 : **seul un organisateur crée des comptes arbitres**, jamais d'auto-création.
- Le verrou `SELECT … FOR UPDATE` sur la ligne `Tournament` reste par tournoi : pas de contention entre tournois.

### 12.2 Parcours organisateur
1. « Organiser un concours » → assistant en 4 écrans : infos (nom, lieu, date, nombre max de doublettes), format (préréglages : « Concours classique 4 × 12 donnes », « Mêlée + tableaux », « Personnalisé » avec tous les paramètres v1), inscription (sur place seulement / en ligne / les deux), cagnotte ou lots.
2. Page publique du concours : affiche générée automatiquement (format A4 imprimable + image pour les réseaux), lien d'inscription, QR.
3. Jour J : l'outil v1 tel qu'il existe (doublettes, tours, encodage double clé, écran géant, tableaux, cagnotte).
4. Après : résultats publics, photos, « rejouer ce concours le mois prochain » (dupliquer).

### 12.3 Côté joueurs
- **Annuaire des concours** : liste et carte (« Concours près de chez vous », filtre par distance et date). S'inscrire en doublette avec un ami (compte) ou avec un nom libre.
- Joueurs **avec compte** : le concours apparaît sur leur profil (classement, palmarès, badges « Vainqueur de concours »).
- Joueurs **sans compte** : la doublette fonctionne exactement comme en v1 (nom + PIN). À la fin, lien « Garder ce résultat → créer un compte » qui rattache la doublette.

### 12.4 Cote IRL
- Les scores IRL sont encodés par les joueurs (double clé), donc moins fiables qu'en ligne → **cote IRL séparée**, jamais mélangée à la cote en ligne.
- Ne compte que si **les deux joueurs** de la doublette ont un compte, et seulement dans les concours d'organisateurs « vérifiés » (organisateur avec historique, ou club validé). Sinon le concours apparaît au palmarès sans effet sur la cote.

### 12.5 Modération
- Un organisateur peut créer des concours publics après vérification de son email. Signalement d'un concours (faux, arnaque), dépublication par l'admin plateforme.
- La plateforme **ne gère pas l'argent** des concours IRL : la cagnotte reste un calcul d'affichage, l'organisateur encaisse et paie lui-même. L'avertissement « jeux de hasard » de v1 reste sur la page de config.

---

## 13. Argent et légal

- **Aucun enjeu financier en ligne.** Pas de mise, pas de gain d'argent, pas de cagnotte réelle pour les tournois en ligne (lots symboliques/badges uniquement). Raison : en Belgique, des jeux de cartes en ligne avec mise sont des jeux de hasard soumis à licence (Commission des jeux de hasard). Rester strictement hors de ce champ. À faire valider par un juriste si un jour on ajoute des lots de valeur.
- RGPD (§3), CGU, mentions légales, âge minimum, politique de modération.
- Ce document n'est pas un avis juridique.

---

## 14. Phasage (livrer dans cet ordre)

### Phase 0 — Refonte du socle (≈ 1 à 2 semaines)
- Monorepo, déplacement de `src/lib/tournament` dans `packages/tournament` **sans changer une ligne de logique** (`npm test` doit passer à l'identique).
- Comptes utilisateurs (auth), profils minimaux.
- **Concours IRL multi-tenant** (§12.1–12.2). C'est la fonctionnalité la plus rapide à livrer et elle a déjà des utilisateurs.

### Phase 1 — « La Table » : jouer en ligne
- `packages/engine` (belote classique, sans annonces) + tests de propriétés.
- `apps/game` : tables privées avec lien d'invitation, sièges remplis par bots heuristiques (Mémé Ginette, Dédé, Josiane), cadence Normale.
- Reconnexion, temps écoulé, abandon, relecture des parties, mélange vérifiable.
- Écran de jeu mobile.
- **Critère de sortie** : 4 humains jouent une partie complète en 1001 sur 4G sans désynchro, et une coupure réseau de 30 s ne casse rien.

### Phase 2 — « Classé »
- Matchmaking solo/duo, 3 cadences, OpenSkill, leaderboards, cote provisoire.
- Solveur double-dummy + bots PIMC (Le Patron, Le Professeur, La Légende).
- Sanctions d'abandon, règles anti-collusion de base (IP/appareil).
- Amis, présence, invitations.

### Phase 3 — « Progresser »
- Revue de partie (worker), précision %, classification des cartes.
- Problèmes générés + problème du jour + Rush, cote de problèmes.
- Leçons interactives.

### Phase 4 — « Communauté »
- Clubs, tournois en ligne (Mêlée suisse, Arène), Vitrine.
- Variante Contrée.
- Détection statistique de collusion + file de modération.
- PWA avec notifications push (indispensable pour la cadence Tranquille).

---

## 15. Modèle économique (à décider plus tard, ne pas coder maintenant)
Piste chess.com : tout le jeu gratuit ; un abonnement débloque les revues de partie illimitées, les problèmes illimités, les thèmes de tapis et de cartes, les stats avancées. Les organisateurs de concours IRL restent gratuits (c'est le canal d'acquisition : chaque concours amène 20 à 60 joueurs sur la plateforme).

---

## 16. Thème (continuité v1)
Conserver « Tapis vert & comptoir » (palette `rb.*`, Abril Fatface / DM Sans / DM Mono, cartes crème). Ajouts :
- **Jeu de cartes maison** en SVG (pas de reproduction d'un jeu commercial existant) : figures originales dessinées dans l'esprit bistrot, indices lisibles en très petit sur mobile, version « 4 couleurs » (♠ noir, ♥ rouge, ♦ bleu, ♣ vert) en option d'accessibilité.
- Tapis alternatifs (bois, bordeaux, bleu nuit), dos de cartes à débloquer (badges, éventuel abonnement).
- Illustrations des **Habitués du Café** (bots) dans le même style : c'est l'identité de la marque, comme les bots de chess.com.

---

## 17. Questions ouvertes (prendre les défauts indiqués, ne pas bloquer)
1. Règles « maison » belges : obligation de couper quand le partenaire est maître ? → défaut : **non** (`partnerMasterExempt = true`).
2. Annonces en ligne (tierce, cinquante…) ? → défaut : **sans annonces sauf belote** en V1, option de table en V2.
3. Capot à 250 ou 252 ? → défaut **250** en ligne.
4. Nom de domaine définitif et marque (« Rebelote » est-il libre ?) → à vérifier par l'utilisateur, garder `belote.lambi-house.be` en attendant.
5. Âge minimum des comptes → la Belgique a fixé l'âge du consentement numérique RGPD à 13 ans (à revérifier). Défaut proposé : **16 ans**, par prudence, à cause du chat et des interactions avec des inconnus.
6. Langues : FR d'abord ; prévoir l'i18n (NL pour la Flandre, où l'on joue surtout au klaverjassen, une variante proche qui pourrait être une 3e variante du moteur).
