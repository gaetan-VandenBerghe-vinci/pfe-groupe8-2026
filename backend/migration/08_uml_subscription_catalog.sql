BEGIN;

ALTER TABLE abonnements RENAME TO abonnements_legacy;
ALTER TABLE abonnements_legacy
    RENAME CONSTRAINT abonnements_pkey TO abonnements_legacy_pkey;
ALTER TABLE abonnements_legacy
    RENAME CONSTRAINT abonnements_dates_valides TO abonnements_legacy_dates_valides;
ALTER INDEX abonnements_client_sport_validite_idx
    RENAME TO abonnements_legacy_client_sport_validite_idx;
ALTER SEQUENCE abonnements_abonnement_id_seq
    RENAME TO abonnements_legacy_abonnement_id_seq;

CREATE TABLE abonnements (
    abonnement_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre_seance INTEGER NOT NULL CHECK (nombre_seance > 0),
    prix NUMERIC(10, 2) NOT NULL CHECK (prix >= 0),
    duree INTEGER NOT NULL CHECK (duree > 0),
    type_sport_id INTEGER NOT NULL REFERENCES type_sports (type_sport_id)
);

CREATE TABLE abonnement_clients (
    ligne_abonnement_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients (client_id),
    abo_id INTEGER NOT NULL REFERENCES abonnements (abonnement_id),
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    nb_seance_restante INTEGER NOT NULL CHECK (nb_seance_restante >= 0),
    statut TEXT NOT NULL DEFAULT 'ACTIF'
        CHECK (statut IN ('ACTIF', 'SUSPENDU', 'EN_ATTENTE', 'TERMINE', 'ANNULE')),
    CONSTRAINT abonnement_clients_dates_valides CHECK (date_debut <= date_fin)
);

CREATE INDEX abonnement_clients_client_statut_idx
    ON abonnement_clients (client_id, statut, date_debut, date_fin);

ALTER TABLE inscriptions_seances
    ADD COLUMN ligne_abonnement_id INTEGER REFERENCES abonnement_clients (ligne_abonnement_id),
    ADD COLUMN status_paiement TEXT
        CHECK (
            status_paiement IN (
                'paye_en_ligne',
                'en_attente_comptoir',
                'paye_comptoir',
                'non_requis'
            )
        );

UPDATE inscriptions_seances
SET status_paiement = 'non_requis'
WHERE abonnement_id IS NOT NULL;

ALTER TABLE inscriptions_seances
    ALTER COLUMN status_paiement SET DEFAULT 'non_requis';

COMMIT;
