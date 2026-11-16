
-- Database Schema
-- Shared authentication schema and Member 2 appointment booking

-- Drop tables in dependency order
DROP TABLE IF EXISTS appointments CASCADE;
DROP TABLE IF EXISTS "User" CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS "Something" CASCADE;
DROP TABLE IF EXISTS "Person" CASCADE;

-- Authentication (Member 5)
-- Shared roles: PATIENT and ADMIN
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" CHAR(8) NOT NULL,
    "dateOfBirth" DATE,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'PATIENT',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "User_email_lowercase"
        CHECK ("email" = LOWER("email")),
    CONSTRAINT "User_phone_sg"
        CHECK ("phone" ~ '^[89][0-9]{7}$'),
    CONSTRAINT "User_role_check"
        CHECK ("role" IN ('PATIENT', 'ADMIN')),
    CONSTRAINT "User_status_check"
        CHECK ("status" IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE'))
);

CREATE UNIQUE INDEX "User_email_key"
ON "User"("email");

CREATE UNIQUE INDEX "User_phone_key"
ON "User"("phone");

-- Existing template tables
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

CREATE UNIQUE INDEX "Person_email_key"
ON "Person"("email");

-- Appointment Booking (Member 2)
CREATE TABLE appointments (
    appointment_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES "User"("id"),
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
