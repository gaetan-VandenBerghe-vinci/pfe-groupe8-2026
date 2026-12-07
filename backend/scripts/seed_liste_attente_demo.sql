-- Jeu de démonstration local. À exécuter manuellement après les migrations.
\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE clients_demo_attente (
    nom TEXT NOT NULL,
    email TEXT PRIMARY KEY,
    client_id INTEGER
) ON COMMIT DROP;

INSERT INTO clients_demo_attente (nom, email)
SELECT nom, 'demo-attente.' || identifiant || '@kineline.test'
FROM (VALUES
    ('Camille Laurent', 'camille.laurent'),
    ('Nora Benali', 'nora.benali'),
    ('Thomas Delcourt', 'thomas.delcourt'),
    ('Élise Wauters', 'elise.wauters'),
    ('Mathieu Lambert', 'mathieu.lambert'),
    ('Aïcha Diallo', 'aicha.diallo'),
    ('Lucas Vermeulen', 'lucas.vermeulen'),
    ('Sophie Dardenne', 'sophie.dardenne'),
    ('Antoine Marchal', 'antoine.marchal'),
    ('Léa Pieters', 'lea.pieters'),
    ('Mehdi El Mansouri', 'mehdi.elmansouri'),
    ('Isabelle Renard', 'isabelle.renard'),
    ('Julien Simonis', 'julien.simonis'),
    ('Sarah Nguyen', 'sarah.nguyen'),
    ('Nicolas Lefèvre', 'nicolas.lefevre'),
    ('Manon De Smet', 'manon.desmet')
) AS participants (nom, identifiant);

-- Empreinte Argon2id du mot de passe de démo DemoKineline2026!
INSERT INTO clients (nom, email, password_hash)
SELECT nom, email,
       '$argon2id$v=19$m=19456,t=2,p=1$a2luZWxpbmUtYXR0ZW50ZS1kZW1vLXYx$cpPRfc3A0dGO33cH7Ib3iiVv5+ZYZxeS4OclEdD2VeA'
FROM clients_demo_attente
ON CONFLICT (email) DO NOTHING;

UPDATE clients_demo_attente AS d
SET client_id = c.client_id
FROM clients AS c
WHERE c.email = d.email AND c.nom = d.nom;

LOCK TABLE periodes_fermeture IN SHARE MODE;

DO $$
DECLARE
    aujourd_hui DATE := (statement_timestamp() AT TIME ZONE 'Europe/Brussels')::date;
    id_demo INTEGER;
    nb_inscrits BIGINT;
    nb_demo BIGINT;
    creneau TEXT;
BEGIN
    IF EXISTS (SELECT 1 FROM clients_demo_attente WHERE client_id IS NULL) THEN
        RAISE EXCEPTION 'Une adresse de démonstration est déjà utilisée par un autre client.';
    END IF;

    SELECT s.seance_id INTO id_demo
    FROM seances AS s
    JOIN creneaux_recurrents AS cr USING (creneau_recurrent_id)
    JOIN type_sports AS ts USING (type_sport_id)
    CROSS JOIN LATERAL (
        SELECT COUNT(*) AS inscrits, COUNT(d.client_id) AS inscrits_demo
        FROM inscriptions_seances AS i
        LEFT JOIN clients_demo_attente AS d ON d.client_id = i.client_id
        WHERE i.seance_id = s.seance_id AND i.date_annulation IS NULL
    ) AS effectif
    WHERE ts.code = 'aquabike' AND s.places_max = 16 AND s.etat = 'scheduled'
      AND s.date > aujourd_hui
      AND effectif.inscrits = effectif.inscrits_demo
      AND (effectif.inscrits_demo = 16 OR NOT EXISTS (
          SELECT 1 FROM liste_attente_seances AS la WHERE la.seance_id = s.seance_id
      ))
      AND NOT EXISTS (
          SELECT 1 FROM periodes_fermeture AS pf WHERE s.date BETWEEN pf.date_debut AND pf.date_fin
      )
    ORDER BY effectif.inscrits_demo DESC, s.heure_debut, s.seance_id
    LIMIT 1
    FOR UPDATE OF s;

    IF id_demo IS NULL THEN
        WITH jours AS (
            SELECT aujourd_hui + numero AS date
            FROM generate_series(1, 60) AS serie (numero)
        )
        INSERT INTO seances (creneau_recurrent_id, date, heure_debut, heure_fin, places_max)
        SELECT cr.creneau_recurrent_id, j.date,
               (j.date + cr.heure_debut) AT TIME ZONE 'Europe/Brussels',
               (j.date + cr.heure_fin) AT TIME ZONE 'Europe/Brussels', cr.places_max
        FROM jours AS j
        JOIN creneaux_recurrents AS cr ON cr.jour_iso = EXTRACT(ISODOW FROM j.date)
        JOIN type_sports AS ts USING (type_sport_id)
        WHERE ts.code = 'aquabike' AND cr.places_max = 16
          AND NOT EXISTS (SELECT 1 FROM belgian_public_holidays(j.date, j.date))
          AND NOT EXISTS (
              SELECT 1 FROM periodes_fermeture AS pf WHERE j.date BETWEEN pf.date_debut AND pf.date_fin
          )
          AND NOT EXISTS (
              SELECT 1 FROM seances AS s
              WHERE s.creneau_recurrent_id = cr.creneau_recurrent_id AND s.date = j.date
          )
        ORDER BY j.date, cr.heure_debut, cr.creneau_recurrent_id
        LIMIT 1
        ON CONFLICT (creneau_recurrent_id, date) DO NOTHING
        RETURNING seance_id INTO id_demo;
    END IF;

    IF id_demo IS NULL THEN
        RAISE EXCEPTION 'Aucun créneau de démonstration Aquabike disponible.';
    END IF;

    SELECT COUNT(*), COUNT(d.client_id) INTO nb_inscrits, nb_demo
    FROM inscriptions_seances AS i
    LEFT JOIN clients_demo_attente AS d ON d.client_id = i.client_id
    WHERE i.seance_id = id_demo AND i.date_annulation IS NULL;

    IF nb_inscrits <> nb_demo OR (nb_demo < 16 AND EXISTS (
        SELECT 1 FROM liste_attente_seances WHERE seance_id = id_demo
    )) THEN
        RAISE EXCEPTION 'La séance vient de recevoir une inscription ou une demande. Relancez le script.';
    END IF;

    INSERT INTO inscriptions_seances (seance_id, client_id, client_reservant_id, status_paiement)
    SELECT id_demo, d.client_id, d.client_id, 'non_requis'
    FROM clients_demo_attente AS d
    WHERE NOT EXISTS (
        SELECT 1 FROM inscriptions_seances AS i
        WHERE i.seance_id = id_demo AND i.client_id = d.client_id AND i.date_annulation IS NULL
    );

    SELECT to_char(heure_debut AT TIME ZONE 'Europe/Brussels', 'DD/MM/YYYY à HH24:MI')
    INTO creneau
    FROM seances WHERE seance_id = id_demo;

    RAISE NOTICE 'Aquabike, séance n° %, le % : 16/16 places occupées par les clients de démonstration.',
        id_demo, creneau;
END;
$$;

COMMIT;
