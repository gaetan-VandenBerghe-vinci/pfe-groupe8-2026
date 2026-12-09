-- =====================================================================
-- Kineline — schéma complet de la base de données
-- Exécuté automatiquement par PostgreSQL au tout premier démarrage du conteneur
-- (dossier /docker-entrypoint-initdb.d, voir backend/compose.yaml).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
CREATE TYPE role_utilisateur AS ENUM ('client', 'etudiant', 'gestionnaire');

-- ---------------------------------------------------------------------
-- Planning : activités, créneaux récurrents, séances, fermetures
-- ---------------------------------------------------------------------
CREATE TABLE type_sports (
    type_sport_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    nom TEXT NOT NULL,
    CONSTRAINT type_sports_code_format CHECK (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT type_sports_nom_not_blank CHECK (btrim(nom) <> '')
);

CREATE TABLE creneaux_recurrents (
    creneau_recurrent_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_sport_id INTEGER NOT NULL REFERENCES type_sports (type_sport_id),
    -- Numérotation ISO : lundi = 1, dimanche = 7. Les heures sont celles de Tubize.
    jour_iso SMALLINT NOT NULL,
    heure_debut TIME NOT NULL,
    heure_fin TIME NOT NULL,
    places_max INTEGER NOT NULL,
    CONSTRAINT creneaux_recurrents_weekday_range CHECK (jour_iso BETWEEN 1 AND 7),
    CONSTRAINT creneaux_recurrents_time_order CHECK (heure_debut < heure_fin),
    CONSTRAINT creneaux_recurrents_positive_capacity CHECK (places_max > 0),
    CONSTRAINT creneaux_recurrents_unique_start UNIQUE (type_sport_id, jour_iso, heure_debut)
);

CREATE TABLE periodes_fermeture (
    periode_fermeture_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Les deux dates sont incluses.
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    motif TEXT NOT NULL,
    CONSTRAINT periodes_fermeture_date_order CHECK (date_debut <= date_fin),
    CONSTRAINT periodes_fermeture_reason_not_blank CHECK (btrim(motif) <> '')
);

CREATE TABLE seances (
    seance_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    creneau_recurrent_id INTEGER NOT NULL REFERENCES creneaux_recurrents (creneau_recurrent_id),
    date DATE NOT NULL,
    -- Chaque séance garde ses heures et sa capacité propres.
    heure_debut TIMESTAMPTZ NOT NULL,
    heure_fin TIMESTAMPTZ NOT NULL,
    places_max INTEGER NOT NULL,
    etat TEXT NOT NULL DEFAULT 'scheduled',
    motif_annulation TEXT,
    CONSTRAINT seances_time_order CHECK (heure_debut < heure_fin),
    CONSTRAINT seances_local_date CHECK (
        date = (heure_debut AT TIME ZONE 'Europe/Brussels')::date
    ),
    CONSTRAINT seances_positive_capacity CHECK (places_max > 0),
    CONSTRAINT seances_valid_status CHECK (etat IN ('scheduled', 'cancelled')),
    CONSTRAINT seances_valid_cancellation_reason CHECK (
        motif_annulation IS NULL
        OR (etat = 'cancelled' AND btrim(motif_annulation) <> '')
    ),
    CONSTRAINT seances_unique_occurrence UNIQUE (creneau_recurrent_id, date)
);

-- ---------------------------------------------------------------------
-- Comptes (client, étudiant, gestionnaire) — l'authentification se fait par JWT
-- ---------------------------------------------------------------------
CREATE TABLE clients (
    client_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom TEXT NOT NULL,
    prenom TEXT,
    date_naissance DATE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    role role_utilisateur NOT NULL DEFAULT 'client'
);

-- ---------------------------------------------------------------------
-- Abonnements : catalogue, abonnements des clients, paiements
-- ---------------------------------------------------------------------
CREATE TABLE abonnements (
    abonnement_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre_seance INTEGER NOT NULL CHECK (nombre_seance > 0),
    prix NUMERIC(10, 2) NOT NULL CHECK (prix >= 0),
    duree INTEGER NOT NULL CHECK (duree > 0),
    type_sport_id INTEGER NOT NULL REFERENCES type_sports (type_sport_id),
    date_debut_validite DATE NOT NULL DEFAULT CURRENT_DATE,
    CONSTRAINT abonnements_formule_naturelle_unique UNIQUE (type_sport_id, nombre_seance, duree)
);

CREATE TABLE abonnement_clients (
    ligne_abonnement_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients (client_id),
    abo_id INTEGER NOT NULL REFERENCES abonnements (abonnement_id),
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    nb_seance_restante INTEGER NOT NULL CHECK (nb_seance_restante >= 0),
    statut TEXT NOT NULL DEFAULT 'ACTIF'
        CHECK (statut IN ('ACTIF', 'SUSPENDU', 'EN_ATTENTE', 'TERMINE', 'ANNULE')),
    status_paiement TEXT,
    CONSTRAINT abonnement_clients_dates_valides CHECK (date_debut <= date_fin),
    CONSTRAINT abonnement_clients_status_paiement_valide
        CHECK (status_paiement IS NULL OR status_paiement IN ('a_regler', 'regle'))
);

CREATE INDEX abonnement_clients_client_statut_idx
    ON abonnement_clients (client_id, statut, date_debut, date_fin);

-- Abonnements historiques (forfaits à durée fixe) encore consultés par l'espace gestionnaire.
CREATE TABLE abonnements_legacy (
    abonnement_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients (client_id),
    type_sport_id INTEGER NOT NULL REFERENCES type_sports (type_sport_id),
    date_debut DATE NOT NULL,
    date_fin DATE NOT NULL,
    seances_total INTEGER NOT NULL CHECK (seances_total > 0),
    seances_restantes INTEGER NOT NULL CHECK (
        seances_restantes >= 0 AND seances_restantes <= seances_total
    ),
    etat TEXT NOT NULL DEFAULT 'actif'
        CHECK (etat IN ('actif', 'epuise', 'expire', 'en_attente')),
    date_creation TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT abonnements_legacy_dates_valides CHECK (date_debut <= date_fin)
);

CREATE INDEX abonnements_legacy_client_sport_validite_idx
    ON abonnements_legacy (client_id, type_sport_id, date_debut, date_fin);

CREATE TABLE paiements_abonnements (
    paiement_abonnement_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients (client_id),
    abonnement_id INTEGER NOT NULL REFERENCES abonnements (abonnement_id),
    seance_id INTEGER NOT NULL REFERENCES seances (seance_id),
    ligne_abonnement_id INTEGER REFERENCES abonnement_clients (ligne_abonnement_id),
    prix_centimes INTEGER NOT NULL CHECK (prix_centimes > 0),
    mode_paiement TEXT NOT NULL DEFAULT 'en_ligne'
        CHECK (mode_paiement IN ('en_ligne', 'cash_comptoir')),
    statut TEXT NOT NULL DEFAULT 'en_attente'
        CHECK (statut IN (
            'en_attente', 'en_attente_comptoir', 'paye', 'echoue', 'annule', 'expire'
        )),
    reservation_effectuee BOOLEAN,
    reservation_erreur TEXT,
    date_creation TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    date_modification TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX paiements_abonnements_client_idx
    ON paiements_abonnements (client_id, date_creation DESC);

-- ---------------------------------------------------------------------
-- Réservations : inscriptions aux séances (clients, invités, accompagnants)
-- ---------------------------------------------------------------------
CREATE TABLE inscriptions_seances (
    inscription_seance_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    seance_id INTEGER NOT NULL REFERENCES seances (seance_id),
    -- Participant (NULL pour un invité sans compte).
    client_id INTEGER REFERENCES clients (client_id),
    -- Client qui a effectué la réservation (NULL pour un invité sans compte).
    client_reservant_id INTEGER REFERENCES clients (client_id),
    abonnement_id INTEGER REFERENCES abonnements_legacy (abonnement_id),
    ligne_abonnement_id INTEGER REFERENCES abonnement_clients (ligne_abonnement_id),
    status_paiement TEXT DEFAULT 'non_requis'
        CHECK (status_paiement IN (
            'paye_en_ligne', 'en_attente_comptoir', 'paye_comptoir', 'non_requis'
        )),
    prix_unitaire_centimes INTEGER CHECK (prix_unitaire_centimes >= 0),
    nom_invite TEXT,
    email_invite TEXT,
    empreinte_annulation BYTEA,
    inscription_principale_id BIGINT,
    est_present BOOLEAN NOT NULL DEFAULT FALSE,
    paiement_effectue BOOLEAN NOT NULL DEFAULT FALSE,
    date_inscription TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    date_annulation TIMESTAMPTZ,
    CONSTRAINT inscriptions_seances_cancellation_time CHECK (date_annulation >= date_inscription),
    CONSTRAINT inscriptions_seances_seance_inscription_unique
        UNIQUE (seance_id, inscription_seance_id),
    CONSTRAINT inscriptions_seances_identite CHECK (
        -- Client avec compte
        (client_id IS NOT NULL AND client_reservant_id IS NOT NULL
            AND nom_invite IS NULL AND email_invite IS NULL AND empreinte_annulation IS NULL)
        OR
        -- Invité avec e-mail (lien d'annulation)
        (client_id IS NULL AND client_reservant_id IS NULL
            AND abonnement_id IS NULL AND ligne_abonnement_id IS NULL
            AND nom_invite IS NOT NULL AND char_length(btrim(nom_invite)) BETWEEN 1 AND 100
            AND email_invite IS NOT NULL AND length(email_invite) BETWEEN 1 AND 254
            AND email_invite = lower(btrim(email_invite))
            AND empreinte_annulation IS NOT NULL AND octet_length(empreinte_annulation) = 32)
        OR
        -- Personne ajoutée manuellement (étudiant ou accompagnant), sans e-mail
        (client_id IS NULL AND client_reservant_id IS NULL
            AND abonnement_id IS NULL AND ligne_abonnement_id IS NULL
            AND nom_invite IS NOT NULL AND char_length(btrim(nom_invite)) BETWEEN 1 AND 100
            AND email_invite IS NULL AND empreinte_annulation IS NULL)
    ),
    CONSTRAINT inscriptions_seances_accompagnant_identite CHECK (
        inscription_principale_id IS NULL OR (
            inscription_principale_id <> inscription_seance_id
            AND client_id IS NULL
            AND email_invite IS NULL
            AND prix_unitaire_centimes IS NOT NULL
        )
    ),
    CONSTRAINT inscriptions_seances_inscription_principale_fkey
        FOREIGN KEY (seance_id, inscription_principale_id)
        REFERENCES inscriptions_seances (seance_id, inscription_seance_id)
        ON DELETE CASCADE
);

CREATE INDEX inscriptions_seances_client_id_idx ON inscriptions_seances (client_id);

CREATE INDEX inscriptions_seances_reservant_idx
    ON inscriptions_seances (client_reservant_id, date_inscription DESC);

CREATE UNIQUE INDEX inscriptions_seances_actives_idx
    ON inscriptions_seances (seance_id, client_id)
    WHERE date_annulation IS NULL;

CREATE UNIQUE INDEX inscriptions_seances_invites_actives_idx
    ON inscriptions_seances (seance_id, email_invite)
    WHERE email_invite IS NOT NULL AND date_annulation IS NULL;

CREATE UNIQUE INDEX inscriptions_seances_empreinte_annulation_idx
    ON inscriptions_seances (empreinte_annulation)
    WHERE empreinte_annulation IS NOT NULL;

CREATE UNIQUE INDEX inscriptions_seances_accompagnant_unique_idx
    ON inscriptions_seances (inscription_principale_id)
    WHERE inscription_principale_id IS NOT NULL;

-- Une inscription est considérée comme payée dès qu'elle est réglée ou couverte
-- par un abonnement réglé.
CREATE FUNCTION initialiser_paiement_inscription() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status_paiement IN ('paye_en_ligne', 'paye_comptoir')
       OR EXISTS (
           SELECT 1
           FROM abonnement_clients AS ac
           WHERE ac.ligne_abonnement_id = NEW.ligne_abonnement_id
             AND ac.status_paiement = 'regle'
       ) THEN
        NEW.paiement_effectue := TRUE;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER inscriptions_seances_paiement_effectue
    BEFORE INSERT OR UPDATE OF status_paiement, ligne_abonnement_id ON inscriptions_seances
    FOR EACH ROW EXECUTE FUNCTION initialiser_paiement_inscription();

-- ---------------------------------------------------------------------
-- Liste d'attente
-- ---------------------------------------------------------------------
CREATE TABLE liste_attente_seances (
    ordre BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    seance_id INTEGER NOT NULL REFERENCES seances (seance_id) ON DELETE CASCADE,
    client_id INTEGER NOT NULL REFERENCES clients (client_id) ON DELETE CASCADE,
    tarif_accepte_centimes INTEGER CHECK (tarif_accepte_centimes >= 0),
    UNIQUE (seance_id, client_id)
);

CREATE INDEX liste_attente_seances_ordre_idx ON liste_attente_seances (seance_id, ordre);
CREATE INDEX liste_attente_seances_client_idx ON liste_attente_seances (client_id);

-- ---------------------------------------------------------------------
-- Jours fériés belges (calculés, aucune donnée à stocker)
-- ---------------------------------------------------------------------
CREATE FUNCTION belgian_public_holidays(first_date DATE, last_date DATE)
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
