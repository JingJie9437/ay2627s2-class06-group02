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
DROP TABLE IF EXISTS appointments CASCADE;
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
        CHECK (status IN ('BOOKED', 'CANCELLED', 'COMPLETED'))
);

-- Prevent double booking of the same doctor and time slot
CREATE UNIQUE INDEX appointments_doctor_slot_unique
ON appointments (doctor_id, appointment_date, appointment_time)
WHERE status = 'BOOKED';
