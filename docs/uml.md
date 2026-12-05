# Schéma de la base de données

Ce diagramme décrit les tables produites par les migrations, y compris les ajouts pour les
réservations. Les noms et types affichés correspondent au schéma PostgreSQL réel. Les différences
qui restent par rapport à l’UML d’origine sont récapitulées en fin de document.

```mermaid
erDiagram
    TYPE_SPORTS {
        INTEGER type_sport_id PK
        TEXT nom
        TEXT code UK
    }

    CRENEAUX_RECURRENTS {
        INTEGER creneau_recurrent_id PK
        INTEGER type_sport_id FK
        SMALLINT jour_iso
        TIME heure_debut
        TIME heure_fin
        INTEGER places_max
    }

    SEANCES {
        INTEGER seance_id PK
        INTEGER creneau_recurrent_id FK
        DATE date
        TIMESTAMPTZ heure_debut
        TIMESTAMPTZ heure_fin
        INTEGER places_max
        TEXT etat
        TEXT motif_annulation "nullable"
    }

    CLIENTS {
        INTEGER client_id PK
        TEXT nom
        TEXT email UK
        TEXT password_hash "nullable"
    }

    ABONNEMENTS {
        INTEGER abonnement_id PK
        INTEGER nombre_seance
        NUMERIC_10_2 prix
        INTEGER duree
        INTEGER type_sport_id FK
    }

    ABONNEMENT_CLIENTS {
        INTEGER ligne_abonnement_id PK
        INTEGER client_id FK
        INTEGER abo_id FK
        DATE date_debut
        DATE date_fin
        INTEGER nb_seance_restante
        TEXT statut
    }

    ABONNEMENTS_LEGACY {
        INTEGER abonnement_id PK
        INTEGER client_id FK
        INTEGER type_sport_id FK
        DATE date_debut
        DATE date_fin
        INTEGER seances_total
        INTEGER seances_restantes
        TEXT etat
        TIMESTAMPTZ date_creation
    }

    INSCRIPTIONS_SEANCES {
        BIGINT inscription_seance_id PK
        INTEGER seance_id FK
        INTEGER client_id FK
        INTEGER ligne_abonnement_id FK "nullable"
        INTEGER abonnement_id FK "nullable legacy"
        INTEGER client_reservant_id FK
        TEXT status_paiement "nullable on legacy rows"
        TIMESTAMPTZ date_inscription
        TIMESTAMPTZ date_annulation "nullable"
    }

    PERIODES_FERMETURE {
        INTEGER periode_fermeture_id PK
        DATE date_debut
        DATE date_fin
        TEXT motif
    }

    TYPE_SPORTS ||--o{ CRENEAUX_RECURRENTS : propose
    CRENEAUX_RECURRENTS ||--o{ SEANCES : genere
    TYPE_SPORTS ||--o{ ABONNEMENTS : concerne
    CLIENTS ||--o{ ABONNEMENT_CLIENTS : detient
    ABONNEMENTS ||--o{ ABONNEMENT_CLIENTS : definit
    CLIENTS ||--o{ ABONNEMENTS_LEGACY : detient_legacy
    TYPE_SPORTS ||--o{ ABONNEMENTS_LEGACY : concerne_legacy
    SEANCES ||--o{ INSCRIPTIONS_SEANCES : accueille
    CLIENTS ||--o{ INSCRIPTIONS_SEANCES : effectue
    ABONNEMENT_CLIENTS o|--o{ INSCRIPTIONS_SEANCES : couvre
    ABONNEMENTS_LEGACY o|--o{ INSCRIPTIONS_SEANCES : reference_historique
```

`inscriptions_seances` conserve une PK technique et un index unique partiel sur
`(seance_id, client_id)` pour les inscriptions non annulées. Une nouvelle ligne est créée lors
d’une réinscription afin de conserver l’historique.

L’UML d’origine comporte également `administrateurs(admin_id, nom, prenom)`, mais aucune migration
du dépôt ne crée cette table. De même, `clients.prenom` et `clients.date_de_naissance` ne sont pas
encore présents dans la base.

## Modifications par rapport à l’UML d’origine

- La migration `08_uml_subscription_catalog.sql` renomme l’ancienne table `abonnements` en
  `abonnements_legacy`, en conservant ses lignes, sa séquence et les références historiques. Elle
  crée `abonnements` comme catalogue (`nombre_seance`, `prix NUMERIC(10,2)` en euros,
  `duree INTEGER` en jours, `type_sport_id`) et crée `abonnement_clients` pour les achats des
  clients. Les anciennes lignes ne sont pas converties : les données sources ne contiennent ni
  prix ni durée de formule.
- `inscriptions_seances` reçoit `ligne_abonnement_id`, nullable et lié à `abonnement_clients`, ainsi
  que `status_paiement`, contraint aux valeurs `paye_en_ligne`, `en_attente_comptoir`,
  `paye_comptoir` et `non_requis`. Les anciennes lignes qui référencent un abonnement reçoivent
  `non_requis`; les lignes dont le paiement historique est inconnu restent null. Les nouvelles
  lignes prennent `non_requis` par défaut. L’ancien `abonnement_id` reste nullable et référence
  `abonnements_legacy` pour préserver l’historique existant.
- `statut` dans `abonnement_clients` est contraint à `ACTIF`, `SUSPENDU`, `EN_ATTENTE`, `TERMINE`
  ou `ANNULE`. Les réservations ne consomment que les lignes `ACTIF`; l’activation automatique des
  lignes `EN_ATTENTE` n’est pas incluse.
- Les noms déjà utilisés par les fonctions de planning sont conservés : notamment
  `periodes_fermeture` (singulier) et la relation de `seances` au sport via `creneau_recurrent_id`.
  La colonne `type_sport_id` n’est donc pas dupliquée dans `seances`.
- Le schéma existant de séances conserve ses types et états physiques : les heures sont des
  `TIMESTAMPTZ`; `etat` stocke `scheduled` ou `cancelled`, puis l’API présente les valeurs métier
  `planifiee`, `annulee` et `terminee`.
- La PK technique et l’index unique partiel des inscriptions sont conservés plutôt que la PK
  composite d’origine, car ils permettent de garder plusieurs inscriptions historiques annulées.
- `administrateurs` et les colonnes client `prenom`/`date_de_naissance` restent absents; ils ne sont
  pas requis par la fonctionnalité de réservation et ne sont pas ajoutés par cette migration.
