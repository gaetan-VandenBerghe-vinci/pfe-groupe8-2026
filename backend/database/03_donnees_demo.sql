-- =====================================================================
-- Kineline — données de démonstration
-- Toutes les dates sont calculées à partir de la date du premier démarrage.
-- Mot de passe de TOUS les comptes ci-dessous : demo2026
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Séances : 89 jours passés (pour les statistiques) et 120 jours à venir,
--    hors jours fériés belges.
-- ---------------------------------------------------------------------
WITH bornes AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date AS aujourdhui
),
feries AS (
    SELECT h.holiday_date
    FROM bornes AS b
    CROSS JOIN LATERAL belgian_public_holidays(b.aujourdhui - 89, b.aujourdhui + 120) AS h
),
jours AS (
    SELECT b.aujourdhui + n AS jour
    FROM bornes AS b
    CROSS JOIN generate_series(-89, 120) AS n
)
INSERT INTO seances (creneau_recurrent_id, date, heure_debut, heure_fin, places_max)
SELECT cr.creneau_recurrent_id,
       j.jour,
       (j.jour + cr.heure_debut) AT TIME ZONE 'Europe/Brussels',
       (j.jour + cr.heure_fin) AT TIME ZONE 'Europe/Brussels',
       cr.places_max
FROM jours AS j
JOIN creneaux_recurrents AS cr ON cr.jour_iso = EXTRACT(ISODOW FROM j.jour)
WHERE j.jour NOT IN (SELECT holiday_date FROM feries);

-- Quelques séances passées annulées, pour la page Statistiques du gestionnaire.
UPDATE seances
SET etat = 'cancelled',
    motif_annulation = 'Séance annulée (données de démonstration)'
