// Run through Invoke-QNextQueueRehearsal.ps1. No dotenv or stock setup hooks.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { createServer } = require('node:http');
const {
  appPort,
  database,
  dbPort,
  host,
  installPgGuard,
  validateConnection,
} = require('./queue-rehearsal-target.cjs');

const root = path.resolve(__dirname, '..');
const guardPath = require.resolve('./queue-rehearsal-target.cjs');

const expectedConstraints = {
  queue_counters: [
    'queue_counters_pkey',
    'queue_counters_service_id_fkey',
    'queue_counters_next_number_check',
  ],
  queue_tickets: [
    'queue_tickets_pkey',
    'queue_tickets_appointment_id_fkey',
    'queue_tickets_service_id_fkey',
    'queue_tickets_queue_number_check',
    'queue_tickets_status_check',
    'queue_tickets_appointment_id_key',
    'queue_tickets_service_date_number_key',
  ],
  notifications: [
    'notifications_pkey',
    'notifications_user_id_fkey',
    'notifications_type_check',
    'notifications_user_event_key',
  ],
  notification_preferences: [
    'notification_preferences_pkey',
    'notification_preferences_user_id_fkey',
  ],
  Something: ['Something_pkey'],
  Person: ['Person_pkey'],
  services: ['services_pkey', 'services_name_key', 'services_duration_minutes_check'],
  doctors: ['doctors_pkey', 'doctors_gender_check'],
  doctor_services: [
    'doctor_services_pkey',
    'doctor_services_doctor_id_fkey',
    'doctor_services_service_id_fkey',
  ],
  doctor_schedules: [
    'doctor_schedules_pkey',
    'doctor_schedules_doctor_id_fkey',
    'valid_schedule_time',
  ],
  users: [
    'users_pkey',
    'users_email_key',
    'users_phone_key',
    'users_email_lowercase',
    'users_phone_sg',
    'users_role_check',
    'users_status_check',
  ],
  patient_profile_photos: [
    'patient_profile_photos_pkey',
    'patient_profile_photos_user_id_fkey',
    'patient_profile_photos_image_data_check',
    'patient_profile_photos_content_type_check',
  ],
  appointments: [
    'appointments_pkey',
    'appointments_user_id_fkey',
    'appointments_doctor_id_fkey',
    'appointments_service_id_fkey',
    'appointments_duration_minutes_check',
    'appointments_status_check',
    'appointments_active_duration_check',
  ],
};
const expectedIndexes = [
  'notifications_user_created_idx',
  'Person_email_key',
  'appointments_active_doctor_slot_unique',
  'appointments_patient_history',
  'appointments_doctor_interval',
  'appointments_patient_start',
];

