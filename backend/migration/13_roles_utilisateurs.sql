BEGIN;

DO $$
BEGIN
    CREATE TYPE role_utilisateur AS ENUM ('client', 'etudiant', 'gestionnaire');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END;
$$;

ALTER TABLE clients
    ADD COLUMN IF NOT EXISTS role role_utilisateur NOT NULL DEFAULT 'client';

ALTER TABLE administrateurs
    ADD COLUMN IF NOT EXISTS role role_utilisateur NOT NULL DEFAULT 'gestionnaire';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'clients_role_allowed'
          AND conrelid = 'clients'::regclass
    ) THEN
        ALTER TABLE clients
            ADD CONSTRAINT clients_role_allowed
            CHECK (role IN ('client', 'etudiant'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'administrateurs_role_gestionnaire'
          AND conrelid = 'administrateurs'::regclass
    ) THEN
        ALTER TABLE administrateurs
            ADD CONSTRAINT administrateurs_role_gestionnaire
            CHECK (role = 'gestionnaire');
    END IF;
END;
$$;

COMMIT;