WHERE date < (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date
  AND MOD((date - DATE '2000-01-01') + creneau_recurrent_id, 17) = 0;

-- ---------------------------------------------------------------------
-- 2. Comptes
--    gestionnaire@kineline.test  -> espace gestionnaire
--    etudiant@kineline.test      -> espace étudiant (présences)
--    client.demo@kineline.test   -> client avec un abonnement Aquabike
--    client.abonnements@kineline.test -> client avec abonnements actifs et prévu
-- ---------------------------------------------------------------------
INSERT INTO clients (prenom, nom, date_naissance, email, password_hash, role)
SELECT c.prenom, c.nom, c.date_naissance, c.email, h.empreinte, c.role::role_utilisateur
FROM (
    VALUES
        ('Équipe', 'Gestionnaire', DATE '1990-01-01', 'gestionnaire@kineline.test', 'gestionnaire'),
        ('Camille', 'Étudiante', DATE '2002-05-14', 'etudiant@kineline.test', 'etudiant'),
        ('Client', 'Démo', DATE '1995-04-12', 'client.demo@kineline.test', 'client'),
        ('Alex', 'Abonnements', DATE '1992-09-30', 'client.abonnements@kineline.test', 'client'),
        ('Demo', 'Statistiques Actif 1', DATE '1995-03-10', 'stats-actif-1@kineline.test', 'client'),
        ('Demo', 'Statistiques Actif 2', DATE '1996-07-22', 'stats-actif-2@kineline.test', 'client'),
        ('Demo', 'Statistiques Inactif', DATE '1994-11-05', 'stats-inactif@kineline.test', 'client')
) AS c (prenom, nom, date_naissance, email, role)
CROSS JOIN (
    -- Empreinte Argon2id du mot de passe demo2026
    SELECT '$argon2id$v=19$m=19456,t=2,p=1$CVIFv4OqzfDO2fHg7pLVIA$gOFiwQ/CnAAAZvp28JekZCBTEv8hpaXYKlsE/8FYp+k' AS empreinte
) AS h;

-- ---------------------------------------------------------------------
-- 3. Abonnements des clients de démonstration
-- ---------------------------------------------------------------------
INSERT INTO abonnement_clients (
    client_id, abo_id, date_debut, date_fin, nb_seance_restante, statut, status_paiement
)
SELECT c.client_id,
       a.abonnement_id,
       b.aujourdhui + d.decalage,
       b.aujourdhui + d.decalage + a.duree,
       d.restantes,
       d.statut,
       'regle'
FROM (
    VALUES
        ('client.demo@kineline.test', 'aquabike', 10, 105, 0, 10, 'ACTIF'),
        ('client.abonnements@kineline.test', 'aquapower', 10, 105, -20, 4, 'ACTIF'),
        ('client.abonnements@kineline.test', 'aquapower', 10, 42, 86, 10, 'EN_ATTENTE'),
        ('client.abonnements@kineline.test', 'aquagym', 20, 175, -10, 18, 'ACTIF')
) AS d (email, code, nombre_seance, duree, decalage, restantes, statut)
CROSS JOIN (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date AS aujourdhui
) AS b
JOIN clients AS c ON c.email = d.email
JOIN type_sports AS ts ON ts.code = d.code
JOIN abonnements AS a
  ON a.type_sport_id = ts.type_sport_id
 AND a.nombre_seance = d.nombre_seance
 AND a.duree = d.duree;

-- ---------------------------------------------------------------------
-- 4. Statistiques : réservations passées de deux comptes « actifs »
--    (le compte stats-inactif n'a volontairement aucune réservation).
-- ---------------------------------------------------------------------
WITH clients_actifs AS (
    SELECT client_id,
           ROW_NUMBER() OVER (ORDER BY email)::integer AS rang_client
    FROM clients
    WHERE email IN ('stats-actif-1@kineline.test', 'stats-actif-2@kineline.test')
),
reservations_demo AS (
    SELECT s.seance_id,
           s.heure_debut,
           ts.code AS sport_code,
           ca.client_id,
           ca.rang_client,
           ROW_NUMBER() OVER (
               PARTITION BY ca.client_id, cr.type_sport_id
               ORDER BY s.date, s.heure_debut, s.seance_id
           )::integer AS rang_seance
    FROM seances AS s
    JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
    JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
    CROSS JOIN clients_actifs AS ca
    WHERE s.etat = 'scheduled'
      AND s.date < (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date
)
INSERT INTO inscriptions_seances (seance_id, client_id, client_reservant_id, date_inscription)
SELECT seance_id, client_id, client_id, heure_debut - INTERVAL '2 days'
FROM reservations_demo
WHERE CASE sport_code
    WHEN 'aquabike' THEN MOD(rang_seance + rang_client, 2) = 0
    WHEN 'aquapower' THEN MOD(rang_seance + rang_client, 3) = 0
    ELSE MOD(rang_seance + rang_client, 5) = 0
END;

-- ---------------------------------------------------------------------
-- 5. Liste d'attente : une séance Aquabike à venir (dans 3 jours ou plus)
--    est complète (16/16) grâce à 16 clients fictifs.
--    Pour tester : se connecter avec un autre compte client, rejoindre la liste d'attente,
--    puis retirer un inscrit depuis Gestionnaire > Séances.
-- ---------------------------------------------------------------------
INSERT INTO clients (prenom, nom, date_naissance, email, password_hash)
SELECT p.prenom,
       p.nom,
       DATE '1990-06-15',
       'demo-attente.' || p.identifiant || '@kineline.test',
       h.empreinte
FROM (
    VALUES
        ('Camille', 'Laurent', 'camille.laurent'),
        ('Nora', 'Benali', 'nora.benali'),
        ('Thomas', 'Delcourt', 'thomas.delcourt'),
        ('Élise', 'Wauters', 'elise.wauters'),
        ('Mathieu', 'Lambert', 'mathieu.lambert'),
        ('Aïcha', 'Diallo', 'aicha.diallo'),
        ('Lucas', 'Vermeulen', 'lucas.vermeulen'),
        ('Sophie', 'Dardenne', 'sophie.dardenne'),
        ('Antoine', 'Marchal', 'antoine.marchal'),
        ('Léa', 'Pieters', 'lea.pieters'),
        ('Mehdi', 'El Mansouri', 'mehdi.elmansouri'),
        ('Isabelle', 'Renard', 'isabelle.renard'),
        ('Julien', 'Simonis', 'julien.simonis'),
        ('Sarah', 'Nguyen', 'sarah.nguyen'),
        ('Nicolas', 'Lefèvre', 'nicolas.lefevre'),
        ('Manon', 'De Smet', 'manon.desmet')
) AS p (prenom, nom, identifiant)
CROSS JOIN (
    SELECT '$argon2id$v=19$m=19456,t=2,p=1$CVIFv4OqzfDO2fHg7pLVIA$gOFiwQ/CnAAAZvp28JekZCBTEv8hpaXYKlsE/8FYp+k' AS empreinte
) AS h;

INSERT INTO inscriptions_seances (seance_id, client_id, client_reservant_id, status_paiement)
SELECT cible.seance_id,
       c.client_id,
       c.client_id,
       CASE
           WHEN ROW_NUMBER() OVER (ORDER BY c.client_id) <= 10 THEN 'paye_en_ligne'
           ELSE 'en_attente_comptoir'
       END
FROM clients AS c
CROSS JOIN (
    SELECT s.seance_id
    FROM seances AS s
    JOIN creneaux_recurrents AS cr ON cr.creneau_recurrent_id = s.creneau_recurrent_id
    JOIN type_sports AS ts ON ts.type_sport_id = cr.type_sport_id
    WHERE ts.code = 'aquabike'
      AND s.places_max = 16
      AND s.etat = 'scheduled'
      AND s.date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Brussels')::date + 3
    ORDER BY s.date, s.heure_debut, s.seance_id
    LIMIT 1
) AS cible
WHERE c.email LIKE 'demo-attente.%@kineline.test';
