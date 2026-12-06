-- Opt-in seed for a registered test client; inserts only missing test plans and memberships.
\if :{?client_email}
\else
\set client_email 'replace-with-registered-test-client@example.test'
\endif

SELECT client_id AS test_client_id
FROM clients
WHERE email = :'client_email'
\gset

\if :{?test_client_id}
\else
\echo 'Register the test client first, then pass -v client_email=... or set it in this script.'
\quit 1
\endif

BEGIN;

INSERT INTO abonnements (nombre_seance, prix, duree, type_sport_id)
SELECT 10, 0.00, 30, ts.type_sport_id
FROM type_sports AS ts
WHERE NOT EXISTS (
    SELECT 1
    FROM abonnements AS a
    WHERE a.type_sport_id = ts.type_sport_id
      AND a.nombre_seance = 10
      AND a.prix = 0.00
      AND a.duree = 30
);

INSERT INTO abonnement_clients (
    client_id,
    abo_id,
    date_debut,
    date_fin,
    nb_seance_restante,
    statut
)
SELECT
    :test_client_id,
    a.abonnement_id,
    (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date,
    (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date + a.duree,
    a.nombre_seance,
    'ACTIF'
FROM abonnements AS a
WHERE a.nombre_seance = 10
  AND a.prix = 0.00
  AND a.duree = 30
  AND NOT EXISTS (
      SELECT 1
      FROM abonnement_clients AS ac
      WHERE ac.client_id = :test_client_id
        AND ac.abo_id = a.abonnement_id
  );

COMMIT;
