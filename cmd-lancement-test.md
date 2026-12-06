# Lancer et tester le site Kineline

Toutes les commandes Docker ci-dessous sont à lancer depuis la racine du dépôt
(`pfe-groupe8-2026`). Les commandes `cargo` et `npm` précisent le dossier dans lequel
elles doivent être exécutées.

## Pré-requis

- Docker avec Docker Compose
- Rust/Cargo
- Node.js et npm

## Première initialisation d'une base vide

N'exécute cette section que si la base ne contient pas encore les tables de l'application.
Les migrations ne sont pas appliquées automatiquement au démarrage.

### 1. Démarrer PostgreSQL

Depuis la racine :

```bash
docker compose -f backend/compose.yaml up -d db
docker compose -f backend/compose.yaml ps
docker compose -f backend/compose.yaml exec -T db pg_isready -U user -d simple_api
```

Le dernier message doit indiquer que PostgreSQL accepte les connexions. Le port publié
sur la machine est `5434`.

### 2. Configurer la connexion de l'API

Dans `backend/.env`, vérifie que `DATABASE_URL` utilise l'hôte et le port correspondant
à une API lancée directement sur la machine :

```env
DATABASE_URL=postgres://user:password@localhost:5434/simple_api
```

`AUTH_JWT_SECRET` doit également être défini. Pour en générer un :

```bash
openssl rand -hex 32
```

Copie la valeur générée dans `backend/.env` sous la forme
`AUTH_JWT_SECRET=<valeur>`. Ne remplace pas une clé déjà configurée sans raison et ne
partage pas ce fichier.

### 3. Appliquer les migrations

Applique les migrations une seule fois, depuis la racine, dans l'ordre ci-dessous :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/01_user_table.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/02_session_schema.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/03_seed_schedule.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/04_belgian_public_holidays.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/05_renommer_tables.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/06_auth_password.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/07_legacy_password_nullable.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/09_reservations_credits.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/08_uml_subscription_catalog.sql
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/migration/10_compte_gestionnaire.sql
```

L'ordre `09` puis `08` est intentionnel : `09_reservations_credits.sql` crée le schéma
de crédits historique que `08_uml_subscription_catalog.sql` transforme en catalogue
d'abonnements et abonnements clients. Dans l'état actuel du dépôt, `11_reservations_credits.sql`
recrée ce schéma historique et ne doit pas être exécutée après `08` : elle ferait doublon
et échouerait sur les tables déjà créées.

Ne relance pas `02_session_schema.sql` ni les autres migrations sur une base déjà
initialisée. Les migrations ne disposent pas encore d'un suivi automatique ; pour une
base existante, vérifie d'abord celles qui ont déjà été appliquées au lieu de rejouer
toute la liste.

### 4. Générer les séances à venir

Après les migrations, crée les séances planifiées jusqu'à fin février 2027 :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/generate_sessions_through_february_2027.sql
```

## Démarrer le site

Ouvre trois terminaux. Démarre PostgreSQL à chaque session de développement :

**Terminal 1 — depuis la racine du dépôt :**

```bash
docker compose -f backend/compose.yaml up -d db
docker compose -f backend/compose.yaml exec -T db pg_isready -U user -d simple_api
```

**Terminal 2 — depuis `backend/` :**

```bash
cd backend
cargo run
```

Attends le message `DB OK : 1`. Si Cargo affiche `PoolTimedOut`, vérifie que le
conteneur PostgreSQL est démarré et que `DATABASE_URL` vise `localhost:5434`.

**Terminal 3 — depuis `frontend/` :**

La première fois seulement, installe les dépendances avec `npm ci`. Puis démarre
l'application :

```bash
cd frontend
npm ci
npm start
```

Pour les lancements suivants, `npm ci` n'est pas nécessaire :

```bash
cd frontend
npm start
```

Ouvre <http://localhost:4200>. Les séances sont consultées depuis la page d'accueil ;
la navigation vers « Mes réservations » apparaît après la connexion d'un client.

## Compte de démonstration de la base locale actuelle

Le compte ci-dessous a été créé directement dans la base PostgreSQL locale pour tester
les réservations :

- E-mail : `demo.reservations@kineline.test`
- Mot de passe : `user123`
- Réservation vérifiée : Aquabike, le 7 décembre 2026 à 18 h 30

Connecte-toi avec ces identifiants dans l'application, puis ouvre **Mes réservations**.
Ce compte est uniquement un compte de développement. Il est présent dans le volume
PostgreSQL local actuel ; il ne sera pas recréé automatiquement si ce volume ou la base
est remplacé. L'inscription normale exige un mot de passe d'au moins 8 caractères.

## Créer un autre compte client et tester une réservation

1. Dans l'application, ouvre **Se connecter**, puis **Créer un compte**.
2. Après l'inscription, adapte la ligne `\set client_email ...` au début de
   `backend/scripts/seed_reservations_test.sql` pour mettre l'adresse utilisée à
   l'inscription.
3. Depuis la racine, attribue au compte les crédits gratuits de test :

   ```bash
   docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/seed_reservations_test.sql
   ```

4. Depuis l'application, choisis une activité, réserve une séance future, puis ouvre
   **Mes réservations** pour vérifier qu'elle apparaît.

Le script ajoute les crédits de test ; il ne crée pas de compte client et ne réserve
pas de séance automatiquement.

## Tester l'espace gestionnaire (facultatif)

La migration `10_compte_gestionnaire.sql` crée le schéma requis. Pour créer ou
réinitialiser le compte de démonstration, choisis un mot de passe d'au moins 8 caractères
et lance cette commande depuis la racine :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -v admin_password='choisir-un-mot-de-passe' -U user -d simple_api < backend/examples/gestionnaire_demo.sql
```

Connecte-toi ensuite avec l'adresse `gestionnaire@kineline.test` et le mot de passe
choisi dans la commande.

## Vérifications rapides

Depuis un autre terminal, cette requête vérifie que l'API répond et que les jours fériés
sont servis :

```bash
curl -i "http://localhost:3000/seances/jours-feries?du=2026-12-07&au=2026-12-13"
```

Pour vérifier l'authentification, inscris-toi dans l'application ou utilise le compte
créé, puis connecte-toi avec l'API :

```bash
curl -i -H "Content-Type: application/json" \
  -d '{"email":"adresse-utilisee@example.test","password":"mot-de-passe"}' \
  http://localhost:3000/auth/login
```

La réponse contient un jeton Bearer valable 24 heures. Le point de terminaison
`/auth/me` permet ensuite de vérifier ce jeton :

```bash
curl -i -H "Authorization: Bearer <jeton>" http://localhost:3000/auth/me
```
