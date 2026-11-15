# Member 4 admin dashboard and clinic operations

## Correct ownership

The current source is QNext_CA2_Implementation_Guide_Updated_Member_Swap.docx, owner allocation dated 13 November 2026, downloaded/read on 15 November. JJ confirmed in CICD at 18:20 that Lucas is doing queue-ticket work. The older pinned Google Doc allocation is superseded for ownership.

- Member 4 (Aloysius): F07 Admin Dashboard/Search; F08 Check-in, Call Next and Complete.
- Member 3 (Lucas/LH): F05 patient My Queue; F06 reusable ticket allocation and queue tables. His original commit 4766bf9 is incorporated as a dependency, not claimed as Member 4 authorship.
- Member 1 (JJ): services, doctors and availability; Member 2 (Saf): profiles/bookings; Member 5 (Ryan): authentication/notifications. Original teammate commits are retained.

Earlier notes/messages incorrectly described patient queue tracking and ticket generation as Member 4 ownership. Member 4 owns the check-in transaction and calls Member 3's allocator.

## Working flow

1. An ACTIVE ADMIN logs in through Ryan's existing /auth/login and lands on /admin-dashboard.html.
2. Four live KPI cards show appointments, checked-in visits, waiting tickets and completed visits for the selected date. Search by patient name, numeric ID or derived QN-000001 reference; filter by doctor, service and status. View appointment details. Reference labels are derived from existing IDs, not a new persisted booking-reference contract.
3. Check in today's BOOKED appointment. The canonical Admin endpoint locks the appointment, calls Lucas's issueQueueTicket(client, appointment) in the same transaction and marks CHECKED_IN. Retries return the existing valid ticket without consuming another number.
4. /admin-queue.html shows one chosen service's queue and current patient. Call Next takes the lowest WAITING service/day number only when no CALLED or legacy IN_CONSULTATION ticket is active for that service. The service/day counter row lock serializes operators.
5. Complete accepts only CALLED, validates the booked doctor/service/date, and saves both ticket and appointment COMPLETED atomically. Invalid transitions and mismatched visits are rejected.
6. Lucas's patient page reads the changed states. It verifies Member 4's integration, and remains Lucas's feature.

All Admin APIs require both a verified ADMIN JWT and a currently ACTIVE ADMIN database account. PATIENT and old STAFF tokens are denied. Member 5 provisions Admin accounts; public signup still creates PATIENT only. No real account was promoted or changed.

## API

- GET /api/admin/dashboard/summary?date=YYYY-MM-DD
- GET /api/admin/appointments?date=&search=&doctorId=&serviceId=&status=
- POST /api/admin/appointments/:id/check-in: 200 with newly issued or existing ticket.
- GET /api/admin/queue?serviceId=
- POST /api/admin/queue/call-next with JSON serviceId integer.
- POST /api/admin/queue/:ticketId/complete

Old /api/admin/check-in/appointments and /api/appointments/:id/check-in aliases remain ADMIN-only for compatibility. The old POST retains 201/409 duplicate behavior; the new Admin UI uses the idempotent canonical route.

## Event handoff and team dependencies

Calling writes one queue.called:<ticketId> key in clinic_operation_events in the same transaction as CALLED. Payload contains ticketId, appointmentId, serviceId and queueNumber. Member 5 consumes this durable handoff and joins the appointment to obtain the recipient. Inbox/preferences, delivery and consumption acknowledgements remain Member 5's work; notifications are not claimed as delivered.

Missing doctor/service catalog metadata displays IDs until Member 1's complete catalog contract is integrated. Service/day numbering follows Member 3. Historical IN_CONSULTATION tickets are retained/read and block another call, but the new console writes only WAITING -> CALLED -> COMPLETED. An owner must review legacy active visits rather than silently force-complete them.

## Local setup

Run npm ci. Configure a development-only PostgreSQL DATABASE_URL and JWT_SECRET in untracked .env.dev, then npm start and use the HTTP server URL. Opening HTML as file:// cannot run APIs. Use schema.sql only for a new disposable database. Existing databases need owner review of migrations 001 -> 002 -> 003 -> 004. Migration 004 refuses STAFF/DOCTOR accounts; it never automatically promotes privileges. No shared DB migration, real account change or credential publication was performed.

## Verification on 15 November 2026

- npm test: 99 passed (41 isolated SQL/API; 30 unit; 15 real PostgreSQL starter integration; 13 starter Chromium E2E).
- npm run test:admin-ui: actual Admin login, live KPIs, search/filter/details, retry-safe check-in, service call/complete, separate patient state updates, event persistence, empty queue, mobile layouts, text safety, access denial and logout.
- npm run test:check-in-ui: legacy reception/patient integration regression.
- npm run test:admin-postgres: seven extra real PostgreSQL scenarios: 24 same-booking retries; 19 concurrent bookings; 20 simultaneous calls; service separation/racing completions; rollback; repeat-safe migration; real two-session browser handoff.

For real PostgreSQL tests, set ADMIN*TEST_DATABASE_URL to an explicit local qnext_admin_test*\* database and ADMIN_TEST_DATA_DIRECTORY to that disposable server's verified data directory. The harness creates/drops only its own unique schema and refuses a different server directory. Never run reset-based starter tests against shared data.

These are local results, not GitHub CI. PR stays Draft and Jira In Progress for team contract/migration review. No main/teammate branch merge or assignment submission was performed.
