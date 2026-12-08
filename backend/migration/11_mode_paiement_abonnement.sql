BEGIN;

ALTER TABLE paiements_abonnements
    ADD COLUMN mode_paiement TEXT NOT NULL DEFAULT 'en_ligne'
        CHECK (mode_paiement IN ('en_ligne', 'cash_comptoir'));

ALTER TABLE paiements_abonnements
    DROP CONSTRAINT paiements_abonnements_statut_check,
    ADD CONSTRAINT paiements_abonnements_statut_check
        CHECK (statut IN (
            'en_attente', 'en_attente_comptoir', 'paye', 'echoue', 'annule', 'expire'
        ));

COMMIT;
