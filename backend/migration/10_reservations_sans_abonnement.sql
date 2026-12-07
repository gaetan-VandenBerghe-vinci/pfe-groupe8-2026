BEGIN;

ALTER TABLE inscriptions_seances
    ALTER COLUMN client_id DROP NOT NULL,
    ALTER COLUMN client_reservant_id DROP NOT NULL,
    ADD COLUMN nom_invite TEXT,
    ADD COLUMN email_invite TEXT,
    ADD COLUMN empreinte_annulation BYTEA,
    ADD CONSTRAINT inscriptions_seances_identite CHECK (
        (client_id IS NOT NULL AND client_reservant_id IS NOT NULL
            AND nom_invite IS NULL AND email_invite IS NULL AND empreinte_annulation IS NULL)
        OR
        (client_id IS NULL AND client_reservant_id IS NULL
            AND abonnement_id IS NULL AND ligne_abonnement_id IS NULL
            AND nom_invite IS NOT NULL AND char_length(btrim(nom_invite)) BETWEEN 1 AND 100
            AND email_invite IS NOT NULL AND length(email_invite) BETWEEN 1 AND 254
            AND email_invite = lower(btrim(email_invite))
            AND empreinte_annulation IS NOT NULL AND octet_length(empreinte_annulation) = 32)
    );

CREATE UNIQUE INDEX inscriptions_seances_invites_actives_idx
    ON inscriptions_seances (seance_id, email_invite)
    WHERE email_invite IS NOT NULL AND date_annulation IS NULL;

CREATE UNIQUE INDEX inscriptions_seances_empreinte_annulation_idx
    ON inscriptions_seances (empreinte_annulation)
    WHERE empreinte_annulation IS NOT NULL;

COMMIT;
