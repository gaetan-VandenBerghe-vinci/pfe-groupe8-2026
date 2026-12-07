BEGIN;

ALTER TABLE clients
    DROP CONSTRAINT IF EXISTS clients_role_allowed;

COMMIT;
