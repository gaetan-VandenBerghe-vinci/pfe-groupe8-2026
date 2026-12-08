# Lancer et tester Kineline

Toutes les commandes Docker sont à lancer depuis la racine du dépôt. Les commandes
`cargo` et `npm` précisent le dossier où les exécuter.

## Prérequis et configuration

- Docker avec Docker Compose
- Rust et Cargo
- Node.js et npm
- Le fichier `backend/.env` fourni pour le projet

Le backend charge `backend/.env` au démarrage. Il doit contenir `DATABASE_URL` et
`AUTH_JWT_SECRET` (au moins 32 caractères). Le fichier `.env` est conservé tel que
fourni; ce guide ne demande aucune modification du `.gitignore`.

Les paiements Mollie sont facultatifs pour démarrer l'application. Pour les tester,
configure dans `backend/.env` une clé Mollie de test, une URL HTTPS publique pour le
webhook et l'URL de retour du frontend. Les noms et formats sont dans
[`backend/.env.example`](./backend/.env.example). Mollie ne peut pas appeler un webhook
hébergé uniquement sur `localhost`; utilise une URL HTTPS accessible publiquement.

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

Depuis la racine du dépôt, exécute les fichiers une seule fois, dans cet ordre :

1. `01_user_table.sql`
2. `02_session_schema.sql`
3. `03_seed_schedule.sql`
4. `04_belgian_public_holidays.sql`
5. `05_renommer_tables.sql`
6. `06_auth_password.sql`
7. `07_abonnements.sql`
8. `08_reservations_sans_abonnement.sql`
9. `09_tarifs_reservation.sql`
10. `10_mollie_checkout.sql`
11. `11_compte_gestionnaire.sql`
12. `11_mode_paiement_abonnement.sql`
13. `12_liste_attente.sql`
14. `13_roles_utilisateurs.sql`
15. `14_autoriser_gestionnaires_clients.sql`
16. `15_type_enum_roles.sql`
17. `16_presences_etudiants.sql`
18. `17_informations_personnelles_clients.sql`
19. `18_reservations_duo.sql`
20. `19_paiement_presences.sql`

La boucle suivante applique les fichiers dans l'ordre numérique grâce à leurs préfixes :

```bash
for migration in backend/migration/*.sql; do
  printf 'Application de %s\n' "$migration"
  docker compose -f backend/compose.yaml exec -T db \
    psql -v ON_ERROR_STOP=1 -U user -d simple_api < "$migration" || break
done
```

Les migrations 09 et 10 dépendent du catalogue d'abonnements créé en 07. La migration 11
crée l'espace gestionnaire.

**Ne relance pas cette boucle sur une base déjà initialisée.** Les scripts ne sont pas
enregistrés dans une table de suivi et plusieurs commandes créent des objets sans
`IF NOT EXISTS`. Le renommage et la réorganisation des fichiers ne nécessitent aucune
action sur une base qui possède déjà le schéma final. Pour une base partiellement migrée,
vérifie son schéma et applique les fichiers manquants de la liste dans l’ordre.
Une base déjà migrée jusqu’à la version 17 a besoin de `18_reservations_duo.sql` pour la
réservation à deux et l’affichage des réservations.
La feuille de présence et la confirmation des paiements utilisent `19_paiement_presences.sql`.

Pour une base déjà initialisée, applique aussi une seule fois la migration du mode de
paiement des abonnements. Depuis PowerShell, à la racine du dépôt :

```powershell
cmd /c "docker compose -f backend\compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend\migration\11_mode_paiement_abonnement.sql"
```

Ne relance pas cette commande si la migration a déjà été appliquée.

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
Sans configuration SMTP, les courriels sont envoyés à Mailpit sur `127.0.0.1:1025`.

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
  psql -v ON_ERROR_STOP=1 -v admin_password='admin123' \
  -U user -d simple_api < backend/examples/gestionnaire_demo.sql
```

Connecte-toi avec `gestionnaire@kineline.test` et le mot de passe choisi.

## Compte étudiant de test

Démarre le backend et vérifie que les migrations des rôles (13 à 15) ont été appliquées.
Depuis la racine du dépôt, lance le script; il demande le nom, l'adresse e-mail et le mot de
passe sans afficher ce dernier :

```bash
python3 backend/scripts/create_student.py
```

Le compte est créé via `/auth/register` avec le rôle `etudiant`. Pour utiliser une autre URL
du backend, définis `KINELINE_API_URL` avant de lancer le script.

## Statistiques et données de démonstration (facultatif)

La page **Statistiques** est accessible dans l’espace gestionnaire. Elle présente les
annulations de séances, le taux de remplissage par activité et les comptes sans réservation
récente, sur les 90 derniers jours. L’application ne stocke pas la date de dernière connexion :
« inactif » signifie donc qu’un compte n’a aucune réservation non annulée pour une séance non
annulée sur cette période.

Pour peupler ces indicateurs sur une base locale, crée trois comptes clients de test pendant que
le backend fonctionne. Le mot de passe est réservé aux tests locaux :

```bash
curl -sS -o /dev/null -w 'Compte actif 1 : HTTP %{http_code}\n' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Demo statistiques actif 1","email":"stats-actif-1@kineline.test","password":"DemoStats2026!"}' \
  http://localhost:3000/auth/register

