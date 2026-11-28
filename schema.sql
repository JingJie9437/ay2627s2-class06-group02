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
DROP TABLE IF EXISTS queue_tickets CASCADE;
DROP TABLE IF EXISTS queue_counters CASCADE;
DROP TABLE IF EXISTS appointments CASCADE;
DROP TABLE IF EXISTS notification_preferences CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;
DROP TABLE IF EXISTS users CASCADE;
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

CREATE TABLE users (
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

CREATE TABLE notifications (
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

CREATE TABLE notification_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  appointment_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  queue_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE UNIQUE INDEX "Person_email_key" ON "Person"("email");
-- Appointment booking

CREATE TABLE appointments (
    appointment_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    service_id INTEGER NOT NULL,
    doctor_id INTEGER NOT NULL,
    appointment_date DATE NOT NULL,
    appointment_time TIME NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'BOOKED',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT appointments_status_check
        CHECK (status IN ('BOOKED', 'CHECKED_IN', 'CANCELLED', 'COMPLETED'))
);

-- Prevent double booking of the same doctor and time slot
CREATE UNIQUE INDEX appointments_doctor_slot_unique
ON appointments (doctor_id, appointment_date, appointment_time)
WHERE status IN ('BOOKED', 'CHECKED_IN');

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

CREATE TABLE queue_counters (
  service_id INTEGER NOT NULL,
  queue_date DATE NOT NULL,
  next_number INTEGER NOT NULL CHECK (next_number > 0),
  CONSTRAINT queue_counters_pkey PRIMARY KEY (service_id, queue_date)
);

CREATE TABLE queue_tickets (
  ticket_id SERIAL NOT NULL,
  appointment_id INTEGER NOT NULL,
  service_id INTEGER NOT NULL,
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
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);
