# Lancer le test des réservations

## À chaque lancement

Ouvre trois terminaux depuis la racine du dépôt.

### Terminal 1 — PostgreSQL

```bash
docker compose -f backend/compose.yaml up -d db
```

### Terminal 2 — Backend

```bash
cd backend
cargo run
```

Attends le message `DB OK : 1` avant de continuer.

### Terminal 3 — Frontend

```bash
cd frontend
npm start
```

Ouvre ensuite <http://localhost:4200> et clique sur **Mes réservations**.

Pour vérifier l’API sans le navigateur :

```bash
curl -i http://localhost:3000/reservations/temporaire
```

La réponse attendue est `200 OK` avec une liste JSON de réservations.

## Initialisation d’une base vide uniquement

N’exécute cette section que si les tables d’application n’existent pas encore. Depuis la racine du dépôt, applique les migrations dans l’ordre :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/01_user_table.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/02_session_schema.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/03_seed_schedule.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/04_belgian_public_holidays.sql
```

Puis crée les séances futures et le compte démo avec ses inscriptions :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/generate_sessions_through_february_2027.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/examples/reservations_client_temporaire.sql
```

`02_session_schema.sql` n’est pas idempotent : ne la relance pas sur une base déjà initialisée. Le script des réservations temporaires peut, lui, être relancé sans dupliquer l’utilisateur ni les inscriptions.
