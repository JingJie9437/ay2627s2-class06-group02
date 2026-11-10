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
DROP TABLE IF EXISTS "User" CASCADE;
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

-- F12: User accounts (authentication)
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
  CONSTRAINT "User_email_lowercase" CHECK ("email" = LOWER("email")),
  CONSTRAINT "User_phone_sg" CHECK ("phone" ~ '^[89][0-9]{7}$'),
  CONSTRAINT "User_role_check" CHECK ("role" IN ('PATIENT', 'DOCTOR', 'STAFF', 'ADMIN')),
  CONSTRAINT "User_status_check" CHECK ("status" IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE'))
);

-- Indexes
CREATE UNIQUE INDEX "Person_email_key" ON "Person"("email");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");