async function verify(connectionString) {
  const { Client } = require(path.join(root, 'node_modules', 'pg'));
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const {
      rows: [identity],
    } = await client.query(
      `SELECT current_database() = $1
         AND inet_server_addr() = $2::inet
         AND inet_server_port() = $3::integer
         AND current_setting('server_version_num')::integer / 10000 = 18
         AND current_schema() = 'public' AS matches`,
      [database, host, dbPort],
    );
    if (!identity.matches) throw new Error('Target mismatch');

    const { rows: tables } = await client.query(
      `SELECT relname AS name FROM pg_catalog.pg_class
       WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname`,
    );
    if (
      tables.length !== Object.keys(expectedConstraints).length ||
      tables.some(({ name }) => !Object.hasOwn(expectedConstraints, name))
    ) {
      throw new Error('Unexpected tables');
    }

    const { rows: constraints } = await client.query(
      `SELECT r.relname AS table_name, c.conname AS name, c.convalidated AS validated,
              pg_catalog.pg_get_constraintdef(c.oid) AS definition
       FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class r ON r.oid = c.conrelid
       WHERE r.relnamespace = 'public'::regnamespace`,
    );
    for (const [table, names] of Object.entries(expectedConstraints)) {
      if (
        !names.every((name) =>
          constraints.some(
            (constraint) =>
              constraint.table_name === table && constraint.name === name && constraint.validated,
          ),
        )
      )
        throw new Error('Missing or unvalidated constraints');
    }
    const queueContract = [
      ['queue_counters_pkey', /^PRIMARY KEY \(service_id, queue_date\)$/],
      [
        'queue_counters_service_id_fkey',
        /REFERENCES (?:public\.)?services\(service_id\) ON DELETE CASCADE$/,
      ],
      ['queue_tickets_appointment_id_key', /^UNIQUE \(appointment_id\)$/],
      [
        'queue_tickets_service_date_number_key',
        /^UNIQUE \(service_id, queue_date, queue_number\)$/,
      ],
      [
        'queue_tickets_appointment_id_fkey',
        /REFERENCES (?:public\.)?appointments\(appointment_id\) ON DELETE CASCADE$/,
      ],
      ['queue_tickets_service_id_fkey', /REFERENCES (?:public\.)?services\(service_id\)$/],
    ];
    for (const [name, expected] of queueContract) {
      if (
        !constraints.some(
          (constraint) => constraint.name === name && expected.test(constraint.definition),
        )
      ) {
        throw new Error('Unexpected queue constraint definition');
      }
    }
    const roles = constraints.find(
      ({ table_name, name }) => table_name === 'users' && name === 'users_role_check',
    );
    if (
      [...roles.definition.matchAll(/'([A-Z_]+)'/g)]
        .map((match) => match[1])
        .sort()
        .join() !== 'ADMIN,PATIENT'
    )
      throw new Error('Unexpected roles');

    const { rows: timestamps } = await client.query(
      `SELECT column_name, is_generated, generation_expression FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'appointments'
         AND column_name IN ('starts_at', 'ends_at')`,
    );
    if (
      timestamps.length !== 2 ||
      timestamps.some(
        (column) =>
          column.is_generated !== 'ALWAYS' ||
          !column.generation_expression.includes('Asia/Singapore') ||
          (column.column_name === 'ends_at' &&
            !column.generation_expression.includes('duration_minutes')),
      )
    )
      throw new Error('Unexpected generated appointment timestamps');

    const { rows: indexes } = await client.query(
      `SELECT r.relname AS name, i.indisunique AS is_unique, i.indisvalid AS valid,
              pg_catalog.pg_get_expr(i.indpred, i.indrelid) AS predicate
       FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class r ON r.oid = i.indexrelid
       WHERE r.relnamespace = 'public'::regnamespace`,
    );
    if (
      !expectedIndexes.every((name) => indexes.some((index) => index.name === name && index.valid))
    ) {
      throw new Error('Missing or invalid indexes');
    }
    const slot = indexes.find(({ name }) => name === 'appointments_active_doctor_slot_unique');
    if (
      !slot.is_unique ||
      !slot.predicate?.includes("'BOOKED'") ||
      !slot.predicate.includes("'CHECKED_IN'")
    ) {
      throw new Error('Unexpected active booking index');
    }
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
}

function clearConnectionEnvironment() {
  for (const key of Object.keys(process.env)) {
    if (
      /^(PG|DOTENV|NODE_PG_|NODE_OPTIONS$|NODE_PATH$|DATABASE_URL$|JWT_SECRET$|JWT_EXPIRES_IN$|QNEXT_QUEUE_)/i.test(
        key,
      )
    ) {
      delete process.env[key];
    }
  }
  process.env.PGOPTIONS = '-c search_path=public';
}

