# Lancer et tester Kineline

Toutes les commandes sont à exécuter depuis la racine du dépôt, sauf indication contraire.

## Prérequis et configuration

- Docker avec Docker Compose
- Rust et Cargo
- Node.js et npm
- Le fichier `backend/.env` configuré (`DATABASE_URL` et `AUTH_JWT_SECRET` d’au moins 32 caractères)

Les paiements Mollie sont facultatifs en local. Sans configuration SMTP dans `backend/.env`, les e-mails sont envoyés vers le serveur Mailpit local (`127.0.0.1:1025`).

## Première initialisation d’une base vide

Ne suis cette section que si la base PostgreSQL ne contient pas encore le schéma de l’application.

### 1. Démarrer PostgreSQL et Mailpit

```bash
docker compose -f backend/compose.yaml up -d db mailpit
docker compose -f backend/compose.yaml ps
docker compose -f backend/compose.yaml exec -T db pg_isready -U user -d simple_api
```

- PostgreSQL est exposé sur `localhost:5434`.
- L’interface web de Mailpit est accessible sur <http://localhost:8025>.

### 2. Appliquer les migrations

Depuis la racine du dépôt, exécute les scripts SQL dans l’ordre (`01` à `18`) :

```bash
for migration in backend/migration/*.sql; do
  printf 'Application de %s\n' "$migration"
  docker compose -f backend/compose.yaml exec -T db \
    psql -v ON_ERROR_STOP=1 -U user -d simple_api < "$migration" || break
done
```

> **Ne relance pas cette boucle sur une base déjà initialisée.** Pour une base existante, vérifie les tables/colonnes déjà présentes et n’applique que les migrations manquantes (par exemple `17_informations_personnelles_clients.sql` et `18_supprimer_sessions_gestionnaire.sql`).

### 3. Générer les séances à venir

Ajoute les séances planifiées jusqu’au 28 février 2027 (sans doublonner les séances existantes) :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api \
  < backend/scripts/generate_sessions_through_february_2027.sql
```

## Démarrer l’application

Garde PostgreSQL et Mailpit démarrés, puis ouvre deux terminaux.

**Terminal 1 — backend :**

```bash
cd backend
cargo run
```

Le backend écoute sur <http://localhost:3000> et doit afficher `DB OK : 1` au démarrage.

**Terminal 2 — frontend :**

```bash
cd frontend
npm ci      # la première fois uniquement
npm start
```

L’application est accessible sur <http://localhost:4200>.

## Comptes de test (client, étudiant, gestionnaire)

L’inscription attend les champs `prenom`, `nom`, `date_naissance` (`YYYY-MM-DD`), `email` et `password`.

### Compte étudiant de test

Pendant que le backend tourne, crée un compte avec le rôle `etudiant` :

```bash
curl -i -H 'Content-Type: application/json' \
  -d '{"prenom":"Camille","nom":"Etudiant","date_naissance":"2002-05-14","email":"etudiant@kineline.test","password":"DemoKineline2026!","role":"etudiant"}' \
  http://localhost:3000/auth/register
```

### Compte gestionnaire de test

Le rôle `gestionnaire` ne peut pas être choisi à l’inscription. Crée d’abord le compte via l’interface ou `/auth/register`, puis passe son rôle à `gestionnaire` dans la table `clients` :

```bash
curl -i -H 'Content-Type: application/json' \
  -d '{"prenom":"Equipe","nom":"Gestionnaire","date_naissance":"1990-01-01","email":"gestionnaire@kineline.test","password":"admin1234"}' \
  http://localhost:3000/auth/register

docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api \
  -c "UPDATE clients SET role = 'gestionnaire' WHERE email = 'gestionnaire@kineline.test';"
```

Connecte-toi ensuite sur `/connexion` avec `gestionnaire@kineline.test` et le mot de passe `DemoKineline2026!`.

## Données de démonstration (facultatif)

### Statistiques gestionnaire (90 derniers jours)

Crée les trois comptes attendus par la fixture pendant que le backend tourne :

```bash
curl -sS -o /dev/null -w 'Compte actif 1 : HTTP %{http_code}\n' \
  -H 'Content-Type: application/json' \
  -d '{"prenom":"Demo","nom":"ActifUn","date_naissance":"1995-03-10","email":"stats-actif-1@kineline.test","password":"DemoStats2026!"}' \
  http://localhost:3000/auth/register

curl -sS -o /dev/null -w 'Compte actif 2 : HTTP %{http_code}\n' \
  -H 'Content-Type: application/json' \
  -d '{"prenom":"Demo","nom":"ActifDeux","date_naissance":"1996-07-22","email":"stats-actif-2@kineline.test","password":"DemoStats2026!"}' \
  http://localhost:3000/auth/register

curl -sS -o /dev/null -w 'Compte inactif : HTTP %{http_code}\n' \
  -H 'Content-Type: application/json' \
  -d '{"prenom":"Demo","nom":"Inactif","date_naissance":"1994-11-05","email":"stats-inactif@kineline.test","password":"DemoStats2026!"}' \
  http://localhost:3000/auth/register
```

Exécute ensuite la fixture depuis la racine du dépôt :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api \
  < backend/scripts/seed_statistiques_demo.sql
```

### Crédits d’abonnements pour un client de test

1. Crée un compte client depuis l’application (ou via `/auth/register`).
2. Attribue-lui des crédits de test en remplaçant `client_email` :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -v client_email='client.demo@kineline.test' \
  -U user -d simple_api < backend/scripts/seed_reservations_test.sql
```

### Démonstration de la liste d’attente

Remplit une séance Aquabike à venir avec 16 clients fictifs :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/seed_liste_attente_demo.sql
```

Tu peux ensuite rejoindre la liste d’attente avec un autre compte client, puis retirer un des inscrits depuis **Gestionnaire → Séances** et vérifier les e-mails reçus dans <http://localhost:8025>.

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
