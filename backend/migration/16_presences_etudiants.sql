BEGIN;

ALTER TABLE inscriptions_seances
    ADD COLUMN est_present BOOLEAN,
    DROP CONSTRAINT inscriptions_seances_identite,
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
        OR
        (client_id IS NULL AND client_reservant_id IS NULL
            AND abonnement_id IS NULL AND ligne_abonnement_id IS NULL
            AND nom_invite IS NOT NULL AND char_length(btrim(nom_invite)) BETWEEN 1 AND 100
            AND email_invite IS NULL AND empreinte_annulation IS NULL)
    );

COMMIT;
