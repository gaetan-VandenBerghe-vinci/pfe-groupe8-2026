BEGIN;

ALTER TABLE inscriptions_seances
    ADD COLUMN inscription_principale_id BIGINT,
    ADD CONSTRAINT inscriptions_seances_seance_inscription_unique
        UNIQUE (seance_id, inscription_seance_id),
    ADD CONSTRAINT inscriptions_seances_accompagnant_identite CHECK (
        inscription_principale_id IS NULL OR (
            inscription_principale_id <> inscription_seance_id
            AND client_id IS NULL
            AND email_invite IS NULL
            AND prix_unitaire_centimes IS NOT NULL
        )
    ),
    ADD CONSTRAINT inscriptions_seances_inscription_principale_fkey
        FOREIGN KEY (seance_id, inscription_principale_id)
        REFERENCES inscriptions_seances (seance_id, inscription_seance_id)
        ON DELETE CASCADE;

CREATE UNIQUE INDEX inscriptions_seances_accompagnant_unique_idx
    ON inscriptions_seances (inscription_principale_id)
    WHERE inscription_principale_id IS NOT NULL;

COMMIT;
