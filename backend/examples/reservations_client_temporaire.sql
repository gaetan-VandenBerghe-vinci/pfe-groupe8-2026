-- À exécuter manuellement en développement après les migrations et la génération des séances.
BEGIN;

INSERT INTO clients (nom, email)
VALUES ('Client temporaire', 'reservations.demo@kineline.test')
ON CONFLICT (email) DO NOTHING;

WITH client_temporaire AS (
    SELECT client_id
    FROM clients
    WHERE email = 'reservations.demo@kineline.test'
      AND password_hash IS NULL
),
prochaines_seances AS (
    SELECT s.seance_id,
           row_number() OVER (PARTITION BY cr.type_sport_id ORDER BY s.heure_debut, s.seance_id) AS rang
    FROM seances AS s
    JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
    WHERE s.etat = 'scheduled'
      AND s.heure_debut > CURRENT_TIMESTAMP
)
INSERT INTO inscriptions_seances (seance_id, client_id)
SELECT ps.seance_id, client_temporaire.client_id
FROM prochaines_seances AS ps
CROSS JOIN client_temporaire
WHERE ps.rang <= 2
ON CONFLICT (seance_id, client_id) DO NOTHING;

COMMIT;
