# Démarrer le site pour le checkup

## À chaque lancement

Depuis la racine du dépôt, ouvre trois terminaux.

### 1. Démarrer la base de données

```bash
docker compose -f backend/compose.yaml up -d db
```

Attends quelques secondes que PostgreSQL démarre.

### 2. Démarrer l’API

```bash
cd backend
cargo run
```

Configure une clé privée JWT dans `backend/.env` avant le premier lancement.
Génère une clé avec `openssl rand -hex 32`, puis ajoute-la ainsi :

```env
AUTH_JWT_SECRET=<clé générée>
```

Le backend refuse de démarrer si cette clé contient moins de 32 octets.
Attends le message `DB OK : 1` avant de continuer.

### 3. Démarrer le site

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
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/05_renommer_tables.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/06_auth_password.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/07_legacy_password_nullable.sql
```

Puis crée les séances futures :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/generate_sessions_through_february_2027.sql
```

`02_session_schema.sql` n’est pas idempotent : ne la relance pas sur une base déjà initialisée. Si les migrations 01 à 05 sont déjà appliquées, exécute seulement `06_auth_password.sql` et `07_legacy_password_nullable.sql`.

## Authentification

L’inscription et la connexion sont disponibles sur `/auth/register` et `/auth/login`. Les deux renvoient un jeton Bearer valable 24 heures. Pour vérifier le jeton et récupérer le compte courant :

```bash
curl -H "Authorization: Bearer <jeton>" http://localhost:3000/auth/me
```

L’inscription attend un JSON avec `name`, `email` et `password`. Les comptes dont `password_hash` est vide ne peuvent pas se connecter avant la mise en place d’une réinitialisation de mot de passe.
