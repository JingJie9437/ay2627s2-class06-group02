# Member 4 admin dashboard and clinic operations

## Scope

Member 4 implements F07 Admin Dashboard/Search and F08 Check-in, Call Next and Complete. This note describes the Admin operations and their existing API/data interfaces.

## Working flow

1. An ACTIVE ADMIN logs in through `/auth/login` and opens `/admin-dashboard.html`.
2. Four live KPI cards show appointments, checked-in visits, waiting tickets and completed visits for the selected date. Search patient name, numeric ID or derived `QN-000001` reference; filter by doctor, service and status; view appointment details. References are display labels derived from existing appointment IDs.
3. Check in today's BOOKED appointment. One transaction locks/validates the booking, invokes the existing `issueQueueTicket(client, appointment)` interface and marks CHECKED_IN. Canonical retries return the same valid ticket without consuming another number.
4. `/admin-queue.html` shows a selected service's waiting/current list. Call Next uses the lowest WAITING service/day number and rejects another active CALLED or legacy IN_CONSULTATION ticket. A service/day counter row lock serializes concurrent operators.
5. Complete accepts only CALLED, validates the appointment date/service/doctor, and saves ticket and appointment COMPLETED atomically. Invalid transitions and inconsistent records are rejected.
6. Browser integration checks verify that the persisted operational changes are visible in a separate authenticated patient session.

Every Admin operation verifies both the JWT and the current ACTIVE ADMIN database account. PATIENT and old STAFF tokens are denied. Public signup creates PATIENT only; ADMIN accounts use controlled provisioning. No real account was promoted.

## API

- `GET /api/admin/dashboard/summary?date=YYYY-MM-DD`
- `GET /api/admin/appointments?date=&search=&doctorId=&serviceId=&status=`
- `POST /api/admin/appointments/:id/check-in`: 200 with a new or existing ticket.
- `GET /api/admin/queue?serviceId=`
- `POST /api/admin/queue/call-next` with integer `serviceId` in JSON.
- `POST /api/admin/queue/:ticketId/complete`

Legacy `/api/admin/check-in/appointments` and `/api/appointments/:id/check-in` aliases remain ADMIN-only. The old POST retains 201/409 duplicate behavior; the Admin dashboard uses the canonical retry-safe route.

## Event and catalog interfaces

Calling atomically writes one `queue.called:<ticketId>` key in `clinic_operation_events`, with ticketId, appointmentId, serviceId and queueNumber. Event consumption, inbox/preferences and notification delivery are outside this Admin story. No delivered notification is claimed.

Missing doctor/service metadata displays IDs until catalog integration. Service/day numbering uses the existing allocation interface. Historical IN_CONSULTATION data is retained/read and blocks another call; the console writes WAITING -> CALLED -> COMPLETED. Legacy active visits require explicit review rather than force-completion.

## Development setup

Run `npm ci`. Configure a local development PostgreSQL `DATABASE_URL` and `JWT_SECRET` in untracked `.env.dev`, then `npm start` and use the HTTP server URL. A `file://` HTML page cannot run APIs. Separate local databases can use the agreed schema; a single hosted database is not required.

Use `schema.sql` only for a new disposable database. Existing data needs review of migrations 001 -> 002 -> 003 -> 004. Migration 004 refuses unsupported STAFF/DOCTOR roles without automatically promoting privileges. No shared data migration, real account change or credential publication occurred.

## Verification on 15 November 2026

- `npm test`: 99 passed (41 SQL/API; 30 unit; 15 real PostgreSQL integration; 13 starter Chromium E2E).
- `npm run test:admin-ui`: actual Admin login, live KPIs, search/filter/details, retry-safe check-in, call/complete, persisted state handoff, empty queue, mobile, safe text, access denial and logout.
- `npm run test:check-in-ui`: legacy UI regression checks.
- `npm run test:admin-postgres`: seven additional real PostgreSQL concurrency, rollback, migration and browser scenarios.

The real PostgreSQL harness requires an explicit local `ADMIN_TEST_DATABASE_URL` using a dedicated `qnext_admin_test_*` database and the disposable server's verified `ADMIN_TEST_DATA_DIRECTORY`. It creates/drops only its own unique test schema. Never run reset-based starter tests against shared data.

Results are local, not GitHub CI. PR remains Draft and Jira In Progress for schema/API and migration review. Catalog integration and notification delivery remain outside this story. No main merge or assignment submission occurred.
