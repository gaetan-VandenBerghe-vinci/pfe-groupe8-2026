-- Remplissage ponctuel du planning après l’application des migrations.
WITH period AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date AS first_date,
           DATE '2027-02-28' AS last_date
),
dates AS (
    SELECT p.first_date + days.day_offset AS date
    FROM period AS p
    CROSS JOIN LATERAL generate_series(0, p.last_date - p.first_date) AS days(day_offset)
),
holidays AS (
    SELECT h.holiday_date
    FROM period AS p
    CROSS JOIN LATERAL belgian_public_holidays(p.first_date, p.last_date) AS h
),
occurrences AS (
    SELECT cr.creneau_recurrent_id,
           d.date,
           (d.date + cr.heure_debut) AT TIME ZONE 'Europe/Brussels' AS heure_debut,
           (d.date + cr.heure_fin) AT TIME ZONE 'Europe/Brussels' AS heure_fin,
           cr.places_max
    FROM dates AS d
    JOIN creneaux_recurrents AS cr ON cr.jour_iso = EXTRACT(ISODOW FROM d.date)
)
INSERT INTO seances (creneau_recurrent_id, date, heure_debut, heure_fin, places_max)
SELECT creneau_recurrent_id, date, heure_debut, heure_fin, places_max
FROM occurrences
WHERE heure_debut >= CURRENT_TIMESTAMP
  AND NOT EXISTS (SELECT 1 FROM holidays WHERE holiday_date = occurrences.date)
ON CONFLICT (creneau_recurrent_id, date) DO NOTHING;
