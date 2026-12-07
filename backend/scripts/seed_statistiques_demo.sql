BEGIN;

CREATE TABLE IF NOT EXISTS statistiques_demo_seances (
    seance_id INTEGER PRIMARY KEY REFERENCES seances (seance_id) ON DELETE CASCADE
);

DO $$
BEGIN
    IF (
        SELECT COUNT(DISTINCT email)
        FROM clients
        WHERE email IN (
            'stats-actif-1@kineline.test',
            'stats-actif-2@kineline.test',
            'stats-inactif@kineline.test'
        )
    ) <> 3 THEN
        RAISE EXCEPTION
            'Créez d’abord les trois comptes stats-*@kineline.test indiqués dans cmd-lancement-test.md';
    END IF;
END;
$$;

WITH dates AS (
    SELECT CURRENT_DATE - 89 + jours.day_offset AS session_date
    FROM generate_series(0, 88) AS jours(day_offset)
),
occurrences AS (
    SELECT cr.creneau_recurrent_id,
           dates.session_date,
           (dates.session_date + cr.heure_debut) AT TIME ZONE 'Europe/Brussels' AS heure_debut,
           (dates.session_date + cr.heure_fin) AT TIME ZONE 'Europe/Brussels' AS heure_fin,
           cr.places_max
    FROM dates
    JOIN creneaux_recurrents AS cr
      ON cr.jour_iso = EXTRACT(ISODOW FROM dates.session_date)::smallint
    WHERE NOT EXISTS (
              SELECT 1
              FROM periodes_fermeture AS pf
              WHERE dates.session_date BETWEEN pf.date_debut AND pf.date_fin
          )
      AND NOT EXISTS (
              SELECT 1
              FROM belgian_public_holidays(CURRENT_DATE - 89, CURRENT_DATE - 1) AS h
              WHERE h.holiday_date = dates.session_date
          )
),
nouvelles_seances AS (
    INSERT INTO seances (
        creneau_recurrent_id, date, heure_debut, heure_fin, places_max
    )
    SELECT creneau_recurrent_id, session_date, heure_debut, heure_fin, places_max
    FROM occurrences
    ON CONFLICT (creneau_recurrent_id, date) DO NOTHING
    RETURNING seance_id
)
INSERT INTO statistiques_demo_seances (seance_id)
SELECT seance_id
FROM nouvelles_seances
ON CONFLICT (seance_id) DO NOTHING;

UPDATE seances AS s
SET etat = 'cancelled',
    motif_annulation = 'Données de démonstration pour les statistiques'
FROM statistiques_demo_seances AS demo
WHERE demo.seance_id = s.seance_id
  AND s.etat = 'scheduled'
  AND MOD((s.date - DATE '2000-01-01') + s.creneau_recurrent_id, 17) = 0;

WITH clients_actifs AS (
    SELECT client_id,
           ROW_NUMBER() OVER (ORDER BY email)::integer AS rang_client
    FROM clients
    WHERE email IN (
        'stats-actif-1@kineline.test',
        'stats-actif-2@kineline.test'
    )
),
reservations_demo AS (
    SELECT s.seance_id,
           client.client_id,
           ROW_NUMBER() OVER (
               PARTITION BY client.client_id, cr.type_sport_id
               ORDER BY s.date, s.heure_debut, s.seance_id
           )::integer AS rang_seance,
           client.rang_client
    FROM statistiques_demo_seances AS demo
    JOIN seances AS s ON s.seance_id = demo.seance_id
    JOIN creneaux_recurrents AS cr
      ON cr.creneau_recurrent_id = s.creneau_recurrent_id
    CROSS JOIN clients_actifs AS client
    WHERE s.etat = 'scheduled'
)
INSERT INTO inscriptions_seances (seance_id, client_id, client_reservant_id)
SELECT seance_id, client_id, client_id
FROM reservations_demo
WHERE MOD(rang_seance + rang_client, 4) = 0
ON CONFLICT DO NOTHING;

COMMIT;
