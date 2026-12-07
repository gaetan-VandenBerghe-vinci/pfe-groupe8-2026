BEGIN;

ALTER TABLE clients
    ADD COLUMN IF NOT EXISTS password_hash TEXT;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'clients'
          AND column_name = 'password'
    ) THEN
        ALTER TABLE clients ALTER COLUMN password DROP NOT NULL;
    END IF;
END;
$$;

COMMIT;