curl -sS -o /dev/null -w 'Compte actif 2 : HTTP %{http_code}\n' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Demo statistiques actif 2","email":"stats-actif-2@kineline.test","password":"DemoStats2026!"}' \
  http://localhost:3000/auth/register

curl -sS -o /dev/null -w 'Compte inactif : HTTP %{http_code}\n' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Demo statistiques inactif","email":"stats-inactif@kineline.test","password":"DemoStats2026!"}' \
  http://localhost:3000/auth/register
```

Une création réussie renvoie `HTTP 201`. Si un compte existe déjà (`HTTP 409`), conserve-le ou
utilise une base locale de test neuve. Depuis la racine du dépôt, exécute ensuite la fixture :

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api \
  < backend/scripts/seed_statistiques_demo.sql
```

La fixture ajoute des séances passées sur les 90 derniers jours (hors jours fériés et périodes
de fermeture), des annulations et des réservations pour les deux comptes actifs. Elle est
facultative, relançable et ne modifie que les séances qu’elle a elle-même créées. Elle ne
nécessite aucune migration et ne doit être utilisée que sur une base locale de test.

## Tester les réservations et abonnements

1. Crée un compte client depuis l'application.
2. Depuis la racine du dépôt, attribue-lui des crédits de test en remplaçant l'adresse :

   ```bash
   docker compose -f backend/compose.yaml exec -T db \
     psql -v ON_ERROR_STOP=1 -v client_email='client.demo@kineline.test' \
     -U user -d simple_api < backend/scripts/seed_reservations_test.sql
   ```

3. Connecte-toi, réserve une séance future, puis vérifie **Mes réservations**.

### Démonstration de la liste d’attente

Sur la base locale migrée, remplis une séance Aquabike à venir avec 16 clients fictifs.
Le script réutilise une séance de démo disponible ou crée un créneau si nécessaire.

```bash
docker compose -f backend/compose.yaml exec -T db \
  psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/scripts/seed_liste_attente_demo.sql
```

Le script affiche la date et l’heure de la séance. Crée un autre compte client pour
rejoindre sa liste d’attente, puis retire un des 16 inscrits depuis **Gestionnaire → Séances**.
Le mail de confirmation est visible dans [Mailpit](http://localhost:8025).
Pour tester l’annulation par un client inscrit, utilise par exemple l’adresse
`demo-attente.camille.laurent@kineline.test` et le mot de passe de démo `DemoKineline2026!`.

### Paiement et annulation

En mode développement (`cargo run`), connecte-toi à un compte client et choisis une formule
d'abonnement dans le parcours de réservation. **Payer en ligne** simule le paiement et active
l'abonnement ainsi que la réservation de la séance choisie. **Payer sur place** active également
l'abonnement et la réservation, en indiquant que le montant reste à régler au comptoir.
Lorsqu'un client possède déjà un abonnement valide, la séance est réservée directement et un
crédit de son abonnement est débité, sans afficher la page de paiement.
La simulation n'est pas disponible avec un backend lancé en mode release.

Pour les notifications d'annulation, réserve une séance prévue dans au moins deux jours,
annule-la depuis **Mes réservations**, puis consulte la boîte locale sur
<http://localhost:8025>. Le même Mailpit reçoit les notifications envoyées par le
gestionnaire lorsqu'une séance est annulée par une période de fermeture.

Pour utiliser un vrai serveur SMTP au lieu de Mailpit, définis `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` et `NOTIFICATION_GESTIONNAIRE_EMAIL`
dans l'environnement du backend. Le port SMTP par défaut est `587`; le port `465`
utilise TLS implicite. Ne définis pas `SMTP_HOST` pour revenir au Mailpit local.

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

Depuis n'importe quel terminal :

```bash
curl -i "http://localhost:3000/seances/jours-feries?du=2026-12-07&au=2026-12-13"
```

Pour vérifier les réservations, connecte-toi d'abord et récupère le jeton Bearer renvoyé :

```bash
curl -i -H "Content-Type: application/json" \
  -d '{"email":"adresse-utilisee@example.test","password":"mot-de-passe"}' \
  http://localhost:3000/auth/login
```

Puis utilise ce jeton :

```bash
curl -i -H "Authorization: Bearer <jeton>" http://localhost:3000/reservations
```
