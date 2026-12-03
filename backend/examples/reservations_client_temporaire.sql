-- À exécuter manuellement en développement après les migrations et la génération des séances.
BEGIN;

INSERT INTO users (name, email)
VALUES ('Client temporaire', 'reservations.demo@kineline.test')
ON CONFLICT (email) DO NOTHING;

WITH client_temporaire AS (
    SELECT id
    FROM users
    WHERE email = 'reservations.demo@kineline.test'
),
prochaines_seances AS (
    SELECT s.id AS session_id,
           row_number() OVER (PARTITION BY a.slug ORDER BY s.starts_at) AS rang
    FROM session AS s
    JOIN recurring_slot AS rs ON rs.id = s.recurring_slot_id
    JOIN activity AS a ON a.id = rs.activity_id
    WHERE s.status = 'scheduled'
      AND s.starts_at >= CURRENT_TIMESTAMP
)
INSERT INTO registration (session_id, user_id)
SELECT ps.session_id, client_temporaire.id
FROM prochaines_seances AS ps
CROSS JOIN client_temporaire
WHERE ps.rang <= 2
ON CONFLICT (session_id, user_id) DO NOTHING;

COMMIT;
