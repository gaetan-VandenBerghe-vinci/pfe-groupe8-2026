\if :{?admin_password}
\else
\echo 'Fournissez un mot de passe avec -v admin_password=...'
\quit 1
\endif

SELECT char_length(:'admin_password') >= 8 AS mot_de_passe_valide \gset
\if :mot_de_passe_valide
\else
\echo 'Le mot de passe doit contenir au moins 8 caractères.'
\quit 1
\endif

BEGIN;

UPDATE administrateurs
SET nom = 'Gestionnaires',
    prenom = 'Équipe',
    email = 'gestionnaire@kineline.test',
    mot_de_passe_hash = crypt(:'admin_password', gen_salt('bf', 12))
WHERE admin_id = (
    SELECT admin_id
    FROM administrateurs
    WHERE lower(email) = 'gestionnaire@kineline.test' OR email IS NULL
    ORDER BY (email IS NULL), admin_id
    LIMIT 1
);

INSERT INTO administrateurs (nom, prenom, email, mot_de_passe_hash)
SELECT 'Gestionnaires',
       'Équipe',
       'gestionnaire@kineline.test',
       crypt(:'admin_password', gen_salt('bf', 12))
WHERE NOT EXISTS (
    SELECT 1
    FROM administrateurs
    WHERE lower(email) = 'gestionnaire@kineline.test'
);

COMMIT;
