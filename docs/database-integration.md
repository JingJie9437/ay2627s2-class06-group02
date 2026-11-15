# Shared login, booking and queue integration

## Current draft contract — 15 November 2026

This branch combines Saf's booking foundation (`9103ba5`), Ryan's login (`3ea18e2`) and LH's queue-tracking branch (`4766bf9`). Teammate authorship is retained. No shared database has been contacted, configured or migrated.

Login and booking share `users.user_id`. Ryan's API still returns its public camelCase fields and uses `/auth/*`, JWT `sub`/`role`, and `localStorage.qnextToken`. Staff check-in and patient tracking check the current database role and ACTIVE account status. Tracking reads the verified JWT ID, not a patient ID supplied in a URL.

Check-in now uses the queue branch's **service/day** allocator and the same `queue_tickets` store as `GET /api/queue/me`. Ticket numbers start at 1 per service per Singapore day. Different doctors in a service share the sequence; every ticket retains its booked doctor and appointment. Both screens display the same number. This supersedes the earlier doctor/day prototype on this branch and is a concrete integration choice for team review, not a claim of an explicit WhatsApp vote.

The `services` catalog holds name and duration metadata for the patient view. Missing metadata is displayed as `Service #id` with no fabricated wait estimate. Clinic-service CRUD remains its owner's separate workstream. Displayed waiting-time estimates are approximate.

## Sources checked

- CICD WhatsApp on 15 November: JJ said only his and Saf's features changed in the updated guides, and that he was creating the database/services frontend; Ryan's latest visible reply was at 11:23. No newer queue-numbering agreement was visible. The Word attachment download did not complete, so its contents are not claimed as read.
- Pinned team plan: https://docs.google.com/document/d/1cI9aijqLD42VUk3PLaBLV77Dx62mJzWBxaaA-9zEQiA/edit . The allocation assigns check-in, queue generation/tracking/calling to Member 4. Its queue/API tabs specify separate appointments/tickets, `/api/queue/me`, and WAITING -> CALLED -> IN_CONSULTATION -> COMPLETED. The other feature allocation differs between versions; do not reassign teammates based solely on a branch name.
- Jira KAN board had KAN-4, two placeholders and KAN-5; KAN-5 is the active Member 4 story. No separate agreed database host or queue migration decision was recorded there.
- The queue branch's executable implementation provides service/day numbering. Its original patient ID, session and booking-column assumptions are adapted to the existing login/booking contract here.

## Safe development migration

For a new disposable database, `schema.sql` defines the combined schema. For an existing booking database, review and apply these additive migrations in order:

1. `001-check-in.sql`: CHECKED_IN, queue tickets/counters and booked-slot protection.
2. `002-unified-login.sql`: login metadata and uniqueness on the existing users, preserving IDs. Populated legacy `User` accounts require an explicit identity migration; the script refuses them. Invalidate legacy JWT sessions when changing account stores rather than reusing old IDs.
3. `003-shared-queue.sql`: shared service/day queue structure and doctor linkage. Existing ticket IDs/numbers are preserved. Old doctor counters are archived, service counters never rewind, and existing service counters are retained. Colliding legacy doctor-scoped ticket numbers within the same service/day abort the whole migration for explicit review; there is no silent renumbering. Orphaned or mismatched appointments also abort.

The database owner still needs to supply development connection details privately and review the contract/migrations with the team. Keep `.env.dev` untracked. Never run `migration:reset` or reset-based tests on a shared database. No live migration or credential change was performed here.

## Verification

- `npm test`: **87 passed** — 29 check-in/login/queue API+SQL tests, 30 unit tests, 15 PostgreSQL integration tests and 13 starter Chromium E2E tests.
- Reception/patient UI checks use separate real login sessions, follow dashboard links, verify the identical ticket, render all four statuses, test expiry/logout and mobile layouts.
- Ten additional disposable PostgreSQL 17 scenarios passed: concurrency/rollback and role checks; repeat-safe migration from the doctor prototype; refusal of colliding legacy numbers without partial writes; migration of the service-based queue foundation; actual staff login -> check-in -> patient queue browser flow. These exercised multiple real PostgreSQL connections.
- Scoped ESLint, Prettier and Git whitespace checks pass. These are local results, not an automated GitHub CI result.

Calling/completion write endpoints, notifications, a shared host, the complete booking-slot plan and unimplemented teammate pages are outside this integration. Status-rendering tests use explicit fixture updates; they do not imply a call-next feature is finished.
