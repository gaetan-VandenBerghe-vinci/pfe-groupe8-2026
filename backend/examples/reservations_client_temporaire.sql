-- À exécuter manuellement après les migrations pour tester les réservations.
BEGIN;

INSERT INTO clients (nom, email)
VALUES ('Client temporaire', 'reservations.demo@kineline.test')
ON CONFLICT (email) DO NOTHING;

INSERT INTO abonnements (
    client_id,
    type_sport_id,
    date_debut,
    date_fin,
    seances_total,
    seances_restantes
)
SELECT c.client_id,
       ts.type_sport_id,
       (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date,
       (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date + 365,
       20,
       20
FROM clients AS c
CROSS JOIN type_sports AS ts
WHERE c.email = 'reservations.demo@kineline.test'
  AND NOT EXISTS (
      SELECT 1
      FROM abonnements AS a
      WHERE a.client_id = c.client_id
        AND a.type_sport_id = ts.type_sport_id
        AND a.etat IN ('actif', 'epuise')
        AND a.date_fin >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date
  );

COMMIT;
