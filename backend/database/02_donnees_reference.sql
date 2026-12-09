-- =====================================================================
-- Kineline — données de référence (indispensables au fonctionnement)
-- =====================================================================

-- Activités proposées par le centre
INSERT INTO type_sports (code, nom)
VALUES
    ('aquabike', 'Aquabike'),
    ('aquagym', 'Aquagym'),
    ('aquapower', 'Aquapower');

-- Horaire hebdomadaire (21 cours par semaine, 16 places, 45 minutes par cours)
WITH horaire (code, jour_iso, heure_debut) AS (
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
INSERT INTO creneaux_recurrents (type_sport_id, jour_iso, heure_debut, heure_fin, places_max)
SELECT ts.type_sport_id, h.jour_iso, h.heure_debut, h.heure_debut + INTERVAL '45 minutes', 16
FROM horaire AS h
JOIN type_sports AS ts ON ts.code = h.code;

-- Catalogue des abonnements (durées en jours : 42 = 6 semaines, 105 = 15 semaines,
-- 175 = 25 semaines, 365 = 1 an)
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
INSERT INTO abonnements (nombre_seance, prix, duree, type_sport_id)
SELECT t.nombre_seance, t.prix, t.duree, ts.type_sport_id
FROM tarifs AS t
JOIN type_sports AS ts ON ts.code = t.code;
