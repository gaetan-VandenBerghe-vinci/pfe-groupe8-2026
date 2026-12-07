BEGIN;

CREATE TABLE abonnements_legacy (
    abonnement_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients (client_id),
    type_sport_id INTEGER NOT NULL REFERENCES type_sports (type_sport_id),
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    seances_total INTEGER NOT NULL CHECK (seances_total > 0),
    seances_restantes INTEGER NOT NULL CHECK (
        seances_restantes >= 0 AND seances_restantes <= seances_total
    ),
    etat TEXT NOT NULL DEFAULT 'actif'
        CHECK (etat IN ('actif', 'epuise', 'expire', 'en_attente')),
    date_creation TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT abonnements_legacy_dates_valides CHECK (date_debut <= date_fin)
);

CREATE INDEX abonnements_legacy_client_sport_validite_idx
    ON abonnements_legacy (client_id, type_sport_id, date_debut, date_fin);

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
    ADD COLUMN inscription_seance_id BIGINT GENERATED ALWAYS AS IDENTITY,
    ADD COLUMN abonnement_id INTEGER REFERENCES abonnements_legacy (abonnement_id),
    ADD COLUMN client_reservant_id INTEGER REFERENCES clients (client_id);

UPDATE inscriptions_seances
SET client_reservant_id = client_id;

ALTER TABLE inscriptions_seances
    ALTER COLUMN client_reservant_id SET NOT NULL,
    DROP CONSTRAINT inscriptions_seances_pkey,
    ADD CONSTRAINT inscriptions_seances_pkey PRIMARY KEY (inscription_seance_id);

CREATE UNIQUE INDEX inscriptions_seances_actives_idx
    ON inscriptions_seances (seance_id, client_id)
    WHERE date_annulation IS NULL;

CREATE INDEX inscriptions_seances_reservant_idx
    ON inscriptions_seances (client_reservant_id, date_inscription DESC);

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
