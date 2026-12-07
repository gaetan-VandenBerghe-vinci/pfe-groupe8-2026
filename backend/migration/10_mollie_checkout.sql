BEGIN;

UPDATE abonnements AS a
SET date_debut_validite = DATE '2026-12-07'
FROM type_sports AS ts
WHERE ts.type_sport_id = a.type_sport_id
  AND ts.code IN ('aquabike', 'aquagym', 'aquapower')
  AND a.date_debut_validite = DATE '2027-01-01';

CREATE TABLE paiements_abonnements (
    paiement_abonnement_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients (client_id),
    abonnement_id INTEGER NOT NULL REFERENCES abonnements (abonnement_id),
    seance_id INTEGER NOT NULL REFERENCES seances (seance_id),
    prix_centimes INTEGER NOT NULL CHECK (prix_centimes > 0),
    mollie_payment_id TEXT UNIQUE,
    checkout_url TEXT,
    statut TEXT NOT NULL DEFAULT 'en_attente'
        CHECK (statut IN ('en_attente', 'paye', 'echoue', 'annule', 'expire')),
    ligne_abonnement_id INTEGER REFERENCES abonnement_clients (ligne_abonnement_id),
    reservation_effectuee BOOLEAN,
    reservation_erreur TEXT,
    date_creation TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    date_modification TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX paiements_abonnements_client_idx
    ON paiements_abonnements (client_id, date_creation DESC);

COMMIT;
