-- Review after migrations 001 -> 002 -> 003. Never promote existing accounts automatically.
BEGIN;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM users WHERE role NOT IN ('PATIENT','ADMIN')) THEN
        RAISE EXCEPTION 'Non-CA2 account roles exist. Member 5 must review account roles before migration 004; no automatic STAFF-to-ADMIN promotion is allowed.';
    END IF;
END $$;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('PATIENT','ADMIN'));
CREATE TABLE IF NOT EXISTS clinic_operation_events (
    event_key TEXT PRIMARY KEY,
    event_type TEXT NOT NULL CHECK (event_type = 'queue.called'),
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
COMMIT;
