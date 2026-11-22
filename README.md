# QNext sample API prototype

A small account overview and patient check-in prototype. Database mode reads fictional bookings and saves check-ins to a local PostgreSQL demo database.

## Open it

Use Node.js 22 or newer. Install the dependencies and start the local database demo.

```sh
npm ci
npm run start:db
```

Open [the demo](http://localhost:4173/index.html). The server binds to `127.0.0.1` only. Use `PORT` to choose another port. `GET /api/appointments` reads today's booked and checked-in visits in Singapore time from an in-memory PostgreSQL database (PGlite). On startup it creates demo tables and seeds three fictional bookings. The tables follow the column names from the booking and clinic branches. The database is recreated on restart.

In database mode, `POST /api/appointments/:id/check-in` marks the visit checked in and creates its waiting ticket in one transaction. Repeating a check-in returns the original ticket. Queue numbers are assigned per service and date. **Refresh appointments** reloads saved check-ins without clearing them. This data survives page reloads and resets when the demo server restarts.

To use the original fixture-only mode, run `npm start` instead. In that mode the browser simulates check-in, and **Reset demo data** clears the simulation.

Opening the HTML directly or using a static-only server will not load appointments. The page shows a retry message when the API is unavailable.

```sh
npm test
```

The tests cover the fixture API, public assets, SQL reads, and database check-in, including duplicate requests and queue numbering by service.

## What works

- Overview and sample admin profile.
- Totals for today's appointments, awaiting check-in and checked in, updated as demo check-ins happen.
- Appointment search by patient name or appointment ID, with doctor, service and check-in status filters.
- Check-in with a status badge and queue number.
- Refresh or reset depending on the data mode, plus loading and retry states.
- Responsive desktop table and mobile appointment cards.

All accounts and appointments are fictional examples. Shared authentication, the team database and showing saved tickets in the patient app are future integration steps.

The earlier frontend-only checkpoint remains at commit `0bc01c7`.
