-- À exécuter manuellement sur une base de développement après les migrations.
WITH examples (slug, session_date, start_time) AS (
    VALUES
        ('aquabike', DATE '2026-12-07', TIME '18:30'),
        ('aquagym', DATE '2026-12-07', TIME '13:00'),
        ('aquapower', DATE '2026-12-08', TIME '18:30')
)
INSERT INTO session (recurring_slot_id, session_date, starts_at, ends_at, capacity)
SELECT rs.id,
       e.session_date,
       (e.session_date + rs.start_time) AT TIME ZONE 'Europe/Brussels',
       (e.session_date + rs.end_time) AT TIME ZONE 'Europe/Brussels',
       rs.capacity
FROM examples AS e
JOIN activity AS a ON a.slug = e.slug
JOIN recurring_slot AS rs
  ON rs.activity_id = a.id
 AND rs.iso_weekday = EXTRACT(ISODOW FROM e.session_date)
 AND rs.start_time = e.start_time
WHERE NOT EXISTS (
    SELECT 1
    FROM closure_period AS cp
    WHERE e.session_date BETWEEN cp.start_date AND cp.end_date
) AND NOT EXISTS (
    SELECT 1
    FROM belgian_public_holidays(e.session_date, e.session_date)
)
ON CONFLICT (recurring_slot_id, session_date) DO NOTHING;
