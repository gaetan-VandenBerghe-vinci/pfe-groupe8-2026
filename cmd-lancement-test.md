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

Laisse ce terminal ouvert. Attends le message `DB OK : 1`.

### 3. Démarrer le site

```bash
cd frontend
npm start
```

Laisse ce terminal ouvert et ouvre <http://localhost:4200>.

## Préparer « Mes réservations » (une seule fois)

Cette étape ajoute un client de démonstration et ses réservations aux prochaines séances déjà
présentes dans la base. Depuis la racine du dépôt, exécute :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -U user -d simple_api < backend/examples/reservations_client_temporaire.sql
```

Cette commande utilise PostgreSQL dans Docker : il n’est pas nécessaire d’installer `psql`.
Elle peut être relancée sans dupliquer le client ni ses inscriptions. **Ne rejoue pas les migrations**
pour préparer cette page.

## Créer ou réinitialiser le compte gestionnaire

Le compte est déjà présent dans la base de démonstration; cette étape n’est pas nécessaire au
lancement habituel. Pour le créer ou changer son mot de passe, depuis la racine du dépôt, remplace
`VOTRE_MOT_DE_PASSE` par un mot de passe d’au moins 8 caractères :

```bash
docker compose -f backend/compose.yaml exec -T db psql -v ON_ERROR_STOP=1 -v admin_password='VOTRE_MOT_DE_PASSE' -U user -d simple_api < backend/examples/gestionnaire_demo.sql
```

Le mot de passe est haché par PostgreSQL; le script ne stocke que son hash.

## À montrer pendant le checkup

- Accueil : présentation des activités.
- Menu **Aquabike**, **Aquapower** ou **Aquagym** : séances chargées depuis PostgreSQL.
- **Mes réservations** : ouvre <http://localhost:4200/reservations> pour voir les inscriptions du compte de démonstration.
- Espace gestionnaire : ouvre <http://localhost:4200/gestionnaire> et se connecter avec `gestionnaire@kineline.test` / `admin123`.
- Dans le tableau de bord, les boutons d’action sont visibles mais désactivés : leur fonctionnement viendra dans une prochaine étape.

La base de démonstration conserve ses données dans le volume Docker. Pour le lancement habituel,
démarre uniquement la base, l’API et le frontend ; ne rejoue pas les migrations ni les scripts de
préparation.

## À noter

Le compte gestionnaire et les données de démonstration sont déjà dans la base existante. Les scripts
de préparation ne sont utiles que si tu dois recréer ces données.
