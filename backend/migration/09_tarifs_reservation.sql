BEGIN;

ALTER TABLE abonnements
    ADD COLUMN IF NOT EXISTS date_debut_validite DATE NOT NULL DEFAULT DATE '2027-01-01';

ALTER TABLE abonnement_clients
    ADD COLUMN IF NOT EXISTS status_paiement TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'abonnements'::regclass
          AND conname = 'abonnements_formule_naturelle_unique'
    ) THEN
        ALTER TABLE abonnements
            ADD CONSTRAINT abonnements_formule_naturelle_unique
            UNIQUE (type_sport_id, nombre_seance, duree);
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'abonnement_clients'::regclass
          AND conname = 'abonnement_clients_status_paiement_valide'
    ) THEN
        ALTER TABLE abonnement_clients
            ADD CONSTRAINT abonnement_clients_status_paiement_valide
            CHECK (status_paiement IS NULL OR status_paiement IN ('a_regler', 'regle'));
    END IF;
END;
$$;

DO $$
BEGIN
    IF (
        SELECT COUNT(DISTINCT code)
        FROM type_sports
        WHERE code IN ('aquabike', 'aquagym', 'aquapower')
    ) <> 3 THEN
        RAISE EXCEPTION 'Les activités aquabike, aquagym et aquapower doivent exister.';
    END IF;
END;
$$;

WITH tarifs (code, nombre_seance, prix, duree) AS (
    VALUES
        ('aquabike', 1, 17.00::NUMERIC, 1),
        ('aquabike', 10, 110.00::NUMERIC, 42),
        ('aquabike', 10, 140.00::NUMERIC, 105),
        ('aquabike', 20, 260.00::NUMERIC, 175),
        ('aquabike', 40, 440.00::NUMERIC, 365),
        ('aquapower', 1, 14.00::NUMERIC, 1),
        ('aquapower', 10, 105.00::NUMERIC, 42),
        ('aquapower', 10, 120.00::NUMERIC, 105),
        ('aquapower', 20, 230.00::NUMERIC, 175),
        ('aquapower', 40, 430.00::NUMERIC, 365),
        ('aquagym', 1, 13.00::NUMERIC, 1),
        ('aquagym', 10, 105.00::NUMERIC, 105),
        ('aquagym', 20, 200.00::NUMERIC, 175),
        ('aquagym', 40, 380.00::NUMERIC, 365)
)
INSERT INTO abonnements (
    nombre_seance,
    prix,
    duree,
    type_sport_id,
    date_debut_validite
)
SELECT tarifs.nombre_seance,
       tarifs.prix,
       tarifs.duree,
       type_sports.type_sport_id,
       DATE '2027-01-01'
FROM tarifs
JOIN type_sports ON type_sports.code = tarifs.code
ON CONFLICT (type_sport_id, nombre_seance, duree)
DO UPDATE SET prix = EXCLUDED.prix,
              date_debut_validite = EXCLUDED.date_debut_validite;

COMMIT;
