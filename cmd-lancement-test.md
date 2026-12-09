# Lancer et tester Kineline

Toutes les commandes sont à exécuter depuis la racine du dépôt, sauf indication contraire.

## Prérequis et configuration

- Docker avec Docker Compose
- Rust et Cargo
- Node.js et npm
- Le fichier `backend/.env` configuré (`DATABASE_URL` et `AUTH_JWT_SECRET` d’au moins 32 caractères)

Sans configuration SMTP dans `backend/.env`, les e-mails sont envoyés vers le serveur Mailpit local (`127.0.0.1:1025`).

## Démarrer PostgreSQL et Mailpit (initialisation automatique)

```bash
docker compose -f backend/compose.yaml up -d db mailpit
docker compose -f backend/compose.yaml ps
docker compose -f backend/compose.yaml exec -T db pg_isready -U user -d simple_api
```

Au premier démarrage (volume vide), PostgreSQL exécute automatiquement les scripts SQL de `backend/database/` dans l’ordre :

1. `01_schema.sql` : schéma complet des tables, contraintes, index et jours fériés belges.
2. `02_donnees_reference.sql` : activités (`aquabike`, `aquagym`, `aquapower`), 21 créneaux hebdomadaires et grille des tarifs/abonnements.
3. `03_donnees_demo.sql` : séances (89 jours passés et 120 jours à venir hors jours fériés), comptes de démonstration, abonnements actifs/prévus, données de statistiques et séance complète pour tester la liste d’attente.

- PostgreSQL est exposé sur `localhost:5434`.
- L’interface web de Mailpit est accessible sur <http://localhost:8025>.

> Pour repartir d’une base vierge et ré-exécuter automatiquement `backend/database/` :
>
> ```bash
> docker compose -f backend/compose.yaml down -v
> docker compose -f backend/compose.yaml up -d db mailpit
> ```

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
npm ci      # au premier lancement uniquement
npm start
```

L’application est accessible sur <http://localhost:4200>.

## Comptes de démonstration déjà disponibles

Tous les comptes pré-créés utilisent le mot de passe **`demo2026`** :

| Rôle | E-mail | Contenu pré-rempli |
| --- | --- | --- |
| Gestionnaire | `gestionnaire@kineline.test` | Accès à `/gestionnaire` (séances, clients, abonnements, statistiques, fermetures) |
| Étudiant | `etudiant@kineline.test` | Accès à `/etudiant` (pointage des présences et paiements) |
| Client | `client.demo@kineline.test` | Abonnement Aquabike actif (10 séances) |
| Client | `client.abonnements@kineline.test` | Abonnements Aquapower (actif + prévu) et Aquagym (actif) |

### Tester la liste d’attente et les notifications

1. Une séance **Aquabike** à venir (dans 3 jours ou plus) est déjà remplie à `16/16` par des clients fictifs.
2. Connecte-toi avec un autre compte client (par exemple `client.demo@kineline.test`) et rejoins sa liste d’attente.
3. Connecte-toi en tant que gestionnaire (`gestionnaire@kineline.test`) et retire un inscrit depuis **Gestionnaire → Séances**.
4. Vérifie les e-mails envoyés dans Mailpit sur <http://localhost:8025>.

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
