-- Fresh QNext schema for checkpoint b6c69dc and incoming d79205d.
-- Run this entire file in pgAdmin Query Tool for qnext_safwan_rehearsal_d79205d.
-- This database permits only PATIENT and ADMIN user roles.
BEGIN;
SET LOCAL search_path = pg_catalog;

DO $guard$
BEGIN
    IF current_database() <> 'qnext_safwan_rehearsal_d79205d'
        OR inet_server_addr() IS NULL
        OR inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet)
        OR inet_server_port() IS DISTINCT FROM 5433
        OR current_setting('server_version_num')::integer / 10000 <> 18 THEN
        RAISE EXCEPTION 'Expected qnext_safwan_rehearsal_d79205d on loopback port 5433 (PostgreSQL 18).';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public') THEN
        RAISE EXCEPTION 'Expected the public schema to exist.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname = 'public'
    ) OR EXISTS (
        SELECT 1
        FROM pg_depend AS dependency
        JOIN pg_namespace AS namespace ON namespace.oid = dependency.refobjid
        WHERE dependency.refclassid = 'pg_namespace'::regclass
          AND namespace.nspname = 'public'
    ) THEN
        RAISE EXCEPTION 'Expected an empty public schema. Initialization stopped.';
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
    email VARCHAR(254) UNIQUE,
    phone VARCHAR(8) UNIQUE,
    date_of_birth DATE,
    preferred_language VARCHAR(5) NOT NULL DEFAULT 'en',
    password_hash TEXT NOT NULL,
    role VARCHAR(10) NOT NULL DEFAULT 'PATIENT',
    status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    failed_login_count INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT users_email_lowercase CHECK (email = LOWER(email)),
    CONSTRAINT users_phone_sg CHECK (phone ~ '^[89][0-9]{7}$'),
    CONSTRAINT users_role_check CHECK (role IN ('PATIENT', 'ADMIN')),
    CONSTRAINT users_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    CONSTRAINT users_identity_lifecycle_check CHECK (
        (deleted_at IS NULL AND email IS NOT NULL AND phone IS NOT NULL)
        OR (deleted_at IS NOT NULL AND role = 'PATIENT' AND status = 'SUSPENDED'
            AND email IS NULL AND phone IS NULL)
    )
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

-- QNext F05-F08: Add service/day queues without changing appointment history.
CREATE TABLE public.queue_counters (
  service_id INTEGER NOT NULL REFERENCES public.services(service_id) ON DELETE CASCADE,
  queue_date DATE NOT NULL,
  next_number INTEGER NOT NULL CHECK (next_number > 0),
  CONSTRAINT queue_counters_pkey PRIMARY KEY (service_id, queue_date)
);

CREATE TABLE public.queue_tickets (
  ticket_id SERIAL NOT NULL,
  appointment_id INTEGER NOT NULL REFERENCES public.appointments(appointment_id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES public.services(service_id),
  queue_date DATE NOT NULL,
  queue_number INTEGER NOT NULL CHECK (queue_number > 0),
  status TEXT NOT NULL CHECK (status IN ('WAITING', 'CALLED', 'COMPLETED')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checked_in_at TIMESTAMPTZ,
  called_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  CONSTRAINT queue_tickets_pkey PRIMARY KEY (ticket_id),
  CONSTRAINT queue_tickets_appointment_id_key UNIQUE (appointment_id),
  CONSTRAINT queue_tickets_service_date_number_key UNIQUE (service_id, queue_date, queue_number)
);
-- End QNext F05-F08 queue schema.

-- Notification storage and preferences. Event producers are a separate integration step.
CREATE TABLE public.notifications (
  notification_id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  type VARCHAR(30) NOT NULL,
  message VARCHAR(500) NOT NULL,
  event_key VARCHAR(100) NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_type_check CHECK (
    type IN ('appointment.booked', 'appointment.rescheduled', 'appointment.cancelled', 'queue.called')
  ),
  CONSTRAINT notifications_user_event_key UNIQUE (user_id, event_key)
);

CREATE TABLE public.notification_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  appointment_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  queue_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX notifications_user_created_idx ON public.notifications (user_id, created_at DESC);
-- End QNext notification schema.


-- Appointment history is recorded in the same transaction as the write.
CREATE TABLE public.appointment_events (
    event_id BIGSERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL REFERENCES public.appointments (appointment_id) ON DELETE CASCADE,
    event_type VARCHAR(20) NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    previous_starts_at TIMESTAMPTZ,
    starts_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL
);

CREATE INDEX appointment_events_lookup ON public.appointment_events (appointment_id, event_id);

CREATE FUNCTION public.qnext_record_appointment_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $history$
DECLARE
    kind TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        kind := 'BOOKED';
    ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN
        kind := 'RESCHEDULED';
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        kind := NEW.status;
    ELSE
        RETURN NEW;
    END IF;

    INSERT INTO public.appointment_events (appointment_id, event_type, previous_starts_at, starts_at, status)
    VALUES (NEW.appointment_id, kind, CASE WHEN TG_OP = 'UPDATE' THEN OLD.starts_at ELSE NULL END,
            NEW.starts_at, NEW.status);
    RETURN NEW;
END;
$history$;

CREATE TRIGGER qnext_appointment_history
AFTER INSERT OR UPDATE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.qnext_record_appointment_event();

COMMIT;
