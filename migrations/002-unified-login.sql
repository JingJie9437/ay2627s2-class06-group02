-- Apply after the booking foundation and 001-check-in.sql, following owner review.
-- Preserve existing users.user_id and appointment references. Never reset shared data.
BEGIN;

-- Two populated account stores require an explicit identity mapping, not matching IDs.
DO $$
DECLARE legacy_accounts BOOLEAN;
BEGIN
    IF to_regclass('"User"') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM "User")' INTO legacy_accounts;
        IF legacy_accounts THEN
            RAISE EXCEPTION 'Legacy User accounts exist. Reconcile account identities and reissue login sessions before applying this migration.';
        END IF;
    END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('PATIENT', 'DOCTOR', 'STAFF', 'ADMIN'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE'));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_phone_sg;
ALTER TABLE users ADD CONSTRAINT users_phone_sg
    CHECK (phone IS NULL OR phone ~ '^[89][0-9]{7}$');

-- Existing duplicate emails/phones or malformed phones abort the whole migration.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key ON users (phone);
COMMIT;
