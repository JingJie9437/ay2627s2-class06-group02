# ST0526 CI/CD Project

A Node.js + Express web application with a full CI/CD pipeline, automated testing, and report publishing to GitHub Pages.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [NPM Scripts](#npm-scripts)
- [API Endpoints](#api-endpoints)
- [Member 3 - Patient Queue Tracking](#member-3---patient-queue-tracking)
- [Testing](#testing)
- [CI/CD Pipeline](#cicd-pipeline)
- [Reports](#reports)

---

## Project Overview

This project demonstrates a CRUD web application with a complete CI/CD workflow. It includes:

- RESTful API with error handling
- PostgreSQL database with parameterized queries
- Unit, integration, and end-to-end (E2E) tests
- ESLint + Prettier formatting
- CI pipeline with GitHub Actions (lint → test → report → deploy)
- Reports published to GitHub Pages

---

## Tech Stack

| Category       | Tools                        |
| -------------- | ---------------------------- |
| Runtime        | Node.js                      |
| Framework      | Express                      |
| Database       | PostgreSQL (via `pg` driver) |
| Unit Tests     | Jest, Supertest              |
| E2E Tests      | Playwright (Chromium)        |
| Linting        | ESLint, Prettier             |
| CI/CD          | GitHub Actions               |
| Report Hosting | GitHub Pages                 |

---

## Project Structure

```
├── .github/workflows/
│   ├── ci.yml                  # CI pipeline (lint, test, report, pages)
│   └── cd.yml                  # CD pipeline (deployment placeholder)
├── __tests__/
│   ├── unit/                   # Jest unit tests
│   └── integration/            # Jest + Supertest integration tests
├── configs/
│   ├── eslint.config.mjs       # ESLint config
│   ├── jest-integration-setup.js
│   ├── playwright.config.js    # Playwright E2E config
│   └── playwright-global-setup.js
├── scripts/
│   ├── qa-report.js             # Combined QA report generator
│   ├── reset.js                # Database schema reset (reads schema.sql)
│   ├── seed.js                 # Database seeding with sample data
│   └── clean-test-results.js   # Cleanup stale test results
├── src/
│   ├── app.js                  # Express app (middleware, routes, error handling)
│   ├── server.js               # Server startup + graceful shutdown
│   ├── models/
│   │   ├── db.js               # PostgreSQL connection pool
│   │   ├── Person.model.js     # Person model
│   │   ├── Something.model.js  # Something model (full CRUD)
│   │   └── Queue.model.js      # Member 3 queue allocation and patient status
│   ├── routers/
│   │   ├── Person.router.js    # GET /persons
│   │   ├── Something.router.js # CRUD /somethings
│   │   └── Queue.router.js     # Member 3 patient queue API
│   └── public/
│       ├── index.html          # Frontend UI
│       ├── index.js            # Frontend JavaScript
│       ├── my-queue.html       # Member 3 patient queue page
│       ├── my-queue.js         # Queue refresh and demo flow
│       ├── my-queue.css        # Shared Member 3 queue styling
│       ├── queue-check-in.html # Member 3 patient check-in guidance/demo
│       └── queue-check-in.css  # Member 3 check-in page styling
├── e2e-tests/                  # Playwright E2E test specs
├── schema.sql                  # Database schema (single source of truth)
├── package.json
└── README.md
```

---

## Getting Started

### Prerequisites

- **Node.js** (v22 or later)
- **2 PostgreSQL databases** — one for development, one for testing (e.g. [Neon DB](https://neon.tech))

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd web-app
```

### 2. Install dependencies

```bash
npm install
```

### 3. Create environment files

Create two `.env` files in the project root:

**.env.dev** (development)

```
DATABASE_URL=postgresql://<user>:<password>@<host>/<dev-db-name>?sslmode=require
PORT=3000
```

**.env.test** (testing)

```
DATABASE_URL=postgresql://<user>:<password>@<host>/<test-db-name>?sslmode=require
PORT=3001
```

> **Why two databases?** Tests reset the database before each run, so using a separate test database prevents losing your development data.

### 4. Set up the database

```bash
npm run migration:reset
```

This reads `schema.sql` and creates the `Person` and `Something` tables.

### 5. Seed sample data (optional)

```bash
npm run seed
```

Inserts 20 sample persons and 2 sample somethings.

### 6. Start the server

```bash
npm run start
```

The app runs at `http://localhost:3000` by default.

---

## NPM Scripts

| Script                     | Description                              |
| -------------------------- | ---------------------------------------- |
| `npm run start`            | Start the dev server (`.env.dev`)        |
| `npm run seed`             | Seed database with sample data           |
| `npm run migration:reset`  | Reset database schema using `schema.sql` |
| `npm run test`             | Run all tests (unit + integration + E2E) |
| `npm run test:unit`        | Run unit tests only                      |
| `npm run test:integration` | Run integration tests only               |
| `npm run test:e2e`         | Run Playwright E2E tests                 |
| `npm run test:trace`       | Run E2E tests with trace recording       |
| `npm run lint`             | Run ESLint                               |
| `npm run lint:fix`         | Auto-fix lint issues                     |
| `npm run lint:report`      | Generate ESLint HTML report              |
| `npm run format`           | Format code with Prettier                |
| `npm run format:check`     | Check formatting without changes         |
| `npm run report`           | Generate full QA report                  |

---

## API Endpoints

### Patient queue

| Method | Endpoint        | Description                                         | Status Codes  |
| ------ | --------------- | --------------------------------------------------- | ------------- |
| `GET`  | `/api/queue/me` | Get the signed-in patient's queue ticket and status | 200, 401, 403 |

The route accepts authentication middleware populating `req.user` with `id`, `user_id`, or `sub`,
and `role`. Member 5's shared JWT contract provides `req.user.id`. Authenticated appointment
booking reserves a queue ticket by calling `issueQueueTicket(client, appointment)` in the same
database transaction; patients cannot create tickets directly. Reception confirms the booked
appointment, and the patient queue API exposes the ticket only after that confirmation. The
allocator uses the appointment's scheduled date and leaves commit/rollback to its caller. Estimated
wait time uses the service duration multiplied by confirmed tickets ahead.

The allocator accepts either the service-scoped or legacy doctor-scoped appointment shape:

```js
// Service queue
await issueQueueTicket(client, {
  appointment_id: appointment.appointment_id,
  service_id: appointment.service_id,
});

// Legacy doctor-scoped queue shape
await issueQueueTicket(client, {
  appointmentId: appointment.appointment_id,
  doctorId: appointment.doctor_id,
});
```

Member 4 should use the exported `validateQueueStatusTransition(currentStatus, nextStatus)`
before call-next or completion updates. Allowed transitions are:

```text
WAITING -> CALLED -> COMPLETED
```

Call Next and Complete remain Member 4 operations. Member 3 does not expose patient POST endpoints
for ticket creation, calling or completion.

For a separate UI-only patient ticket preview, open `/my-queue-demo.html`. Use
`?status=CALLED` or `?status=COMPLETED` to preview those states. The demo uses separate demo HTML
and JavaScript files and never calls `/api/queue/me` or changes the database. Staff check-in and
queue calling remain outside Member 3 and belong to Member 4. The live page is
`/my-queue.html`.

### Somethings (CRUD)

| Method   | Endpoint          | Description        | Status Codes |
| -------- | ----------------- | ------------------ | ------------ |
| `POST`   | `/somethings`     | Create a something | 201          |
| `GET`    | `/somethings`     | Get all somethings | 200          |
| `PUT`    | `/somethings/:id` | Update a something | 200, 404     |
| `DELETE` | `/somethings/:id` | Delete a something | 200, 404     |

### Persons (read-only)

| Method | Endpoint   | Description     | Status Codes |
| ------ | ---------- | --------------- | ------------ |
| `GET`  | `/persons` | Get all persons | 200          |

---

## Member 3 - Patient Queue Tracking

Member 3 owns **F05 Patient Queue Status** and **F06 Digital Queue Ticket Generation**:
patient queue-tracking pages, queue read logic, queue counters and queue tickets, and the reusable
ticket-allocation helper.

### Implemented files

| Area       | Files                                                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages      | `src/public/my-queue.html`, `src/public/my-queue.css`, `src/public/my-queue.js`, `src/public/queue-check-in.html`, `src/public/queue-check-in.css` |
| API        | `src/routers/Queue.router.js`                                                                                                                      |
| Data logic | `src/models/Queue.model.js`                                                                                                                        |
| Database   | `queue_counters` and `queue_tickets` in `schema.sql`                                                                                               |
| Tests      | `__tests__/unit/Queue.model.test.js`, `__tests__/unit/Queue.router.test.js`                                                                        |

### Patient queue behaviour

- `GET /api/queue/me` returns only the authenticated patient's current-day ticket.
- Ticket numbers restart per service and per local Singapore date.
- The patient page shows the service, queue number, status, currently called number, tickets
  ahead and a wait estimate based on the service duration.
- Booking reserves one ticket through the reusable `issueQueueTicket(client, appointment)` helper
  inside the appointment transaction. The helper does not commit or close the transaction.
- Reception confirms check-in before the ticket appears in the patient's My Queue page.
- A patient without a confirmed ticket sees an explanation to check in with reception.
- Repeated bookings/check-in retries do not duplicate an appointment ticket; concurrent allocations
  use an atomic counter.

### Demo-only preview

The demo URLs do not call the queue API, use real login data or change PostgreSQL records:

- Ticket preview: `http://localhost:3000/my-queue-demo.html`
- Currently Called preview: `http://localhost:3000/my-queue-demo.html?status=CALLED`
- Complete preview: `http://localhost:3000/my-queue-demo.html?status=COMPLETED`

The demo only previews ticket status. It does not provide staff check-in or queue calling. The
live page `/my-queue.html` uses the live queue API and does not include demo-page JavaScript.

### Local authenticated queue demo

The queue demo uses a separate PostgreSQL database and keeps authentication enabled. It is
restricted to `localhost` and the database name `qnext_ticket_demo`; it does not reset the
development database.

1. Create an empty local PostgreSQL database named `qnext_ticket_demo` (for example with
   `createdb qnext_ticket_demo`).
2. Copy `.env.dev` to `.env.queue-demo`. Point `DATABASE_URL` to that local database and set a
   private `JWT_SECRET`.
3. Run `npm run reset:queue-demo` to create the schema, demo accounts, doctors and booking
   services. No appointment or ticket is pre-created.
4. Run `npm run start:queue-demo`, then sign in through the normal login page:
   - Admin: `admin@qnext.sg` / `Admin12345` (or the value of `ADMIN_PASSWORD` in the env file)
   - Patient: `patient@qnext.sg` / `Patient123`
5. Sign in as the patient first and book an appointment from `/booking.html`. This reserves a
   ticket in the same transaction. Sign in as Admin to approve check-in from the dashboard, then
   return to the patient's `/my-queue.html` page to see the ticket. Use `/admin-queue.html` to call
   and complete it.

Run `npm run test:queue-demo` to exercise ticket allocation and the authenticated patient/admin
workflow with temporary fake records. This test does not disable authentication or reset the
database.

### Integration dependencies

- Member 2 provides appointment IDs, patient IDs, service IDs and appointment state.
- Member 4 confirms check-in and owns the call/complete operations.
- Member 5 provides authentication and the `req.user.user_id` / `req.user.role` contract.
- Member 1 provides active service records and service duration values used in the estimate.

---

## Testing.

### Test Case Design Techniques

| Technique                 | Description                                                           | Used In                |
| ------------------------- | --------------------------------------------------------------------- | ---------------------- |
| Equivalence Partitioning  | Inputs divided into valid and invalid classes, one test per partition | Unit, Integration, E2E |
| Boundary Value Analysis   | Tests at edges of input ranges (e.g. empty string, zero rows, id = 0) | Unit, Integration, E2E |
| Error Handling / Negative | Verifying correct behaviour for invalid inputs and error conditions   | Unit, Integration, E2E |

#### Unit Tests (`__tests__/unit/`)

Tests each model function in isolation with a **mocked database** (`jest.mock`).

| Technique                | Examples                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| Equivalence Partitioning | Valid input (normal string), invalid input (null name, wrong type)                           |
| Boundary Value Analysis  | Empty string (shortest valid input), id = 0, negative id, empty data object (zero fields)    |
| Error Handling           | DB constraint violations, connection timeouts, connection loss — all propagate to the caller |

#### Integration Tests (`__tests__/integration/`)

Tests API endpoints against a **real database** using Supertest.

| Technique                | Examples                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| Equivalence Partitioning | Valid creation (normal name), valid update, valid deletion, data persists after creation |
| Boundary Value Analysis  | Empty table (zero rows), non-existent id (999999)                                        |
| Error Handling           | 404 for missing resources, unknown routes return 404                                     |

#### End-to-End Tests (`e2e-tests/`)

Tests full user workflows in a **real browser** using Playwright.

| Technique                | Examples                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| Equivalence Partitioning | Add single item, add multiple items, delete specific item                                       |
| Boundary Value Analysis  | Empty name (HTML5 validation blocks submit), special characters/XSS, delete all until zero rows |
| Error Handling           | Verify other rows unaffected after deletion, input clears after submit                          |

### Software Quality Tools

| Tool           | Purpose                                | How It's Used                                               |
| -------------- | -------------------------------------- | ----------------------------------------------------------- |
| ESLint         | Static code analysis (linting)         | Catches code errors and enforces coding standards           |
| Prettier       | Code formatting                        | Ensures consistent code style across the project            |
| Jest           | Unit and integration testing framework | Runs tests with mocking, assertions, and coverage reporting |
| Supertest      | HTTP integration testing               | Sends requests to Express routes and asserts responses      |
| Playwright     | End-to-end browser testing             | Automates Chromium to test full user workflows              |
| GitHub Actions | CI/CD automation                       | Runs lint, test, report, and deployment on every push/PR    |

### Test Types

| Type        | Tool             | Location                 | What It Tests                      |
| ----------- | ---------------- | ------------------------ | ---------------------------------- |
| Unit        | Jest             | `__tests__/unit/`        | Models in isolation                |
| Integration | Jest + Supertest | `__tests__/integration/` | API endpoints with a real database |
| E2E         | Playwright       | `e2e-tests/`             | Full user workflows in a browser   |

### Coverage

- Minimum **80%** threshold for branches, functions, lines, and statements
- Coverage reports generated in `coverage-report/`

### Running Tests

```bash
# All tests
npm run test

# Individual test types
npm run test:unit
npm run test:integration
npm run test:e2e
```

---

## CI/CD Pipeline

The CI/CD pipeline runs on every push and pull request to `main`.

### Pipeline Flow

```
Push / PR to main
       │
       ├── lint       (ESLint + Prettier)
       │
       └── test       (unit + integration + E2E)
              │
              │  ── main push only ──
              │
              ├── report   (QA report + artifacts)
              │
              └── pages    (publish reports to GitHub Pages)
```

| Job      | Triggers       | Description                         |
| -------- | -------------- | ----------------------------------- |
| `lint`   | All            | ESLint + Prettier check             |
| `test`   | All            | Unit + integration + E2E            |
| `report` | Main push only | Generate reports + upload artifacts |
| `pages`  | Main push only | Deploy reports to GitHub Pages      |

### Required GitHub Secrets

Set these in **Settings → Secrets and variables → Actions**:

| Secret         | Example Value                                            |
| -------------- | -------------------------------------------------------- |
| `DATABASE_URL` | `postgresql://user:password@host/dbname?sslmode=require` |
| `APP_PORT`     | `3001`                                                   |

### GitHub Pages Setup

1. Go to **Settings → Pages**
2. Set **Source** to **GitHub Actions**
3. Reports will be available at `https://<username>.github.io/<repo>/`

---

## Reports

After running `npm run report`, the following reports are generated:

| Report                         | Description                |
| ------------------------------ | -------------------------- |
| `reports/qa-report.html`       | Combined QA report         |
| `reports/eslint-report.html`   | ESLint lint analysis       |
| `coverage-report/index.html`   | HTML code coverage report  |
| `playwright-report/index.html` | Playwright E2E test report |

On push to `main`, these reports are automatically published to GitHub Pages.

## Authentication (F12)

### Environment variables
Add to both `.env.dev` and `.env.test` (use a different secret in each):
```
JWT_SECRET=<long random string>
JWT_EXPIRES_IN=1h
```
Generate a secret: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`

### Endpoints
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/auth/signup` | – | Create a patient account. 201 created, 400 validation errors, 409 email/phone taken |
| POST | `/auth/login` | – | Body: `{ identifier, password }` (email or SG phone). Returns `{ token, user }` |
| GET | `/auth/me` | Bearer | Returns the logged-in user |

### Protecting a backend route
```js
const { requireAuth } = require('../middlewares/auth.middleware');

router.get('/my-appointments', requireAuth, async (req, res) => {
  // req.user = { id, role }
});
```
Missing, invalid or expired token → `401`. Do not build separate logins.

### Calling a protected route from a page
Load the helper before your page script:
```html
<script src="./js/auth-session.js"></script>
<script src="./js/your-page.js"></script>
```
In your script:
```js
/* global QNextAuth */
const response = await QNextAuth.authFetch('/appointments');
```
`authFetch` adds the token and redirects to login if the session has expired.

| Helper | Use |
|---|---|
| `QNextAuth.authFetch(url, options)` | `fetch` with the token attached |
| `QNextAuth.getStoredUser()` | `{ id, fullName, email, phone, role }` of the logged-in user |
| `QNextAuth.logout()` | Clears the session and returns to login |

### Roles
`PATIENT` (public sign-up), `DOCTOR`, `STAFF`, `ADMIN`. After login, users go to the page set in `ROLE_HOME` in `src/public/js/auth-session.js`. Update it when your dashboard is ready.

### Pages
`/signup.html`, `/login.html`, `/dashboard.html` (temporary landing page after login)

## Authentication (F12)

### Environment variables
Add to both `.env.dev` and `.env.test` (use a different secret in each):
```
JWT_SECRET=<long random string>
JWT_EXPIRES_IN=1h
```
Generate a secret: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`

### Seeded admin account
`npm run migration:reset` creates `admin@qnext.sg` / `Admin12345` (override with `ADMIN_PASSWORD` in `.env`).

### Endpoints
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | – | Create a patient account and log in. 201, 400 validation errors, 409 email/phone taken |
| POST | `/api/auth/login` | – | Body: `{ identifier, password }` (email or SG phone). 401 invalid, 423 locked after 5 failures |
| POST | `/api/auth/logout` | – | Clears the session cookie |
| GET | `/api/auth/me` | Session | Returns the logged-in user |
| GET | `/api/auth/users` | ADMIN | Lists all users |

### Session
Login and register set an httpOnly, SameSite=Strict cookie named `qnext_session` (Secure when `NODE_ENV=production`). `Authorization: Bearer <token>` is also accepted for Postman and tests.

### Protecting a backend route
```js
const { requireAuth, requireRole } = require('../middlewares/auth.middleware');

router.get('/api/patients/me', requireAuth, handler);
router.get('/api/admin/...', requireAuth, requireRole('ADMIN'), handler);
```
`req.user = { id, role }`. Missing, invalid or expired session → 401. Wrong role → 403.

### Protecting a page
```html
<script src="./js/auth-session.js"></script>
<script src="./js/your-page.js"></script>
```
```js
/* global QNextAuth */
QNextAuth.guardPage(['PATIENT']);
const response = await QNextAuth.authFetch('/api/patients/me');
```

| Helper | Use |
|---|---|
| `QNextAuth.guardPage(roles)` | Redirects to login if not logged in, or to the user's home page if the role is not allowed |
| `QNextAuth.authFetch(url, options)` | `fetch` that redirects to login on 401 |
| `QNextAuth.getStoredUser()` | `{ id, fullName, email, phone, role, ... }` of the logged-in user |
| `QNextAuth.logout()` | Ends the session and returns to login |

### Roles
`PATIENT` (public sign-up) and `ADMIN` (seed only). After login, users go to the page set in `ROLE_HOME` in `src/public/js/auth-session.js`.
