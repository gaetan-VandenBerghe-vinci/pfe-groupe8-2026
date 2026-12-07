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
docker compose -f backend/compose.yaml up -d db mailpit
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

Définis `AUTH_JWT_SECRET` dans l’environnement du backend. Le fichier `backend/.env`
est suivi par Git. Fournis les clés personnelles et les clés SMTP au processus qui
lance le backend.

### 3. Appliquer les migrations

Sur une base vide, exécute ce bloc PowerShell depuis la racine du dépôt.
Le catalogue des abonnements précède les tarifs et les paiements Mollie.
`11_reservations_credits.sql` est une copie de `08_reservations_credits.sql`.

```powershell
$migrationsKineline = @(
  '01_user_table.sql'
  '02_session_schema.sql'
  '03_seed_schedule.sql'
  '04_belgian_public_holidays.sql'
  '05_renommer_tables.sql'
  '06_auth_password.sql'
  '07_legacy_password_nullable.sql'
  '08_reservations_credits.sql'
  '09_uml_subscription_catalog.sql'
  '09_supprimer_client_demo.sql'
  '09_tarifs_reservation.sql'
  '10_compte_gestionnaire.sql'
  '10_reservations_sans_abonnement.sql'
  '10_mollie_checkout.sql'
)
foreach ($migration in $migrationsKineline) {
  Get-Content -Raw -Encoding utf8 -LiteralPath "backend/migration/$migration" |
    docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api
  if ($LASTEXITCODE -ne 0) { throw "Échec de $migration" }
}
```

Sur une base existante, vérifie les migrations déjà appliquées et exécute les fichiers
manquants. Les migrations des crédits et du catalogue ont changé de nom sur cette
branche. Si ton schéma contient déjà `abonnements_legacy` et `abonnement_clients`,
le catalogue a déjà été installé.

### 4. Générer les séances à venir

Après les migrations, crée les séances planifiées jusqu'à fin février 2027 :

```powershell
Get-Content -Raw -Encoding utf8 backend/scripts/generate_sessions_through_february_2027.sql |
  docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api
```

## Démarrer le site

Ouvre trois terminaux. Démarre PostgreSQL à chaque session de développement :

**Terminal 1 — depuis la racine du dépôt :**

```bash
docker compose -f backend/compose.yaml up -d db mailpit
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

## Configurer et tester les notifications

Sans `SMTP_HOST`, le backend envoie les messages à Mailpit. Ouvre <http://localhost:8025>
pour les lire. L’adresse du gestionnaire vaut `gestionnaire@kineline.test` par défaut.

### Activer l’envoi réel

1. Configure une adresse expéditrice autorisée chez ton fournisseur SMTP. Pour Brevo,
   configure l’expéditeur et son domaine, puis génère une clé dans les réglages SMTP.
2. Dans le terminal PowerShell où tu lances le backend, définis la configuration.
   Adapte l’hôte et le port si tu utilises un autre fournisseur.

```powershell
$env:SMTP_HOST = 'smtp-relay.brevo.com'
$env:SMTP_PORT = '587'
$env:SMTP_USERNAME = 'identifiant-smtp-du-fournisseur'
$env:SMTP_FROM = 'Kineline <notifications@ton-domaine.be>'
$env:NOTIFICATION_GESTIONNAIRE_EMAIL = 'ton-adresse-de-test@ton-domaine.be'
$env:SMTP_PASSWORD = [System.Net.NetworkCredential]::new(
    '', (Read-Host 'Clé SMTP' -AsSecureString)
).Password
cd backend
cargo run
```

Le backend utilise STARTTLS sur le port 587 ou TLS implicite sur le port 465.
La saisie de la clé est masquée et la variable reste limitée à ce terminal et à
ses processus enfants. Pour revenir à Mailpit, ouvre un nouveau terminal.

### Vérifier les envois

1. Hors connexion, choisis une séance prévue dans au moins deux jours et clique sur
   **Réserver sans abonnement**. Saisis ton adresse pour recevoir la confirmation.
2. Ouvre le lien reçu et confirme l’annulation. Le gestionnaire reçoit la notification.
   L’annulation d’une réservation depuis **Mes réservations** utilise le même envoi.
3. Pour tester l’annulation d’une séance par le gestionnaire, réserve une autre séance
   avec une adresse de test. Depuis l’espace gestionnaire, crée ou étends une période de
   fermeture pour couvrir cette séance. L’adresse de l’inscrit reçoit **Annulation de
   votre séance**, avec le créneau et le motif. En mode local, le message apparaît dans
   Mailpit. Le backend envoie les avis en arrière-plan après avoir enregistré la fermeture.

Avec l’adresse par défaut, le lien d’annulation s’ouvre sur le PC qui fait tourner le
frontend. Pour un lien utilisable depuis un autre appareil, définis `FRONTEND_BASE_URL`
sur l’adresse publique du site et configure aussi l’adresse de l’API utilisée par Angular
et l’origine autorisée par le backend.

En cas d’échec SMTP, la réservation ou l’annulation reste enregistrée et le backend
journalise l’échec. La confirmation invitée indique à l’écran si le mail a pu être envoyé.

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
