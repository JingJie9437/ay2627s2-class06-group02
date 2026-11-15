# Member 4 database integration

This note documents the existing interfaces required by Admin Dashboard/Search and Check-in/Calling/Completion.

## Account and appointment contract

Account identity uses `users.user_id`. The existing camelCase authentication responses, `/auth/*`, JWT subject/role and `localStorage.qnextToken` are preserved. Public signup creates PATIENT only. Admin operations require a verified JWT plus a current ACTIVE ADMIN account. Legacy role changes require explicit review; no automatic promotion occurs.

Appointments use `user_id`, `doctor_id`, `service_id`, `appointment_date`, `appointment_time` and BOOKED/CHECKED_IN/CANCELLED/COMPLETED. Admin operations consume these existing columns. Display references are `QN-` labels derived from numeric IDs, without inventing a persisted reference column.

## Transaction interfaces

Check-in locks and validates the appointment, calls the existing `issueQueueTicket` helper using the same transaction client, marks CHECKED_IN and commits. The helper must not independently commit/release. Unique appointment and service/date/number constraints remain; booked doctor linkage is preserved. Canonical retries return the same valid ticket.

Call Next locks the service/day counter row, rejects another CALLED or legacy IN_CONSULTATION ticket, locks the next WAITING ticket, validates the CHECKED_IN booking, and saves CALLED plus one durable `queue.called` event. Complete locks the same service queue and updates a valid CALLED ticket and its booking atomically. A service's operation never silently selects another service's ticket.

Event consumption and notification delivery are outside Admin operations. Missing catalog metadata displays IDs until integration. Historical IN_CONSULTATION data is retained for review; the current console writes WAITING -> CALLED -> COMPLETED.

## Migration review

For a new disposable database use `schema.sql`. For existing data review these in order:

1. `001-check-in.sql`: historical doctor/day prototype, CHECKED_IN and slot protection.
2. `002-unified-login.sql`: preserve IDs and add account metadata/uniqueness. Populated legacy `User` identities require explicit reconciliation and session invalidation.
3. `003-shared-queue.sql`: service/day counters and doctor linkage. Preserve ticket IDs/numbers and counter progress; archive old doctor counters. Colliding numbers, orphan tickets or mismatched bookings abort without partial changes.
4. `004-admin-operations.sql`: PATIENT/ADMIN constraint and `clinic_operation_events`. Unsupported roles are rejected without promotion; no ticket/appointment rewrite. Repeat-safe.

Separate local development databases can share the agreed schema. A single hosted DB is not required. Keep connection strings private in untracked env files. Never run schema reset, `migration:reset` or reset-based tests against shared data. This work used disposable local PostgreSQL only.

## Validation and limits

Current evidence: 99 suite tests, Admin/legacy browser checks, seven additional real PostgreSQL Admin scenarios, scoped lint/format/whitespace checks. These are local results, not automated GitHub CI. See `member4-check-in.md` for commands and endpoints.

Remain Draft/In Progress for schema/API and migration review. Full catalog integration and notification delivery are outside this Admin story. No shared migration, main merge or submission occurred.
