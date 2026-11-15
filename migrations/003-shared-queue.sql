-- Review and apply after 001 and 002. Never reset a shared database.
-- Existing ticket IDs/numbers remain unchanged; ambiguous service numbers abort.
BEGIN;
CREATE TABLE IF NOT EXISTS services (
    service_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

LOCK TABLE queue_tickets, queue_counters IN ACCESS EXCLUSIVE MODE;
ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS service_id INTEGER;
ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS doctor_id INTEGER;
ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS called_at TIMESTAMPTZ;
ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
UPDATE queue_tickets AS ticket
SET service_id = COALESCE(ticket.service_id, appointment.service_id),
    doctor_id = COALESCE(ticket.doctor_id, appointment.doctor_id)
FROM appointments AS appointment
WHERE appointment.appointment_id = ticket.appointment_id
  AND (ticket.service_id IS NULL OR ticket.doctor_id IS NULL);

DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM queue_tickets AS ticket
        LEFT JOIN appointments AS appointment ON appointment.appointment_id=ticket.appointment_id
        WHERE appointment.appointment_id IS NULL OR ticket.service_id <> appointment.service_id
           OR ticket.doctor_id <> appointment.doctor_id
    ) THEN
        RAISE EXCEPTION 'Queue tickets do not match their booked appointments. Review data before migration.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM queue_tickets
        GROUP BY service_id, queue_date, queue_number HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Existing doctor-scoped tickets collide within a service/day. Review their numbers explicitly; no tickets have been renumbered.';
    END IF;
END $$;

ALTER TABLE queue_tickets ALTER COLUMN service_id SET NOT NULL;
ALTER TABLE queue_tickets ALTER COLUMN doctor_id SET NOT NULL;
ALTER TABLE queue_tickets ALTER COLUMN status SET DEFAULT 'WAITING';
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid='queue_tickets'::regclass
            AND confrelid='appointments'::regclass AND contype='f'
    ) THEN
        ALTER TABLE queue_tickets ADD CONSTRAINT queue_tickets_appointment_fk
            FOREIGN KEY(appointment_id) REFERENCES appointments(appointment_id);
    END IF;
END $$;
ALTER TABLE queue_tickets DROP CONSTRAINT IF EXISTS queue_tickets_doctor_id_queue_date_queue_number_key;
ALTER TABLE queue_tickets DROP CONSTRAINT IF EXISTS queue_tickets_status_check;
ALTER TABLE queue_tickets ADD CONSTRAINT queue_tickets_status_check
    CHECK (status IN ('WAITING', 'CALLED', 'IN_CONSULTATION', 'COMPLETED'));
CREATE UNIQUE INDEX IF NOT EXISTS queue_tickets_service_date_number_key
    ON queue_tickets(service_id, queue_date, queue_number);

-- Keep the old doctor counters for audit/recovery rather than discarding them.
DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema=current_schema() AND table_name='queue_counters' AND column_name='doctor_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema=current_schema() AND table_name='queue_counters' AND column_name='service_id'
    ) THEN
        IF to_regclass('queue_counters_doctor_legacy') IS NOT NULL THEN
            RAISE EXCEPTION 'A legacy counter archive already exists. Review it before migration.';
        END IF;
        ALTER TABLE queue_counters RENAME TO queue_counters_doctor_legacy;
    END IF;
END $$;
CREATE TABLE IF NOT EXISTS queue_counters (
    service_id INTEGER NOT NULL,
    queue_date DATE NOT NULL,
    next_number INTEGER NOT NULL CHECK (next_number > 0),
    CONSTRAINT queue_counters_service_day_pkey PRIMARY KEY(service_id, queue_date)
);
INSERT INTO queue_counters(service_id,queue_date,next_number)
SELECT service_id,queue_date,MAX(queue_number)+1 FROM queue_tickets
GROUP BY service_id,queue_date
ON CONFLICT(service_id,queue_date) DO UPDATE
SET next_number=GREATEST(queue_counters.next_number,EXCLUDED.next_number);

DO $$ BEGIN
    IF to_regclass('queue_counters_doctor_legacy') IS NOT NULL THEN
        INSERT INTO queue_counters(service_id,queue_date,next_number)
        SELECT appointment.service_id,legacy.queue_date,MAX(legacy.last_number)+1
        FROM queue_counters_doctor_legacy AS legacy
        JOIN appointments AS appointment ON appointment.doctor_id=legacy.doctor_id
            AND appointment.appointment_date=legacy.queue_date
        GROUP BY appointment.service_id,legacy.queue_date
        ON CONFLICT(service_id,queue_date) DO UPDATE
        SET next_number=GREATEST(queue_counters.next_number,EXCLUDED.next_number);
    END IF;
END $$;
COMMIT;
