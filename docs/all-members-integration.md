# All-member integration

Branch: `integration/safwan-all-members`, starting at validated checkpoint `97f37c61aab07cae1c6f2f848f777ed53c967be1`.

The checkpoint already includes Member 1 clinic management, Member 2 patient features, Member 3/4 ticket and reception integration, and existing Member 5 authentication. Additional merges preserve the history of Member 3's tracking branch, Lucas's `25341bb` signup/login change, and the `49bf683` notification inbox branch. Validated patient pages and PATIENT/ADMIN role validation take precedence over older competing layouts. No unconfirmed future authentication branch is represented as merged.

## Integrated behaviour

Signup creates a patient and requires a separate login. Booking, rescheduling, cancellation and Call Next create preference-aware, patient-owned notifications in the same transaction as their domain change. Appointment event IDs distinguish legitimate reschedules; ticket IDs deduplicate called events. User-first locking serializes notification creation, preferences and account deletion. Deletion removes notifications/preferences while preserving appointment events and queue history. Reception allocates missing legacy tickets on demand, rejects suspended/deleted accounts and completed/cancelled appointments, and retains existing ticket numbers on retries. No bulk backfill occurs.

Existing booking policies remain: today plus three days, at least 15 minutes' notice, an inclusive one-hour change cutoff, quarter-hour starts, and full service duration inside 08:00–20:00 and the doctor's schedule. Existing out-of-hours history is retained.

## Existing development databases

Do not run `migration:reset` on a database containing important data. Back up the target first. Confirm the existing authentication, profile and appointment/history migrations are present. For a database using the shared service-scoped schema but missing queue/notification tables, run from the repository directory:

`node --env-file=.env.dev scripts/migrate-queue-notifications.js`

This creates the four additive queue/notification tables; it does not modify existing appointments or create demo users. Legacy doctor-scoped queue tables cause the migration to stop for review. Restart the server after installing the integration. The integration tests must use an isolated database, never the existing development/test environment files.

## This Windows machine's isolated verification

The Safwan rehearsal guard is configured for PostgreSQL 17, loopback port 55435, database `qnext_all_members_97f37c61`, and app port 3003. The initializer refuses any other database or a nonempty public schema. All test children inherit the connection guard. Supply credentials only through the process environment or the PowerShell credential prompt; never commit environment files.

`node scripts/safwan-rehearsal.cjs verify`, `integration`, and `e2e` use `QNEXT_SAFWAN_DATABASE_URL`. Unit command: `npm run test:unit`. The rehearsal browser config excludes the template Something suite; this exclusion predates integration. Same-day workflow tests have existing clock-dependent skips; report those explicitly.

Application/test lint command: `npx eslint -c configs/eslint.config.mjs src __tests__ e2e-tests scripts configs --max-warnings=0`. Repository-wide lint also scans historical prototype sources, whose existing formatting warnings are reported separately.

## Release boundaries

No push or main/handover merge is included. Jing Jie reviews the release candidate. Confirm any newer Ryan branch by exact SHA before claiming it is included. Existing stateless JWT logout clears the browser cookie; immediate revocation of copied tokens remains a separate security design decision.

## Local preview prepared for Safwan

A separate `qnext_all_members_preview` database on the disposable cluster contains copies of the two existing demo accounts, clinic catalogue and their appointment history. Four-day working periods were added only in this preview. The original development database was opened read-only and not changed. Three other legacy accounts share a phone number and cannot be copied wholesale into the stricter shared schema; resolve that separately without changing or deleting accounts automatically.

Run `npm run start:preview` in the repository and open http://localhost:3000/login.html. Keep that terminal open; Ctrl+C stops the preview. This launcher loads no environment file, uses only the local disposable target, creates an ephemeral signing secret, and binds loopback. Existing demo email/passwords apply to the copied accounts. The disposable PostgreSQL cluster must be running on 55435; it is separate from the Windows PostgreSQL service on 5432. Stop any older port-3000 process first. The preview now uses port 3000 by default; the guarded automated test server still uses port 3003. `QNEXT_PREVIEW_PORT` can override only the preview web port.

## Verified results

Integration checkpoint before the shared-UI update: 321 unit tests, 258 guarded HTTP integration tests, 61 QNext Chromium tests and 13 template Chromium tests: **653 passed, 0 failed, 0 skipped**. The template suite was run separately on port 3001 against the same disposable database, with the PostgreSQL connection guard, a temporary external Playwright configuration, and only its two seed rows; no stock reset hook ran. The prior 628-test baseline used a different browser selection and clock-dependent integration count, so compare coverage and exclusions as well as totals.

Application/test/script/config lint passed with zero warnings. Changed-file formatting and Git whitespace checks passed. Repository-wide lint retains 39 existing formatting warnings in historical prototype sources; no application lint errors were found. The queue/notification migration was rerun against the isolated preview and all existing records compared unchanged.

Verified ancestry includes all available Member 1 clinic, Member 2 patient, Member 3 tracking, Member 4 check-in, Member 5 signup/login, role-protection and notification-inbox branches, plus Lucas's latest candidate. No original development database records were changed.

## Shared role navigation

All signed-in admin and patient pages load `portal-navigation.js` and `portal-theme.css`. Navigation, active states, official branding and workspace styling follow the reception dashboard/queue reference. Main clinic administration and reception remain separate destinations. The common renderer preserves existing account elements and logout handlers so profile/photo and authentication behaviour remain compatible. Each role has one navigation order across its pages; the patient check-in guide is reached through My Queue and marks My Queue active.

The QNext Chromium suite passed 65 tests after this UI update, including four new role/viewport navigation regressions across all portal pages. No business/database rules changed in this update.

## Patient dashboard source

The patient dashboard uses Member 5 Ryan's layout from `feature/KAN-19-notification-inbox` (`49bf683`), retaining the shared patient navigation. Its appointment and queue placeholders are connected to the existing live patient APIs; account, notifications, refresh/error states and private header photos remain integrated.

Dashboard integration verification: 69 QNext Chromium tests passed, including live appointment/notification metrics, independent loading failure recovery, reception-driven queue states, private header photos, and shared navigation at desktop/mobile widths.
