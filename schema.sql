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
CREATE TABLE IF NOT EXISTS users (
    user_id SERIAL PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20),
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'PATIENT',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    date_of_birth DATE,
    preferred_language TEXT NOT NULL DEFAULT 'en',
    failed_login_count INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT users_role_check
        CHECK (role IN ('PATIENT', 'ADMIN')),
    CONSTRAINT users_status_check
        CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE')),
    CONSTRAINT users_phone_sg
        CHECK (phone IS NULL OR phone ~ '^[89][0-9]{7}$')
);
-- Preserve the booking IDs while sharing one account store with Ryan's login.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key ON users (phone);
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


-- Appointment Booking (Member 2)
CREATE TABLE IF NOT EXISTS appointments (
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

CREATE UNIQUE INDEX IF NOT EXISTS
    appointments_doctor_slot_unique
ON appointments (doctor_id, appointment_date, appointment_time)
WHERE status IN ('BOOKED', 'CHECKED_IN');

-- Shared catalog metadata for queue display; clinic-service CRUD remains its owner's work.
CREATE TABLE IF NOT EXISTS services (
    service_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Share Member 3's service/day ticket allocator; retain each booked doctor on the ticket.
CREATE TABLE IF NOT EXISTS queue_counters (
    service_id INTEGER NOT NULL,
    queue_date DATE NOT NULL,
    next_number INTEGER NOT NULL CHECK (next_number > 0),
    PRIMARY KEY (service_id, queue_date)
);

CREATE TABLE IF NOT EXISTS queue_tickets (
    ticket_id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(appointment_id),
    doctor_id INTEGER NOT NULL,
    service_id INTEGER NOT NULL,
    queue_date DATE NOT NULL,
    queue_number INTEGER NOT NULL CHECK (queue_number > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'WAITING'
        CHECK (status IN ('WAITING', 'CALLED', 'IN_CONSULTATION', 'COMPLETED')),
    checked_in_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    called_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    CONSTRAINT queue_tickets_service_date_number_key UNIQUE (service_id, queue_date, queue_number)
);

-- Member 4's durable event handoff; Member 5 owns notification delivery/inbox.
CREATE TABLE IF NOT EXISTS clinic_operation_events (
    event_key TEXT PRIMARY KEY,
    event_type TEXT NOT NULL CHECK (event_type = 'queue.called'),
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
