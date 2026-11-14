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
DROP TABLE IF EXISTS queue_tickets CASCADE;
DROP TABLE IF EXISTS queue_counters CASCADE;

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

-- Appointment and service ids are linked by the shared application contract.
-- Their owning schemas are added by the booking/clinic workstreams.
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
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  called_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  CONSTRAINT queue_tickets_pkey PRIMARY KEY (ticket_id),
  CONSTRAINT queue_tickets_appointment_id_key UNIQUE (appointment_id),
  CONSTRAINT queue_tickets_service_date_number_key UNIQUE (service_id, queue_date, queue_number)
);

-- Indexes
CREATE UNIQUE INDEX "Person_email_key" ON "Person"("email");
