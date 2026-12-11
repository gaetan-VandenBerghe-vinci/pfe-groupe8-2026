# Kineline — Déploiement avec Docker Compose

Voici les étapes à suivre pour déployer et lancer notre site web en local avec Docker Compose.

## Lancement de l'application

1. À la racine du projet :

```bash
docker compose up -d --build
```

## Accès à l'application

- **Site web (Angular)** : <http://localhost:4200>
- **API Backend (Rust / Axum)** : <http://localhost:3000>
- **Boîte mail de test (Mailpit)** : <http://localhost:8025> (pour consulter tous les e-mails de notification envoyés)

## Comptes de démonstration

Tous les comptes qu'on a initialisé en bd utilisent le mot de passe demo2026 :

- **Gestionnaire** : `gestionnaire@kineline.test`
- **Étudiant (accueil / présences)** : `etudiant@kineline.test`
- **Client avec abonnement Aquabike** : `client.demo@kineline.test`
- **Client avec abonnements actifs et prévu** : `client.abonnements@kineline.test`

## Arrêter ou réinitialiser l'application

- Pour arrêter les conteneurs tout en gardant les données :

```bash
docker compose down
```

- Pour tout arrêter et réinitialiser complètement la base de données avec les données de démonstration de départ :

```bash
docker compose down -v
docker compose up -d --build
```
