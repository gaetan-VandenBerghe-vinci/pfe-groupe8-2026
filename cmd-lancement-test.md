# Lancer et tester Kineline

Toutes les commandes Docker sont à lancer depuis la racine du dépôt. Les commandes
`cargo` et `npm` indiquent le dossier où les exécuter.

## Prérequis

- Docker avec Docker Compose
- Rust et Cargo
- Node.js et npm
- Le fichier `backend/.env` fourni pour le projet

Le backend charge `backend/.env` au démarrage. Vérifie que `DATABASE_URL` cible PostgreSQL
sur le port local `5434` et que `AUTH_JWT_SECRET` contient au moins 32 caractères.
Le fichier `.env` est conservé tel que fourni ; ces instructions ne demandent aucune
modification du `.gitignore`.

## Première initialisation d'une base vide

Ne suis cette section que si la base ne contient pas encore le schéma de l'application.
Le backend n'applique pas les migrations automatiquement.

### 1. Démarrer PostgreSQL et Mailpit

```bash
docker compose -f backend/compose.yaml up -d db mailpit
docker compose -f backend/compose.yaml ps
docker compose -f backend/compose.yaml exec -T db pg_isready -U user -d simple_api
```

Le port PostgreSQL sur la machine est `5434`. Mailpit est accessible sur
<http://localhost:8025>.

### 2. Appliquer les migrations

Depuis la racine du dépôt, exécute les fichiers une seule fois, dans l'ordre numérique :

1. `01_user_table.sql`
2. `02_session_schema.sql`
3. `03_seed_schedule.sql`
4. `04_belgian_public_holidays.sql`
5. `05_renommer_tables.sql`
6. `06_auth_password.sql`
7. `07_abonnements.sql`
8. `08_reservations_sans_abonnement.sql`
9. `09_compte_gestionnaire.sql`

La boucle suivante respecte cet ordre grâce aux préfixes numériques :

```bash
for migration in backend/migration/*.sql; do
  printf 'Application de %s\n' "$migration"
  docker compose -f backend/compose.yaml exec -T db \
    psql -v ON_ERROR_STOP=1 -U user -d simple_api < "$migration" || exit 1
done
```

Les migrations `07_abonnements.sql` et `08_reservations_sans_abonnement.sql` créent
le schéma final utilisé par le backend.

**Ne relance pas cette boucle sur une base déjà initialisée.** Les scripts ne sont pas
enregistrés dans une table de suivi et plusieurs commandes créent des objets sans
`IF NOT EXISTS`. Le renommage et la fusion des fichiers ne nécessitent aucune action
sur une base qui possède déjà le schéma final. Pour une base partiellement migrée,
vérifie son schéma avant d'appliquer un script individuel.

### 3. Générer les séances à venir

Le script ajoute les séances planifiées jusqu'au 28 février 2027, sans doublonner les
séances déjà présentes :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api \
  < backend/scripts/generate_sessions_through_february_2027.sql
```

## Démarrer l'application

Garde PostgreSQL démarré, puis ouvre deux terminaux.

**Terminal 1 — backend :**

```bash
cd backend
cargo run
```

Le backend écoute sur le port `3000`. Au démarrage, il doit afficher `DB OK : 1`.
Si la connexion échoue, vérifie que PostgreSQL fonctionne et que `DATABASE_URL` dans
`backend/.env` utilise le port `5434`.

**Terminal 2 — frontend :**

La première fois seulement, installe les dépendances avec `npm ci` :

```bash
cd frontend
npm ci
npm start
```

Pour les démarrages suivants, `npm start` suffit. Ouvre ensuite
<http://localhost:4200>.

## Compte gestionnaire de démonstration (facultatif)

Après les migrations, crée ou réinitialise le compte gestionnaire avec un mot de passe
d'au moins 8 caractères :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -v admin_password='choisir-un-mot-de-passe' \
  -U user -d simple_api < backend/examples/gestionnaire_demo.sql
```

Connecte-toi avec `gestionnaire@kineline.test` et le mot de passe choisi.

## Tester les réservations avec abonnement

1. Crée un compte client depuis l'application.
2. Depuis la racine du dépôt, attribue-lui les crédits de test en remplaçant l'adresse :

   ```bash
   docker compose -f backend/compose.yaml exec -T db \
     psql -v ON_ERROR_STOP=1 -v client_email='client.demo@kineline.test' \
     -U user -d simple_api < backend/scripts/seed_reservations_test.sql
   ```

3. Connecte-toi dans l'application, réserve une séance future, puis vérifie **Mes réservations**.

Pour tester les courriels d'annulation, réserve une séance prévue dans au moins deux jours,
annule-la depuis **Mes réservations**, puis consulte la boîte locale sur
<http://localhost:8025>.

## Vérifications automatisées

Depuis `backend/` :

```bash
cargo fmt --check
cargo test
cargo clippy --all-targets -- -D warnings
```

Depuis `frontend/` :

```bash
npm test
npm run build
```

Pour lancer uniquement les tests de l'interface gestionnaire :

```bash
npm test -- --include app/pages/gestionnaire/gestionnaire.spec.ts
```

## Vérifications rapides de l'API

Depuis n'importe quel terminal, vérifie que les jours fériés sont accessibles :

```bash
curl -i "http://localhost:3000/seances/jours-feries?du=2026-12-07&au=2026-12-13"
```

Pour tester les réservations, connecte d'abord un client et récupère le jeton Bearer
renvoyé par l'API :

```bash
curl -i -H "Content-Type: application/json" \
  -d '{"email":"adresse-utilisee@example.test","password":"mot-de-passe"}' \
  http://localhost:3000/auth/login
```

Puis utilise le jeton reçu :

```bash
curl -i -H "Authorization: Bearer <jeton>" http://localhost:3000/reservations
```
