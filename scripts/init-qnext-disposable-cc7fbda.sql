-- Fresh public schema from QNext commit cc7fbda.
-- Run this entire file in pgAdmin Query Tool for qnext_disposable_cc7fbda.
-- The disposable database permits only PATIENT and ADMIN user roles.
BEGIN;
SET LOCAL search_path = pg_catalog;

DO $guard$
BEGIN
    IF current_database() <> 'qnext_disposable_cc7fbda'
        OR inet_server_addr() IS NULL
        OR inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet)
        OR inet_server_port() IS DISTINCT FROM 5433
        OR current_setting('server_version_num')::integer / 10000 <> 18 THEN
        RAISE EXCEPTION 'Expected qnext_disposable_cc7fbda on loopback port 5433 (PostgreSQL 18).';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public') THEN
        RAISE EXCEPTION 'Expected the public schema to exist.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname = 'public'
    ) THEN
        RAISE EXCEPTION 'Expected public to contain no relations. Initialization stopped.';
    END IF;
END;
$guard$;

-- Template tables used by the original HTTP and browser tests.
CREATE TABLE public."Something" (
    id SERIAL NOT NULL,
    name TEXT NOT NULL,
    CONSTRAINT "Something_pkey" PRIMARY KEY (id)
);

CREATE TABLE public."Person" (
    id SERIAL NOT NULL,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar TEXT,
    CONSTRAINT "Person_pkey" PRIMARY KEY (id)
);

CREATE UNIQUE INDEX "Person_email_key" ON public."Person" (email);

CREATE TABLE public.services (
    service_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.doctors (
    doctor_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    specialisation VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    gender VARCHAR(6) CHECK (gender IN ('Male', 'Female'))
);

CREATE TABLE public.doctor_services (
    doctor_id INTEGER NOT NULL REFERENCES public.doctors (doctor_id),
    service_id INTEGER NOT NULL REFERENCES public.services (service_id),
    PRIMARY KEY (doctor_id, service_id)
);

CREATE TABLE public.doctor_schedules (
    schedule_id SERIAL PRIMARY KEY,
    doctor_id INTEGER NOT NULL REFERENCES public.doctors (doctor_id),
    date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    CONSTRAINT valid_schedule_time CHECK (start_time < end_time)
);

CREATE TABLE public.users (
    user_id SERIAL PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(254) NOT NULL UNIQUE,
    phone VARCHAR(8) NOT NULL UNIQUE,
    date_of_birth DATE,
    preferred_language VARCHAR(5) NOT NULL DEFAULT 'en',
    password_hash TEXT NOT NULL,
    role VARCHAR(10) NOT NULL DEFAULT 'PATIENT',
    status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    failed_login_count INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT users_email_lowercase CHECK (email = LOWER(email)),
    CONSTRAINT users_phone_sg CHECK (phone ~ '^[89][0-9]{7}$'),
    CONSTRAINT users_role_check CHECK (role IN ('PATIENT', 'ADMIN')),
    CONSTRAINT users_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED'))
);

CREATE TABLE public.patient_profile_photos (
    user_id INTEGER PRIMARY KEY REFERENCES public.users (user_id) ON DELETE CASCADE,
    image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 524288),
    content_type VARCHAR(10) NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.appointments (
    appointment_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES public.users (user_id),
    service_id INTEGER NOT NULL REFERENCES public.services (service_id),
    doctor_id INTEGER NOT NULL REFERENCES public.doctors (doctor_id),
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    legacy_catalog_unverified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'BOOKED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    starts_at TIMESTAMPTZ GENERATED ALWAYS AS (
        (appointment_date + appointment_time) AT TIME ZONE 'Asia/Singapore'
    ) STORED,
    ends_at TIMESTAMPTZ GENERATED ALWAYS AS (
        ((appointment_date + appointment_time) + duration_minutes * INTERVAL '1 minute')
        AT TIME ZONE 'Asia/Singapore'
    ) STORED,
    CONSTRAINT appointments_status_check
        CHECK (status IN ('BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT appointments_active_duration_check
        CHECK ((duration_minutes IS NOT NULL AND duration_minutes > 0)
               OR status IN ('CANCELLED', 'COMPLETED'))
);

-- Cancelled bookings release the slot; checked-in bookings still occupy it.
CREATE UNIQUE INDEX appointments_active_doctor_slot_unique
ON public.appointments (doctor_id, appointment_date, appointment_time)
WHERE status IN ('BOOKED', 'CHECKED_IN');

CREATE INDEX appointments_patient_history
ON public.appointments (user_id, appointment_date, appointment_time);

CREATE INDEX appointments_doctor_interval
ON public.appointments (doctor_id, starts_at)
WHERE status IN ('BOOKED', 'CHECKED_IN');

CREATE INDEX appointments_patient_start
ON public.appointments (user_id, starts_at DESC, appointment_id DESC);

COMMIT;