async function startServer(addresses) {
  installPgGuard();
  const reportError = console.error;
  const servers = [];
  console.error = () => reportError('QNext reported an application error.');
  const app = require('../src/app');
  const pool = require('../src/models/db');
  let stop;
  try {
    for (const address of addresses) {
      const server = createServer(app);
      servers.push(server);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(appPort, address, resolve);
      }).catch((error) => {
        if (error.code === 'EADDRINUSE') throw new Error('Port 3002 is already in use.');
        throw new Error('Could not bind the queue rehearsal server on port 3002.');
      });
    }
    console.log(
      'Queue rehearsal is running at http://localhost:3002/login.html. Press Ctrl+C to stop.',
    );
    await new Promise((resolve) => {
      stop = resolve;
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
  } finally {
    if (stop) {
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
    }
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    await pool.end();
    console.error = reportError;
  }
}

function runTests(mode, connectionString, jwtSecret) {
  const jestConfig = {
    rootDir: root,
    testMatch: ['**/__tests__/integration/**/*.test.js'],
    setupFiles: [guardPath],
  };
  const args =
    mode === 'integration'
      ? ['node_modules/jest/bin/jest.js', '--config', JSON.stringify(jestConfig), '--runInBand']
      : [
          'node_modules/@playwright/test/cli.js',
          'test',
          '--config',
          'configs/playwright.queue-rehearsal.config.cjs',
        ];
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      JWT_SECRET: jwtSecret,
      JWT_EXPIRES_IN: '1h',
      NODE_ENV: 'test',
      NODE_OPTIONS: `--require "${guardPath.replaceAll('\\', '/')}"`,
      PORT: String(appPort),
      QNEXT_QUEUE_GUARD: '1',
      QNEXT_QUEUE_MODE: mode,
    },
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  const url = new URL(connectionString);
  const privateValues = [
    connectionString,
    jwtSecret,
    url.password,
    decodeURIComponent(url.password),
    url.username,
    decodeURIComponent(url.username),
  ].sort((left, right) => right.length - left.length);
  for (const [stream, output] of [
    [process.stdout, result.stdout],
    [process.stderr, result.stderr],
  ]) {
    if (!output) continue;
    stream.write(
      privateValues.reduce((text, value) => text.replaceAll(value, '[redacted]'), output),
    );
  }
  if (result.error) console.error('Could not complete the guarded test command.');
  process.exitCode = result.status ?? 1;
}

async function main() {
  const mode = process.argv[2];
  const isBrowserServer =
    mode === 'browser-server' &&
    process.env.QNEXT_QUEUE_MODE === 'e2e' &&
    process.env.QNEXT_QUEUE_GUARD === '1';
  if (
    process.argv.length !== 3 ||
    (!isBrowserServer && !['verify', 'integration', 'e2e', 'serve'].includes(mode))
  ) {
    throw new Error('Choose exactly one mode: Verify, Integration, E2E, or Serve.');
  }
  const connectionString = validateConnection(
    isBrowserServer ? process.env.DATABASE_URL : process.env.QNEXT_QUEUE_DATABASE_URL,
  );
  const jwtSecret = isBrowserServer ? process.env.JWT_SECRET : randomBytes(32).toString('hex');
  if (!/^[a-f0-9]{64}$/.test(jwtSecret))
    throw new Error('Missing rehearsal session configuration.');
  clearConnectionEnvironment();
  try {
    await verify(connectionString);
  } catch {
    // Server and driver diagnostics can contain connection details.
    throw new Error(
      'Read-only rehearsal verification failed. Check the target, login and schema in pgAdmin.',
    );
  }
  console.log('Verified PostgreSQL 18 on port 5433 and the 13-table queue rehearsal schema.');
  if (mode === 'verify') return;
  if (mode === 'serve' || isBrowserServer) {
    process.env.DATABASE_URL = connectionString;
    process.env.JWT_SECRET = jwtSecret;
    process.env.JWT_EXPIRES_IN = '1h';
    process.env.NODE_ENV = isBrowserServer ? 'test' : 'development';
    await startServer(isBrowserServer ? [host] : [host, '::1']);
    return;
  }
  runTests(mode, connectionString, jwtSecret);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
