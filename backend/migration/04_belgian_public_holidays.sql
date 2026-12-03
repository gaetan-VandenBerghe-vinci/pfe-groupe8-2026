BEGIN;

CREATE OR REPLACE FUNCTION belgian_public_holidays(first_date DATE, last_date DATE)
RETURNS TABLE (holiday_date DATE, holiday_name TEXT)
LANGUAGE SQL IMMUTABLE STRICT
AS $$
    -- Calcul de Pâques grégorien par divisions entières (USNO, algorithme 10).
    WITH years AS (
        SELECT y AS year, y / 100 AS century, y % 19 AS lunar_cycle
        FROM generate_series(
            EXTRACT(YEAR FROM first_date)::integer,
            EXTRACT(YEAR FROM last_date)::integer
        ) AS y
    ),
    centuries AS (
        SELECT *, century - century / 4 AS correction
        FROM years
    ),
    epacts AS (
        SELECT *,
               (15 + 19 * lunar_cycle + correction
                   - (century - (century - 17) / 25) / 3) % 30 AS epact
        FROM centuries
    ),
    moons AS (
        SELECT *, epact - (lunar_cycle + 11 * epact) / 319 AS adjusted_epact
        FROM epacts
    ),
    easter AS (
        SELECT year,
               make_date(year, 3, 1) + (
                   21 + adjusted_epact
                   + (140004 - year - year / 4 + correction - adjusted_epact) % 7
               ) AS easter_sunday
        FROM moons
    )
    SELECT h.date, string_agg(h.name, ' / ' ORDER BY h.name)
    FROM easter AS e
    CROSS JOIN LATERAL (
        VALUES
            (make_date(e.year, 1, 1), 'Jour de l’an'),
            (e.easter_sunday + 1, 'Lundi de Pâques'),
            (make_date(e.year, 5, 1), 'Fête du Travail'),
            (e.easter_sunday + 39, 'Ascension'),
            (e.easter_sunday + 50, 'Lundi de Pentecôte'),
            (make_date(e.year, 7, 21), 'Fête nationale belge'),
            (make_date(e.year, 8, 15), 'Assomption'),
            (make_date(e.year, 11, 1), 'Toussaint'),
            (make_date(e.year, 11, 11), 'Armistice'),
            (make_date(e.year, 12, 25), 'Noël')
    ) AS h(date, name)
    WHERE h.date BETWEEN first_date AND last_date
    GROUP BY h.date;
$$;

-- Annule les séances futures déjà générées sur une de ces dates sans les supprimer.
UPDATE session AS s
SET status = 'cancelled',
    cancellation_reason = 'Jour férié · ' || h.holiday_name
FROM belgian_public_holidays(
    (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date,
    (SELECT max(session_date) FROM session)
) AS h
WHERE s.session_date = h.holiday_date
  AND s.starts_at >= CURRENT_TIMESTAMP
  AND s.status = 'scheduled';

COMMIT;
