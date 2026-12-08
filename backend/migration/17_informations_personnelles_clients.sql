BEGIN;

ALTER TABLE clients
    ADD COLUMN prenom TEXT,
    ADD COLUMN date_naissance DATE;

COMMIT;
