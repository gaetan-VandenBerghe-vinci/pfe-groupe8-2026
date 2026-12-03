BEGIN;

-- Le renommage initial peut déjà être présent sur une base de développement.
DO $$
BEGIN
    IF to_regclass('users') IS NOT NULL THEN
        ALTER TABLE users RENAME TO clients;
        ALTER TABLE clients RENAME COLUMN id TO client_id;
        ALTER TABLE clients RENAME CONSTRAINT users_pkey TO clients_pkey;
        ALTER TABLE clients RENAME CONSTRAINT users_email_key TO clients_email_key;
        ALTER SEQUENCE users_id_seq RENAME TO clients_client_id_seq;

        ALTER TABLE activity RENAME TO type_sports;
        ALTER TABLE type_sports RENAME COLUMN id TO type_sport_id;
        ALTER TABLE type_sports RENAME CONSTRAINT activity_pkey TO type_sports_pkey;
        ALTER TABLE type_sports RENAME CONSTRAINT activity_slug_key TO type_sports_slug_key;
        ALTER TABLE type_sports RENAME CONSTRAINT activity_slug_format TO type_sports_slug_format;
        ALTER TABLE type_sports RENAME CONSTRAINT activity_name_not_blank TO type_sports_name_not_blank;
        ALTER SEQUENCE activity_id_seq RENAME TO type_sports_type_sport_id_seq;

        ALTER TABLE recurring_slot RENAME TO creneaux_recurrents;
        ALTER TABLE creneaux_recurrents RENAME COLUMN id TO creneau_recurrent_id;
        ALTER TABLE creneaux_recurrents RENAME COLUMN activity_id TO type_sport_id;
        ALTER TABLE creneaux_recurrents RENAME CONSTRAINT recurring_slot_pkey TO creneaux_recurrents_pkey;
        ALTER TABLE creneaux_recurrents RENAME CONSTRAINT recurring_slot_activity_id_fkey TO creneaux_recurrents_type_sport_id_fkey;
        ALTER TABLE creneaux_recurrents RENAME CONSTRAINT recurring_slot_weekday_range TO creneaux_recurrents_weekday_range;
        ALTER TABLE creneaux_recurrents RENAME CONSTRAINT recurring_slot_time_order TO creneaux_recurrents_time_order;
        ALTER TABLE creneaux_recurrents RENAME CONSTRAINT recurring_slot_positive_capacity TO creneaux_recurrents_positive_capacity;
        ALTER TABLE creneaux_recurrents RENAME CONSTRAINT recurring_slot_unique_start TO creneaux_recurrents_unique_start;
        ALTER SEQUENCE recurring_slot_id_seq RENAME TO creneaux_recurrents_creneau_recurrent_id_seq;

        ALTER TABLE closure_period RENAME TO periodes_fermeture;
        ALTER TABLE periodes_fermeture RENAME COLUMN id TO periode_fermeture_id;
        ALTER TABLE periodes_fermeture RENAME CONSTRAINT closure_period_pkey TO periodes_fermeture_pkey;
        ALTER TABLE periodes_fermeture RENAME CONSTRAINT closure_period_date_order TO periodes_fermeture_date_order;
        ALTER TABLE periodes_fermeture RENAME CONSTRAINT closure_period_reason_not_blank TO periodes_fermeture_reason_not_blank;
        ALTER SEQUENCE closure_period_id_seq RENAME TO periodes_fermeture_periode_fermeture_id_seq;

        ALTER TABLE session RENAME TO seances;
        ALTER TABLE seances RENAME COLUMN id TO seance_id;
        ALTER TABLE seances RENAME COLUMN recurring_slot_id TO creneau_recurrent_id;
        ALTER TABLE seances RENAME CONSTRAINT session_pkey TO seances_pkey;
        ALTER TABLE seances RENAME CONSTRAINT session_recurring_slot_id_fkey TO seances_creneau_recurrent_id_fkey;
        ALTER TABLE seances RENAME CONSTRAINT session_time_order TO seances_time_order;
        ALTER TABLE seances RENAME CONSTRAINT session_local_date TO seances_local_date;
        ALTER TABLE seances RENAME CONSTRAINT session_positive_capacity TO seances_positive_capacity;
        ALTER TABLE seances RENAME CONSTRAINT session_valid_status TO seances_valid_status;
        ALTER TABLE seances RENAME CONSTRAINT session_valid_cancellation_reason TO seances_valid_cancellation_reason;
        ALTER TABLE seances RENAME CONSTRAINT session_unique_occurrence TO seances_unique_occurrence;
        ALTER SEQUENCE session_id_seq RENAME TO seances_seance_id_seq;

        ALTER TABLE registration RENAME TO inscriptions_seances;
        ALTER TABLE inscriptions_seances RENAME COLUMN session_id TO seance_id;
        ALTER TABLE inscriptions_seances RENAME COLUMN user_id TO client_id;
        ALTER TABLE inscriptions_seances RENAME CONSTRAINT registration_pkey TO inscriptions_seances_pkey;
        ALTER TABLE inscriptions_seances RENAME CONSTRAINT registration_session_id_fkey TO inscriptions_seances_seance_id_fkey;
        ALTER TABLE inscriptions_seances RENAME CONSTRAINT registration_user_id_fkey TO inscriptions_seances_client_id_fkey;
        ALTER TABLE inscriptions_seances RENAME CONSTRAINT registration_cancellation_time TO inscriptions_seances_cancellation_time;
        ALTER INDEX registration_user_id_idx RENAME TO inscriptions_seances_client_id_idx;
    END IF;
END;
$$;

ALTER TABLE clients RENAME COLUMN name TO nom;

ALTER TABLE type_sports RENAME COLUMN name TO nom;
ALTER TABLE type_sports RENAME COLUMN slug TO code;

ALTER TABLE creneaux_recurrents RENAME COLUMN iso_weekday TO jour_iso;
ALTER TABLE creneaux_recurrents RENAME COLUMN start_time TO heure_debut;
ALTER TABLE creneaux_recurrents RENAME COLUMN end_time TO heure_fin;
ALTER TABLE creneaux_recurrents RENAME COLUMN capacity TO places_max;

ALTER TABLE periodes_fermeture RENAME COLUMN start_date TO date_debut;
ALTER TABLE periodes_fermeture RENAME COLUMN end_date TO date_fin;
ALTER TABLE periodes_fermeture RENAME COLUMN reason TO motif;

ALTER TABLE seances RENAME COLUMN session_date TO date;
ALTER TABLE seances RENAME COLUMN starts_at TO heure_debut;
ALTER TABLE seances RENAME COLUMN ends_at TO heure_fin;
ALTER TABLE seances RENAME COLUMN capacity TO places_max;
ALTER TABLE seances RENAME COLUMN status TO etat;
ALTER TABLE seances RENAME COLUMN cancellation_reason TO motif_annulation;

ALTER TABLE inscriptions_seances RENAME COLUMN registered_at TO date_inscription;
ALTER TABLE inscriptions_seances RENAME COLUMN cancelled_at TO date_annulation;

COMMIT;
