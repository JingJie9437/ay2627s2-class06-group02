# Member 4 patient check in

This first slice adds staff check-in and queue ticket generation to Saf's foundation at `9103ba5`. It now includes Ryan's login at `3ea18e2`, with conflicts resolved on this branch. It remains a draft for team review; no migration has been applied to a shared database. Queue tracking and calling are later slices. See `database-integration.md` for the account contract, safe migration path and remaining decisions.

## Before team integration

- Login and booking now share `users.user_id`; Ryan's model aliases its response fields to retain the existing frontend API. Review this integration choice and migration `002-unified-login.sql` with the team before deployment. Populated legacy `User` accounts require a separate explicit identity migration.
- Authentication middleware is reused from Ryan's `1ca9c0e`, with attribution in the source. His login endpoints and pages are included. JWT verification and a current ACTIVE `users.role = 'STAFF'` lookup protect both check-in endpoints. Patient tokens, missing tokens, unknown staff IDs and inactive accounts are rejected.
- The frontend reads `localStorage.qnextToken`, matching Ryan's session helper. His login returns a JWT with `sub` and `role`; both now refer to the same database IDs as bookings. The staff dashboard links to check-in.
- Proposed numbering scope: one sequence per doctor per Singapore calendar day. Confirm with the team; numbers must be shown with the doctor. The pinned mockup's service prefixes are not implemented.
- Review `migrations/001-check-in.sql` and then `002-unified-login.sql` before applying them to the agreed database. They preserve booked-slot uniqueness and existing user IDs. No live/shared database migration has been run.

## First slice acceptance criteria

1. Only a verified, currently registered staff account can list today's appointments or check in patients.
2. A booked appointment for today's Singapore date produces one WAITING queue ticket and changes to CHECKED_IN in one transaction.
3. Repeated check-in returns 409 without issuing another number. Missing appointments return 404; malformed IDs return 400.
4. Cancelled, completed and other-date appointments cannot be checked in.
5. Database locks, an atomic counter and unique constraints protect concurrent numbering and duplicate tickets.
6. The reception page supports patient search, pending states, errors and visible queue-number confirmation.

## Local use

Run `npm ci`. Configure a development-only PostgreSQL database through `.env.dev` and set `JWT_SECRET` to the team's agreed local secret. Keep environment files untracked. For a new disposable database, `schema.sql` defines the complete local structure. For the existing Member 2 structure, apply the two reviewed migrations instead of resetting data. If switching from a legacy account store, invalidate its old JWT sessions before enabling the combined app.

Run `npm start`, then open `/login.html` with an ACTIVE STAFF fixture account provisioned by the development database owner. Public signup creates PATIENT accounts. After login, the dashboard's **Open patient check-in** link opens `/check-in.html`. A missing login is rejected rather than bypassed.

## Verification

- `npm run test:check-in`: 22 API and SQL tests use isolated in-memory PostgreSQL through PGlite, including real login, shared account IDs, status revocation, signup uniqueness, migration safeguards and the original check-in cases. They do not connect to a shared database.
- `npm run test:unit`: the 21 starter unit tests pass.
- `npm run test:check-in-ui`: automated headless tests exercise Ryan's real login, staff dashboard link, check-in, persistence after refresh, stale conflicts, missing login, text safety, mobile layout and logout using fixture accounts. Screenshots go to ignored `test-results/` and show test data, not real patients. This needs the Playwright Chromium browser installed.
- Changed application files pass ESLint and Prettier. Git whitespace checks pass.
- Compatible transitive dependency updates remove the inherited production dependency audit findings. `npm audit --omit=dev` reports zero vulnerabilities; development dependencies still have inherited audit findings and have not undergone a broad upgrade.
- PGlite has one database connection. Separately on 15 November, six concurrency/rollback scenarios and four login/migration/browser scenarios passed against a disposable real PostgreSQL 17 cluster, including multiple connections. No shared database was used.
- The full `npm test` passed 71 tests: 22 check-in/login, 21 starter unit, 15 starter PostgreSQL integration and 13 starter E2E tests. Reset-based suites used a disposable database, not the user's existing database.

The new API/SQL checks are included at the start of `npm test`. UI checks remain an explicit command because they require a browser installation.

## Proposed Jira story

As reception staff, I want to check in a patient with today's booked appointment so that they receive exactly one queue ticket for their booked doctor.

Use the acceptance criteria above. Attach the eventual Member 4 commit and PR, test results, and your own screenshots. Saf's foundation and Ryan's authentication are teammate work and should not be claimed as your individual contribution.
