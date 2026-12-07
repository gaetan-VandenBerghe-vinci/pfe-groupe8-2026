DO $$
DECLARE
    id_client_demo INTEGER;
BEGIN
    SELECT client_id INTO id_client_demo
    FROM clients
    WHERE email = 'reservations.demo@kineline.test'
      AND nom = 'Client temporaire'
      AND password_hash IS NULL
    FOR UPDATE;

    DELETE FROM inscriptions_seances WHERE client_id = id_client_demo;
    DELETE FROM clients WHERE client_id = id_client_demo;
END;
$$;
