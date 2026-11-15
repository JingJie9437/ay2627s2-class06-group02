# Shared database and Member 4 integration

## Ownership correction on 15 November 2026

Current source: QNext_CA2_Implementation_Guide_Updated_Member_Swap.docx (13 November allocation), downloaded/read on 15 November. SHA-256: 7758436baa5024d129942a56b91efa44e3da9857d27c6560c9c4dd891ed5ebf1. JJ confirmed in CICD at 18:20 that Lucas owns queue-ticket work. The older Google Doc allocation and earlier local ownership claims are superseded.

| Member         | Owns                                                                        |
| -------------- | --------------------------------------------------------------------------- |
| 1 / JJ         | F03 services; F04 doctors and availability                                  |
| 2 / Saf        | F01 patient profiles; F02 booking                                           |
| 3 / Lucas (LH) | F05 My Queue; F06 ticket allocation, queue counters/tickets                 |
| 4 / Aloysius   | F07 Admin Dashboard/Search; F08 check-in transaction, call-next, completion |
| 5 / Ryan       | F12 authentication; F09 preferences/inbox; F10 notifications                |

Saf's 9103ba5, Ryan's 3ea18e2 and Lucas's 4766bf9 commits remain attributed dependencies. Integration does not transfer feature ownership. No shared database has been contacted, configured or migrated.

## Current data contract

Login and booking share users.user_id. Ryan's camelCase API output, /auth/\*, JWT subject/role and localStorage.qnextToken are preserved. Public signup creates PATIENT only. Current CA2 operations use ADMIN rather than STAFF, and every operations request checks the current ACTIVE account. Legacy role changes require Member 5 review; no automatic promotion is performed.

Saf's existing appointments use user_id, doctor_id, service_id, appointment_date, appointment_time and BOOKED/CHECKED_IN/CANCELLED/COMPLETED. Member 4 consumes these IDs/columns. Display references are QN- labels derived from numeric IDs, not an invented stored booking-reference column.

Lucas owns service/day ticket numbering. Member 4 owns check-in: lock/validate appointment -> call issueQueueTicket with the same transaction client -> mark CHECKED_IN -> commit. The allocator must not independently commit/release. Unique appointment and service/date/number constraints remain; booked doctors are preserved.

Call Next locks the service/day counter row, rejects another CALLED or legacy IN_CONSULTATION ticket, locks the next WAITING ticket, validates its CHECKED_IN booking and writes CALLED plus one durable queue.called event. Complete locks the same service queue and updates a valid CALLED ticket and booking atomically. Actions never silently choose another service's ticket. Member 5 still owns consuming events and delivering notifications.

Missing catalog metadata displays service/doctor IDs; Member 1 owns catalog CRUD and named doctor integration. The service/day order and WAITING -> CALLED -> COMPLETED operations follow the revised guide. Historical IN_CONSULTATION data is retained, not silently transformed.

## Migration review

For a new disposable database use schema.sql. For an existing booking database, the schema owner reviews these in order:

1. 001-check-in.sql: historical doctor/day prototype, CHECKED_IN and slot protection.
2. 002-unified-login.sql: preserve IDs while adding auth fields/uniqueness. Refuses populated legacy User accounts; identities need explicit reconciliation and the owner must invalidate legacy sessions.
3. 003-shared-queue.sql: service/day counters and doctor linkage; preserve ticket IDs/numbers, archive old doctor counters, retain existing service counters without rewinding. Duplicate service/day numbers, orphan tickets or mismatched bookings abort without partial changes.
4. 004-admin-operations.sql: PATIENT/ADMIN role constraint and clinic_operation_events. Refuses other roles, including STAFF; no account promotion. Repeat-safe, with no ticket/appointment rewrite.

Keep connection strings private in untracked env files. Never run reset-based tests, migration:reset or schema reset against shared data. The team must agree the dev DB owner, review roles and apply reviewed migrations. This work used disposable local PostgreSQL only.

## Verification and limits

See member4-check-in.md for endpoints and commands. Current results: 99 suite tests; Admin UI and legacy UI regressions; seven additional real PostgreSQL admin scenarios; scoped lint/format/whitespace checks. The prior queue integration's ten PostgreSQL scenarios are historical results, not rerun or counted as new tests. No GitHub CI result is claimed.

Team dependencies remain Member 1's complete catalog, shared deployment/migration approval and Member 5's event consumption/delivery. Member 4's implemented operations are a draft for review. No main/teammate branch merge, shared migration or submission was performed.
