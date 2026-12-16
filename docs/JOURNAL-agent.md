# Journal de l'agent Belote

Décisions, retours et idées en attente. Daté et court, le plus récent en haut. Pas de données personnelles des joueurs.

## 2026-12-16
- **Migrations avant `web` et `game`** (demande de l'orchestrateur) : service one-shot `migrate`, image unique construite par lui seul, `docker-entrypoint.sh` supprimé. Testé dans un projet Compose jetable : base vide, migration cassée, relance sans changement, redéploiement de `game` seul. Procédure dans `AGENTS.md`, section Déploiement.
