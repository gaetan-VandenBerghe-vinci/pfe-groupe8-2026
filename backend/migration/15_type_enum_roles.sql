BEGIN;

ALTER TABLE administrateurs
    DROP CONSTRAINT IF EXISTS administrateurs_role_gestionnaire;

UPDATE clients
SET role = 'client'
WHERE role IS NULL;

UPDATE administrateurs
SET role = 'gestionnaire'
WHERE role IS NULL;

ALTER TABLE clients
    ALTER COLUMN role DROP DEFAULT;

ALTER TABLE administrateurs
    ALTER COLUMN role DROP DEFAULT;

DO $$
DECLARE
    contrainte RECORD;
BEGIN
    FOR contrainte IN
        SELECT c.conname
        FROM pg_constraint AS c
        JOIN pg_attribute AS a
          ON a.attrelid = c.conrelid
         AND a.attname = 'role'
         AND a.attnum = ANY(c.conkey)
        WHERE c.conrelid = 'clients'::regclass
          AND c.contype = 'c'
    LOOP
        EXECUTE format('ALTER TABLE clients DROP CONSTRAINT %I', contrainte.conname);
    END LOOP;

    FOR contrainte IN
        SELECT c.conname
        FROM pg_constraint AS c
        JOIN pg_attribute AS a
          ON a.attrelid = c.conrelid
         AND a.attname = 'role'
         AND a.attnum = ANY(c.conkey)
        WHERE c.conrelid = 'administrateurs'::regclass
          AND c.contype = 'c'
    LOOP
        EXECUTE format(
            'ALTER TABLE administrateurs DROP CONSTRAINT %I',
            contrainte.conname
        );
    END LOOP;
END;
$$;

ALTER TABLE clients
    ALTER COLUMN role TYPE role_utilisateur
    USING (
        CASE lower(btrim(role::text))
            WHEN 'student' THEN 'etudiant'
            ELSE lower(btrim(role::text))
        END
    )::role_utilisateur,
    ALTER COLUMN role SET DEFAULT 'client',
    ALTER COLUMN role SET NOT NULL;

ALTER TABLE administrateurs
    ALTER COLUMN role TYPE role_utilisateur
    USING (
        CASE lower(btrim(role::text))
            WHEN 'student' THEN 'etudiant'
            ELSE lower(btrim(role::text))
        END
    )::role_utilisateur,
    ALTER COLUMN role SET DEFAULT 'gestionnaire',
    ALTER COLUMN role SET NOT NULL,
    ADD CONSTRAINT administrateurs_role_gestionnaire
        CHECK (role = 'gestionnaire');

COMMIT;
