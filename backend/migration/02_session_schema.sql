BEGIN;

CREATE TABLE activity (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    CONSTRAINT activity_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT activity_name_not_blank CHECK (btrim(name) <> '')
);

CREATE TABLE recurring_slot (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    activity_id INTEGER NOT NULL REFERENCES activity (id),
    -- Numérotation ISO : lundi = 1, dimanche = 7. Les heures sont celles de Tubize.
    iso_weekday SMALLINT NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    capacity INTEGER NOT NULL,
    CONSTRAINT recurring_slot_weekday_range CHECK (iso_weekday BETWEEN 1 AND 7),
    CONSTRAINT recurring_slot_time_order CHECK (start_time < end_time),
    CONSTRAINT recurring_slot_positive_capacity CHECK (capacity > 0),
    CONSTRAINT recurring_slot_unique_start UNIQUE (activity_id, iso_weekday, start_time)
);

CREATE TABLE closure_period (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Les deux dates sont incluses. Un jour férié a la même date de début et de fin.
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    reason TEXT NOT NULL,
    CONSTRAINT closure_period_date_order CHECK (start_date <= end_date),
    CONSTRAINT closure_period_reason_not_blank CHECK (btrim(reason) <> '')
);

CREATE TABLE session (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    recurring_slot_id INTEGER NOT NULL REFERENCES recurring_slot (id),
    session_date DATE NOT NULL,
    -- Chaque séance garde ses heures et sa capacité propres.
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    capacity INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'scheduled',
    cancellation_reason TEXT,
    CONSTRAINT session_time_order CHECK (starts_at < ends_at),
    CONSTRAINT session_local_date CHECK (
        session_date = (starts_at AT TIME ZONE 'Europe/Brussels')::date
    ),
    CONSTRAINT session_positive_capacity CHECK (capacity > 0),
    CONSTRAINT session_valid_status CHECK (status IN ('scheduled', 'cancelled')),
    CONSTRAINT session_valid_cancellation_reason CHECK (
        cancellation_reason IS NULL
        OR (status = 'cancelled' AND btrim(cancellation_reason) <> '')
    ),
    CONSTRAINT session_unique_occurrence UNIQUE (recurring_slot_id, session_date)
);

CREATE TABLE registration (
    session_id INTEGER NOT NULL REFERENCES session (id),
    user_id INTEGER NOT NULL REFERENCES users (id),
    registered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cancelled_at TIMESTAMPTZ,
    PRIMARY KEY (session_id, user_id),
    CONSTRAINT registration_cancellation_time CHECK (cancelled_at >= registered_at)
);

CREATE INDEX registration_user_id_idx ON registration (user_id);

COMMIT;
