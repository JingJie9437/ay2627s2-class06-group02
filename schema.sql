-- ─────────────────────────────────────────────────────────
--  Database Schema
-- ─────────────────────────────────────────────────────────
--  Single source of truth for the database structure.
--  Update this file whenever you add, remove, or change
--  tables, columns, or indexes.
--
--  Used by: scripts/reset.js
-- ─────────────────────────────────────────────────────────

-- Drop existing tables
DROP TABLE IF EXISTS "Something" CASCADE;
DROP TABLE IF EXISTS "Person" CASCADE;

-- Create tables
CREATE TABLE "Something" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "Something_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Person" (
  "id" SERIAL NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "avatar" TEXT,
  CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE UNIQUE INDEX "Person_email_key" ON "Person"("email");
-- QNext F03: Clinic Services Management
-- Owned by Member 1
CREATE TABLE IF NOT EXISTS services (
    service_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- QNext F04: Doctor Profile Management
-- Owned by Member 1

CREATE TABLE IF NOT EXISTS doctors (
    doctor_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    specialisation VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);
-- QNext F04: Doctor-Service Assignments
-- QNext booking wizard: optional doctor gender.
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS gender VARCHAR(6) CHECK (gender IN ('Male', 'Female'));
-- End QNext booking wizard doctor upgrade.

-- Records which services each doctor provides
CREATE TABLE IF NOT EXISTS doctor_services (
    doctor_id INTEGER NOT NULL,
    service_id INTEGER NOT NULL,

    PRIMARY KEY (doctor_id, service_id),

    FOREIGN KEY (doctor_id)
        REFERENCES doctors(doctor_id),

    FOREIGN KEY (service_id)
        REFERENCES services(service_id)
);

-- QNext F04: Doctor Working Schedules
-- Owned by Member 1

CREATE TABLE IF NOT EXISTS doctor_schedules (
    schedule_id SERIAL PRIMARY KEY,
    doctor_id INTEGER NOT NULL,
    date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,

    FOREIGN KEY (doctor_id)
        REFERENCES doctors(doctor_id),

    CONSTRAINT valid_schedule_time
        CHECK (start_time < end_time)
);

-- QNext F12: User Authentication
-- Owned by Member 5
CREATE TABLE IF NOT EXISTS users (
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

    CONSTRAINT users_email_lowercase
        CHECK (email = LOWER(email)),

    CONSTRAINT users_phone_sg
        CHECK (phone ~ '^[89][0-9]{7}$'),

    CONSTRAINT users_role_check
        CHECK (role IN ('PATIENT', 'ADMIN')),

    CONSTRAINT users_status_check
        CHECK (status IN ('ACTIVE', 'SUSPENDED'))
);

-- QNext F12: Upgrade legacy authentication columns without changing account values.
DO $auth_upgrade$
BEGIN
    -- Prevent concurrent writes between checking existing accounts and replacing the constraint.
    LOCK TABLE users IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM users WHERE role IS NULL OR role NOT IN ('PATIENT', 'ADMIN')) THEN
        RAISE EXCEPTION 'Authentication upgrade stopped: users with unsupported roles exist.'
            USING ERRCODE = '23514';
    END IF;

    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check
        CHECK (role IS NOT NULL AND role IN ('PATIENT', 'ADMIN'));
END;
$auth_upgrade$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(5) NOT NULL DEFAULT 'en';
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
-- End QNext F12 authentication upgrade.

-- QNext patient account deletion upgrade.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_identity_lifecycle_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_identity_lifecycle_check CHECK (
      (deleted_at IS NULL AND email IS NOT NULL AND phone IS NOT NULL)
      OR (deleted_at IS NOT NULL AND role='PATIENT' AND status='SUSPENDED' AND email IS NULL AND phone IS NULL)
    );
  END IF;
END $$;
-- End QNext patient account deletion upgrade.

-- QNext patient profile photo upgrade.
CREATE TABLE IF NOT EXISTS patient_profile_photos (
    user_id INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 524288),
    content_type VARCHAR(10) NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- End QNext patient profile photo upgrade.

-- QNext F02: Appointment Booking and Management (Member 2).
-- Keep clinic/authentication tables and any existing appointment history.
CREATE TABLE IF NOT EXISTS appointments (
    appointment_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    service_id INTEGER NOT NULL REFERENCES services(service_id),
    doctor_id INTEGER NOT NULL REFERENCES doctors(doctor_id),
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    legacy_catalog_unverified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'BOOKED'
        CHECK (status IN ('BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade earlier appointment tables without recreating their records.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS legacy_catalog_unverified BOOLEAN NOT NULL DEFAULT FALSE;
-- Shared appointment timestamps match Member 1's starts_at contract.
-- Date/time inputs remain compatible; PostgreSQL keeps the timestamps in sync.
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ
GENERATED ALWAYS AS ((appointment_date + appointment_time) AT TIME ZONE 'Asia/Singapore') STORED;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ
GENERATED ALWAYS AS (((appointment_date + appointment_time) + duration_minutes * INTERVAL '1 minute')
                    AT TIME ZONE 'Asia/Singapore') STORED;
UPDATE appointments a SET legacy_catalog_unverified = TRUE
WHERE NOT a.legacy_catalog_unverified AND (
    NOT EXISTS (SELECT 1 FROM services s WHERE s.service_id = a.service_id)
    OR NOT EXISTS (SELECT 1 FROM doctors d WHERE d.doctor_id = a.doctor_id)
);
UPDATE appointments a
SET duration_minutes = s.duration_minutes
FROM services s
WHERE a.service_id = s.service_id AND a.duration_minutes IS NULL
  AND NOT a.legacy_catalog_unverified;

-- Earlier local schemas did not allow Member 4's CHECKED_IN state.
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments ADD CONSTRAINT appointments_status_check
CHECK (status IN ('BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'));

-- Restore the same catalogue integrity on older appointment tables.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'appointments'::regclass
                   AND conname = 'appointments_service_id_fkey') THEN
        ALTER TABLE appointments ADD CONSTRAINT appointments_service_id_fkey
        FOREIGN KEY (service_id) REFERENCES services(service_id) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'appointments'::regclass
                   AND conname = 'appointments_doctor_id_fkey') THEN
        ALTER TABLE appointments ADD CONSTRAINT appointments_doctor_id_fkey
        FOREIGN KEY (doctor_id) REFERENCES doctors(doctor_id) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'appointments'::regclass
                   AND conname = 'appointments_active_duration_check') THEN
        -- Preserve unknown legacy history while enforcing all new active writes.
        ALTER TABLE appointments ADD CONSTRAINT appointments_active_duration_check
        CHECK ((duration_minutes IS NOT NULL AND duration_minutes > 0)
               OR status IN ('CANCELLED', 'COMPLETED')) NOT VALID;
    END IF;
END $$;

-- Cancelled bookings release the slot; checked-in bookings still occupy it.
CREATE UNIQUE INDEX IF NOT EXISTS appointments_active_doctor_slot_unique
ON appointments (doctor_id, appointment_date, appointment_time)
WHERE status IN ('BOOKED', 'CHECKED_IN');

CREATE INDEX IF NOT EXISTS appointments_patient_history
ON appointments (user_id, appointment_date, appointment_time);
CREATE INDEX IF NOT EXISTS appointments_doctor_interval
ON appointments (doctor_id, starts_at) WHERE status IN ('BOOKED', 'CHECKED_IN');
CREATE INDEX IF NOT EXISTS appointments_patient_start
ON appointments (user_id, starts_at DESC, appointment_id DESC);
-- End QNext F02 appointment migration.

-- QNext F05-F08: Add service/day queues without changing appointment history.
CREATE TABLE IF NOT EXISTS queue_counters (
  service_id INTEGER NOT NULL REFERENCES services(service_id) ON DELETE CASCADE,
  queue_date DATE NOT NULL,
  next_number INTEGER NOT NULL CHECK (next_number > 0),
  CONSTRAINT queue_counters_pkey PRIMARY KEY (service_id, queue_date)
);

CREATE TABLE IF NOT EXISTS queue_tickets (
  ticket_id SERIAL NOT NULL,
  appointment_id INTEGER NOT NULL REFERENCES appointments(appointment_id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services(service_id),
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
-- Existing tickets keep their number and have no invented room assignment.
ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS room_number SMALLINT
  CHECK (room_number BETWEEN 1 AND 3);
CREATE UNIQUE INDEX IF NOT EXISTS queue_tickets_active_room_key
  ON queue_tickets(room_number) WHERE status = 'CALLED' AND room_number IS NOT NULL;
-- End QNext F05-F08 queue schema.

-- Notification storage and preferences. Event producers are a separate integration step.
CREATE TABLE IF NOT EXISTS notifications (
  notification_id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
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

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  appointment_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  queue_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);
-- End QNext notification schema.

-- QNext appointment change history upgrade.
CREATE TABLE IF NOT EXISTS appointment_events (
 event_id BIGSERIAL PRIMARY KEY,
 appointment_id INTEGER NOT NULL REFERENCES appointments(appointment_id) ON DELETE CASCADE,
 event_type VARCHAR(20) NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 previous_starts_at TIMESTAMPTZ,
 starts_at TIMESTAMPTZ NOT NULL,
 status VARCHAR(20) NOT NULL
);
CREATE INDEX IF NOT EXISTS appointment_events_lookup ON appointment_events(appointment_id,event_id);
CREATE OR REPLACE FUNCTION qnext_record_appointment_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind TEXT;
BEGIN
 IF TG_OP = 'INSERT' THEN kind := 'BOOKED';
 ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at THEN kind := 'RESCHEDULED';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN kind := NEW.status;
 ELSE RETURN NEW;
 END IF;
 INSERT INTO appointment_events(appointment_id,event_type,previous_starts_at,starts_at,status)
 VALUES(NEW.appointment_id,kind,CASE WHEN TG_OP='UPDATE' THEN OLD.starts_at ELSE NULL END,NEW.starts_at,NEW.status);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS qnext_appointment_history ON appointments;
CREATE TRIGGER qnext_appointment_history AFTER INSERT OR UPDATE ON appointments
FOR EACH ROW EXECUTE FUNCTION qnext_record_appointment_event();
-- End QNext appointment change history upgrade.

-- QNext catalog photos: optional media without changing clinic records.
CREATE TABLE IF NOT EXISTS service_photos (
 service_id INTEGER PRIMARY KEY REFERENCES services(service_id) ON DELETE CASCADE,
 image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 524288),
 content_type VARCHAR(20) NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg'))
);
CREATE TABLE IF NOT EXISTS doctor_photos (
 doctor_id INTEGER PRIMARY KEY REFERENCES doctors(doctor_id) ON DELETE CASCADE,
 image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 524288),
 content_type VARCHAR(20) NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg'))
);
-- End QNext catalog photos.
