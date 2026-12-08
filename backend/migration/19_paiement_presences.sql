BEGIN;

UPDATE inscriptions_seances
SET est_present = FALSE
WHERE est_present IS NULL;

ALTER TABLE inscriptions_seances
    ALTER COLUMN est_present SET DEFAULT FALSE,
    ALTER COLUMN est_present SET NOT NULL,
    ADD COLUMN paiement_effectue BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE inscriptions_seances AS i
SET paiement_effectue = TRUE
WHERE i.status_paiement IN ('paye_en_ligne', 'paye_comptoir')
   OR EXISTS (
       SELECT 1
       FROM abonnement_clients AS ac
       WHERE ac.ligne_abonnement_id = i.ligne_abonnement_id
         AND ac.status_paiement = 'regle'
   );

CREATE FUNCTION initialiser_paiement_inscription() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status_paiement IN ('paye_en_ligne', 'paye_comptoir')
       OR EXISTS (
           SELECT 1
           FROM abonnement_clients AS ac
           WHERE ac.ligne_abonnement_id = NEW.ligne_abonnement_id
             AND ac.status_paiement = 'regle'
       ) THEN
        NEW.paiement_effectue := TRUE;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER inscriptions_seances_paiement_effectue
    BEFORE INSERT OR UPDATE OF status_paiement, ligne_abonnement_id ON inscriptions_seances
    FOR EACH ROW EXECUTE FUNCTION initialiser_paiement_inscription();

COMMIT;
