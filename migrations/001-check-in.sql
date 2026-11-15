-- Apply to the agreed Member 2 schema; never use migration:reset on shared data.
BEGIN;
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_status_check;
ALTER TABLE appointments ADD CONSTRAINT appointments_status_check
    CHECK (status IN ('BOOKED', 'CHECKED_IN', 'CANCELLED', 'COMPLETED'));

-- A checked-in booking still occupies its doctor's appointment slot.
DROP INDEX IF EXISTS appointments_doctor_slot_unique;
CREATE UNIQUE INDEX appointments_doctor_slot_unique
    ON appointments (doctor_id, appointment_date, appointment_time)
    WHERE status IN ('BOOKED', 'CHECKED_IN');

CREATE TABLE IF NOT EXISTS queue_counters (
    doctor_id INTEGER NOT NULL,
    queue_date DATE NOT NULL,
    last_number INTEGER NOT NULL CHECK (last_number > 0),
    PRIMARY KEY (doctor_id, queue_date)
);

CREATE TABLE IF NOT EXISTS queue_tickets (
    ticket_id SERIAL PRIMARY KEY,
    appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(appointment_id),
    doctor_id INTEGER NOT NULL,
    queue_date DATE NOT NULL,
    queue_number INTEGER NOT NULL CHECK (queue_number > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'WAITING'
        CHECK (status IN ('WAITING', 'CALLED', 'IN_CONSULTATION', 'COMPLETED')),
    checked_in_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (doctor_id, queue_date, queue_number)
);
COMMIT;
