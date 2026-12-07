BEGIN;

CREATE TABLE liste_attente_seances (
    ordre BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    seance_id INTEGER NOT NULL REFERENCES seances (seance_id) ON DELETE CASCADE,
    client_id INTEGER NOT NULL REFERENCES clients (client_id) ON DELETE CASCADE,
    tarif_accepte_centimes INTEGER CHECK (tarif_accepte_centimes >= 0),
    UNIQUE (seance_id, client_id)
);

CREATE INDEX liste_attente_seances_ordre_idx ON liste_attente_seances (seance_id, ordre);
CREATE INDEX liste_attente_seances_client_idx ON liste_attente_seances (client_id);

ALTER TABLE inscriptions_seances
    ADD COLUMN prix_unitaire_centimes INTEGER CHECK (prix_unitaire_centimes >= 0);

COMMIT;
