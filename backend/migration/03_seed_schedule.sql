BEGIN;

INSERT INTO activity (slug, name)
VALUES
    ('aquabike', 'Aquabike'),
    ('aquagym', 'Aquagym'),
    ('aquapower', 'Aquapower')
ON CONFLICT (slug) DO NOTHING;

-- Horaires de l'accueil Angular. Tous les cours durent 45 minutes.
WITH capacities (slug, capacity) AS (
    VALUES ('aquabike', 16), ('aquagym', 16), ('aquapower', 16)
),
schedule (slug, iso_weekday, start_time) AS (
    VALUES
        ('aquabike', 1, TIME '18:30'),
        ('aquabike', 1, TIME '19:30'),
        ('aquabike', 1, TIME '20:15'),
        ('aquabike', 3, TIME '17:45'),
        ('aquabike', 3, TIME '18:30'),
        ('aquabike', 3, TIME '19:30'),
        ('aquabike', 3, TIME '20:15'),
        ('aquabike', 5, TIME '12:30'),
        ('aquabike', 6, TIME '09:00'),
        ('aquabike', 6, TIME '09:45'),
        ('aquabike', 6, TIME '10:30'),
        ('aquagym', 1, TIME '13:00'),
        ('aquagym', 1, TIME '13:45'),
        ('aquagym', 2, TIME '09:45'),
        ('aquagym', 2, TIME '10:30'),
        ('aquagym', 4, TIME '10:00'),
        ('aquagym', 4, TIME '10:45'),
        ('aquapower', 2, TIME '18:30'),
        ('aquapower', 2, TIME '19:15'),
        ('aquapower', 4, TIME '18:30'),
        ('aquapower', 4, TIME '19:15')
)
INSERT INTO recurring_slot (activity_id, iso_weekday, start_time, end_time, capacity)
SELECT a.id, s.iso_weekday, s.start_time, s.start_time + INTERVAL '45 minutes', c.capacity
FROM schedule AS s
JOIN activity AS a ON a.slug = s.slug
JOIN capacities AS c ON c.slug = s.slug
ON CONFLICT (activity_id, iso_weekday, start_time) DO NOTHING;

COMMIT;
