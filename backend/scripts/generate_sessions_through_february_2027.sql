-- Remplissage ponctuel du planning après la migration des jours fériés.
WITH period AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date AS first_date,
           DATE '2027-02-28' AS last_date
),
dates AS (
    SELECT p.first_date + days.day_offset AS session_date
    FROM period AS p
    CROSS JOIN LATERAL generate_series(0, p.last_date - p.first_date) AS days(day_offset)
),
holidays AS (
    SELECT h.holiday_date
    FROM period AS p
    CROSS JOIN LATERAL belgian_public_holidays(p.first_date, p.last_date) AS h
),
occurrences AS (
    SELECT rs.id AS recurring_slot_id,
           d.session_date,
           (d.session_date + rs.start_time) AT TIME ZONE 'Europe/Brussels' AS starts_at,
           (d.session_date + rs.end_time) AT TIME ZONE 'Europe/Brussels' AS ends_at,
           rs.capacity
    FROM dates AS d
    JOIN recurring_slot AS rs ON rs.iso_weekday = EXTRACT(ISODOW FROM d.session_date)
)
INSERT INTO session (recurring_slot_id, session_date, starts_at, ends_at, capacity)
SELECT recurring_slot_id, session_date, starts_at, ends_at, capacity
FROM occurrences
WHERE starts_at >= CURRENT_TIMESTAMP
  AND NOT EXISTS (SELECT 1 FROM holidays WHERE holiday_date = occurrences.session_date)
ON CONFLICT (recurring_slot_id, session_date) DO NOTHING;
