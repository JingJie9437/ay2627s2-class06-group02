# Member 4 check-in and patient queue integration

This draft combines the check-in implementation with Saf's booking (`9103ba5`), Ryan's login (`3ea18e2`) and LH's queue view/allocator (`4766bf9`). Their original commits and attribution are retained. No shared database migration has been run. See `database-integration.md` for the current contract and guarded migration path.

## Working flow

1. An ACTIVE STAFF account logs in at `/login.html`, then opens **Open patient check-in** from the dashboard.
2. Reception searches today's appointments and checks in a BOOKED appointment.
3. One transaction locks the booking, allocates the service/day number, creates one WAITING ticket and changes the appointment to CHECKED_IN. The ticket retains its booked doctor. A repeat request returns 409 without another number.
4. The patient logs in separately and follows **View my queue**. `/api/queue/me` reads the same ticket using the verified account ID, with service, doctor, people ahead, status and an approximate wait estimate when metadata is available.

## API and authorization

- `GET /api/admin/check-in/appointments` and `POST /api/appointments/:id/check-in` require a verified, current ACTIVE STAFF account.
- `GET /api/queue/me` requires a verified, current ACTIVE PATIENT account. Client-supplied patient IDs cannot select another person's ticket.
- Appointment date uses Singapore time. Missing, malformed, cancelled, completed and other-date bookings cannot be checked in.
- One service shares a sequence across its doctors. Different services and Singapore days have separate sequences. This replaces the earlier doctor/day prototype and matches the incorporated queue allocator; team deployment still needs owner review.
- The queue page renders WAITING, CALLED, IN_CONSULTATION and COMPLETED. Calling/completion APIs and notifications remain later slices.

## Local use

Run `npm ci`. Configure a development-only PostgreSQL database in an untracked `.env.dev`, setting `DATABASE_URL` and `JWT_SECRET`. Use `schema.sql` only for a new disposable database, or review migrations 001 -> 002 -> 003 for an existing booking database. Never reset shared data. Populated legacy account stores or colliding queue numbers need an explicit data plan; the migrations refuse them.

Run `npm start` and use `http://localhost:3000/login.html` (or the configured PORT). Opening the HTML directly as `file://` cannot run the API. Public signup creates PATIENT accounts; the development owner provisions staff accounts. Do not add a production authentication bypass.

## Checks

- `npm run test:check-in`: 29 isolated PGlite API/SQL tests for check-in, real login, shared IDs, status revocation, privacy, service numbering, patient tracking and migration guards.
- `npm run test:unit`: 30 tests, including the incorporated queue unit tests adapted to the real auth/booking contract.
- `npm run test:check-in-ui`: staff and patient log in normally in separate browser contexts; tests cover the shared ticket, status display, expiry/logout, search, persistence, duplicate conflicts, text safety and mobile layouts. Screenshots in ignored `test-results/` show fixtures only.
- `npm test`: 87 tests passed; the reset-based PostgreSQL/Chromium starter suites were run only on a disposable database.
- Ten additional real PostgreSQL concurrency, migration and browser scenarios passed on 15 November. PGlite alone has one connection; these separate checks exercise real multi-connection contention.
- Scoped ESLint/Prettier and Git whitespace checks passed. No GitHub CI result is claimed.

Jira: https://jing9437jie.atlassian.net/browse/KAN-5 . Draft PR: https://github.com/JingJie9437/ay2627s2-class06-group02/pull/2 . This is an integration draft; it is not a claim that the entire team application or deployment is finished.
