# Lancer le test des réservations

## À chaque lancement

Ouvre trois terminaux depuis la racine du dépôt.

### Terminal 1 — PostgreSQL et Mailpit

```bash
docker compose -f backend/compose.yaml up -d db mailpit
```

### Terminal 2 — Backend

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

### Terminal 3 — Frontend

```bash
cd frontend
npm start
```

Ouvre ensuite <http://localhost:4200>, connecte-toi et clique sur **Mes réservations**. La liste est vide si le compte n’a aucune inscription.

Pour vérifier l’API sans le navigateur :

```bash
curl -i -H "Authorization: Bearer <jeton>" http://localhost:3000/reservations
```

La réponse attendue est `200 OK` avec une liste JSON de réservations.

## Tester le mail d’annulation

1. Crée un compte avec l’adresse `client.demo@kineline.test` depuis **Connexion**.
2. Attribue-lui des crédits de test dans la base de développement avec la commande ci-dessous.
3. Réserve une séance prévue dans au moins deux jours pour avoir le temps de l’annuler.
4. Dans **Mes réservations**, clique sur **Annuler la réservation**, puis confirme.
5. Ouvre <http://localhost:8025>. Le mail doit apparaître dans Mailpit avec le nom du client et les détails de la séance.

Exécute cette commande depuis la racine du dépôt, après avoir généré les séances futures.

```powershell
Get-Content -Raw -Encoding utf8 backend/scripts/seed_reservations_test.sql |
  docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -v client_email=client.demo@kineline.test -U user -d simple_api
```

Mailpit fonctionne sans compte. L’adresse de démonstration du gestionnaire est `gestionnaire@kineline.test`. Pour la modifier, ajoute `NOTIFICATION_GESTIONNAIRE_EMAIL` à `backend/.env` et relance le backend. Les messages sont consultables dans la boîte locale de Mailpit.

Si Mailpit est indisponible au moment de l’annulation, le backend conserve l’annulation et journalise l’échec de l’envoi. L’envoi n’est pas retenté automatiquement.

## Tester une réservation sans abonnement

Avec un compte sans crédit utilisable pour la séance choisie, clique sur **Réserver**, puis sur **Réserver sans abonnement**. La séance apparaît dans **Mes réservations**.

Hors connexion, choisis **Réserver sans abonnement** et remplis le nom et l’adresse e-mail. Pour essayer l’annulation, choisis une séance dans au moins deux jours et ouvre le lien de confirmation reçu dans Mailpit. Le lien affiche la séance avant de demander une confirmation. Il utilise `http://localhost:4200` par défaut. Si le frontend tourne à une autre adresse, définis `FRONTEND_BASE_URL` dans `backend/.env`.

## Initialisation d’une base vide uniquement

N’exécute cette section que si les tables d’application n’existent pas encore. Depuis la racine du dépôt, applique les migrations dans l’ordre :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/01_user_table.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/02_session_schema.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/03_seed_schedule.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/04_belgian_public_holidays.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/05_renommer_tables.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/06_auth_password.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/06_reservations_credits.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/07_legacy_password_nullable.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/08_uml_subscription_catalog.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/09_supprimer_client_demo.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/10_reservations_sans_abonnement.sql
```

Puis crée les séances futures :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/generate_sessions_through_february_2027.sql
```

Sur une base déjà initialisée, applique uniquement les migrations manquantes dans l’ordre.

## Retirer le compte de démonstration d’une base existante

Une fois les migrations précédentes appliquées, exécute la migration 09 depuis la racine du dépôt. Elle supprime l’ancien « Client temporaire » et les inscriptions rattachées à ce compte.

```powershell
Get-Content -Raw -Encoding utf8 backend/migration/09_supprimer_client_demo.sql | docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api
```

## Authentification

L’inscription et la connexion sont disponibles sur `/auth/register` et `/auth/login`. Les deux renvoient un jeton Bearer valable 24 heures. Pour vérifier le jeton et récupérer le compte courant :

```bash
curl -H "Authorization: Bearer <jeton>" http://localhost:3000/auth/me
```

L’inscription attend un JSON avec `name`, `email` et `password`. Les comptes dont `password_hash` est vide ne peuvent pas se connecter avant la mise en place d’une réinitialisation de mot de passe.
