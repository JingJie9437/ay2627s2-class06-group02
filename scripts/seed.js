const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const persons = [
  { email: 'alice@example.com', name: 'Alice' },
  { email: 'bob@example.com', name: 'Bob' },
  { email: 'carol@example.com', name: 'Carol' },
  { email: 'dave@example.com', name: 'Dave' },
  { email: 'eve@example.com', name: 'Eve' },
  { email: 'frank@example.com', name: 'Frank' },
  { email: 'grace@example.com', name: 'Grace' },
  { email: 'heidi@example.com', name: 'Heidi' },
  { email: 'ivan@example.com', name: 'Ivan' },
  { email: 'judy@example.com', name: 'Judy' },
  { email: 'mallory@example.com', name: 'Mallory' },
  { email: 'oscar@example.com', name: 'Oscar' },
  { email: 'peggy@example.com', name: 'Peggy' },
  { email: 'trent@example.com', name: 'Trent' },
  { email: 'victor@example.com', name: 'Victor' },
  { email: 'walter@example.com', name: 'Walter' },
  { email: 'xavier@example.com', name: 'Xavier' },
  { email: 'yvonne@example.com', name: 'Yvonne' },
  { email: 'zara@example.com', name: 'Zara' },
  { email: 'leo@example.com', name: 'Leo' },
];

const somethings = [{ name: 'Seed 1' }, { name: 'Seed 2' }];

async function seed() {
  console.log('Seeding data...');

  // Insert persons (batch)
  if (persons.length > 0) {
    const personPlaceholders = persons.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`);
    const personValues = persons.flatMap((p) => [p.email, p.name]);
    await pool.query(
      `INSERT INTO "Person" ("email", "name") VALUES ${personPlaceholders.join(', ')}`,
      personValues,
    );
  }
  console.log(`Inserted ${persons.length} persons.`);

  // Insert somethings (batch)
  if (somethings.length > 0) {
    const somethingPlaceholders = somethings.map((_, i) => `($${i + 1})`);
    const somethingValues = somethings.map((s) => s.name);
    await pool.query(
      `INSERT INTO "Something" ("name") VALUES ${somethingPlaceholders.join(', ')}`,
      somethingValues,
    );
  }
  console.log(`Inserted ${somethings.length} somethings.`);

  const adminPasswordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin12345', 10);
  await pool.query(
    `INSERT INTO users (full_name, email, phone, password_hash, role)
     VALUES ($1, $2, $3, $4, 'ADMIN')`,
    ['Clinic Admin', 'admin@qnext.sg', '80000001', adminPasswordHash],
  );
  console.log('Inserted 1 admin account.');

  const patientPasswordHash = await bcrypt.hash('Patient123', 10);
  await pool.query(
    `INSERT INTO users (full_name, email, phone, password_hash)
     VALUES ($1, $2, $3, $4)`,
    ['Demo Patient', 'patient@qnext.sg', '80000002', patientPasswordHash],
  );

  const demoServices = [
    { name: 'General Consultation', duration: 15 },
    { name: 'Health Screening', duration: 30 },
    { name: 'Vaccination', duration: 15 },
  ];
  const demoServiceIds = [];
  for (const service of demoServices) {
    const {
      rows: [insertedService],
    } = await pool.query(
      `INSERT INTO services (name, description, duration_minutes)
       VALUES ($1, 'Queue demo service', $2)
       ON CONFLICT (name) DO UPDATE
         SET description = EXCLUDED.description,
             duration_minutes = EXCLUDED.duration_minutes,
             is_active = TRUE
       RETURNING service_id`,
      [service.name, service.duration],
    );
    demoServiceIds.push(insertedService.service_id);
  }

  const demoDoctors = [
    { name: 'Dr. Sarah Lim', specialisation: 'General Practice' },
    { name: 'Dr. Daniel Tan', specialisation: 'Family Medicine' },
  ];
  const demoDoctorIds = [];
  for (const doctor of demoDoctors) {
    const existingDoctor = await pool.query(
      `SELECT doctor_id FROM doctors
       WHERE name = $1 AND specialisation = $2
       ORDER BY doctor_id LIMIT 1`,
      [doctor.name, doctor.specialisation],
    );
    if (existingDoctor.rows[0]) {
      const doctorId = existingDoctor.rows[0].doctor_id;
      await pool.query('UPDATE doctors SET is_active = TRUE WHERE doctor_id = $1', [doctorId]);
      demoDoctorIds.push(doctorId);
      continue;
    }

    const {
      rows: [insertedDoctor],
    } = await pool.query(
      `INSERT INTO doctors (name, specialisation)
       VALUES ($1, $2)
       RETURNING doctor_id`,
      [doctor.name, doctor.specialisation],
    );
    demoDoctorIds.push(insertedDoctor.doctor_id);
  }
  for (const doctorId of demoDoctorIds) {
    for (const serviceId of demoServiceIds) {
      await pool.query(
        `INSERT INTO doctor_services (doctor_id, service_id)
         VALUES ($1, $2)
         ON CONFLICT (doctor_id, service_id) DO NOTHING`,
        [doctorId, serviceId],
      );
    }
  }

  console.log(
    'Demo patient/admin accounts and booking services are ready; no appointment is pre-created.',
  );
  console.log('Demo logins: admin@qnext.sg / Admin12345; patient@qnext.sg / Patient123.');

  console.log('Seed data inserted successfully.');
}

seed()
  .then(() => pool.end())
  .catch((err) => {
    console.error('Seeding failed:', err);
    pool.end();
    process.exit(1);
  });
