-- À exécuter manuellement sur une base de développement après les migrations.
WITH exemples (code, date, heure_debut) AS (
    VALUES
        ('aquabike', DATE '2026-12-07', TIME '18:30'),
        ('aquagym', DATE '2026-12-07', TIME '13:00'),
        ('aquapower', DATE '2026-12-08', TIME '18:30')
)
INSERT INTO seances (creneau_recurrent_id, date, heure_debut, heure_fin, places_max)
SELECT cr.creneau_recurrent_id,
       e.date,
       (e.date + cr.heure_debut) AT TIME ZONE 'Europe/Brussels',
       (e.date + cr.heure_fin) AT TIME ZONE 'Europe/Brussels',
       cr.places_max
FROM exemples AS e
JOIN type_sports AS ts ON ts.code = e.code
JOIN creneaux_recurrents AS cr
  ON cr.type_sport_id = ts.type_sport_id
 AND cr.jour_iso = EXTRACT(ISODOW FROM e.date)
 AND cr.heure_debut = e.heure_debut
WHERE NOT EXISTS (
    SELECT 1
    FROM periodes_fermeture AS pf
    WHERE e.date BETWEEN pf.date_debut AND pf.date_fin
) AND NOT EXISTS (
    SELECT 1
    FROM belgian_public_holidays(e.date, e.date)
)
ON CONFLICT (creneau_recurrent_id, date) DO NOTHING;
