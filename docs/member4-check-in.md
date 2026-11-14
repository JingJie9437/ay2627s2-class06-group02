# Member 4 patient check in

This first slice adds staff check-in and queue ticket generation to Saf's foundation at `9103ba5`. It is a draft for team integration; no migration has been applied to a shared database. Queue tracking and calling are later slices. See `database-integration.md` for the inspected database setup and remaining decisions.

## Before team integration

- The team must reconcile Ryan's quoted `User` table and camelCase columns with Saf's `users` table and snake_case columns. This branch follows Saf's current schema; it does not merge the two account stores.
- Authentication middleware is reused from Ryan's `1ca9c0e`, with attribution in the source. Ryan's login endpoints and pages are not included. JWT verification and a current `users.role = 'STAFF'` lookup protect both endpoints. Patient tokens, missing tokens and unknown staff IDs are rejected.
- The frontend now reads `localStorage.qnextToken`, matching Ryan's `src/public/js/auth-session.js` at `3ea18e2`, fetched on 14 November 2026. His login returns a JWT with `sub` and `role`. Use the same agreed user table, IDs, `STAFF` role and local JWT secret before end-to-end testing; matching browser storage alone does not resolve the database mismatch.
- Proposed numbering scope: one sequence per doctor per Singapore calendar day. Confirm with the team; numbers must be shown with the doctor. The pinned mockup's service prefixes are not implemented.
- Review the additive migration `migrations/001-check-in.sql` before applying it to the agreed database. It preserves booked-slot uniqueness after check-in. No live database migration has been run.

## First slice acceptance criteria

1. Only a verified, currently registered staff account can list today's appointments or check in patients.
2. A booked appointment for today's Singapore date produces one WAITING queue ticket and changes to CHECKED_IN in one transaction.
3. Repeated check-in returns 409 without issuing another number. Missing appointments return 404; malformed IDs return 400.
4. Cancelled, completed and other-date appointments cannot be checked in.
5. Database locks, an atomic counter and unique constraints protect concurrent numbering and duplicate tickets.
6. The reception page supports patient search, pending states, errors and visible queue-number confirmation.

## Local use

Run `npm ci`. Configure a development-only PostgreSQL database through `.env.dev` and set `JWT_SECRET` to the team's agreed local secret. Keep environment files untracked. For a new disposable database, `schema.sql` defines the complete local structure. For the existing Member 2 structure, use the reviewed migration instead of resetting data.

Run `npm start`, then open `/check-in.html`. Until staff login is integrated the page deliberately asks for staff sign-in; it does not provide an authentication bypass or a fake successful check-in.

## Verification

- `npm run test:check-in`: 14 API and SQL tests use isolated in-memory PostgreSQL through PGlite, including rollback, role checks, duplicate requests, date restrictions, slot protection and migration preservation. They do not connect to a shared database.
- `npm run test:unit`: the 21 starter unit tests pass.
- `npm run test:check-in-ui`: automated headless tests exercise the real page and API using fixture accounts in an isolated database. They cover search, check-in, persistence after refresh, stale receptionist conflicts, missing login, safe text rendering and the mobile layout. Screenshots go to ignored `test-results/` and show test data, not real patients. This needs the Playwright Chromium browser installed.
- Changed application files pass ESLint and Prettier. Git whitespace checks pass.
- Compatible transitive dependency updates remove the inherited production dependency audit findings. `npm audit --omit=dev` reports zero vulnerabilities; development dependencies still have inherited audit findings and have not undergone a broad upgrade.
- PGlite has one database connection. These tests do not verify contention across multiple PostgreSQL connections. Test that and the final staff login integration in a disposable team-compatible database before merging.
- The starter's PostgreSQL integration and E2E suites reset a configured database. They have not been run against the user's existing database.

The new API/SQL checks are included at the start of `npm test`. UI checks remain an explicit command because they require a browser installation.

## Proposed Jira story

As reception staff, I want to check in a patient with today's booked appointment so that they receive exactly one queue ticket for their booked doctor.

Use the acceptance criteria above. Attach the eventual Member 4 commit and PR, test results, and your own screenshots. Saf's foundation and Ryan's authentication are teammate work and should not be claimed as your individual contribution.
