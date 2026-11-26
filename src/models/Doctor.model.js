const pool = require('./db');

// Get all doctors for the Admin Doctor Management page.
async function getAllDoctors() {
  const { rows } = await pool.query('SELECT * FROM doctors ORDER BY doctor_id');

  return rows;
}

// Get active doctors.
async function getActiveDoctors() {
  const { rows } = await pool.query(
    `SELECT * FROM doctors
     WHERE is_active = TRUE
     ORDER BY name`,
  );

  return rows;
}

// Add a new doctor.
async function createDoctor(name, specialisation, gender = null) {
  const { rows } = await pool.query(
    `INSERT INTO doctors (name, specialisation, gender)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [name, specialisation, gender],
  );

  return rows[0];
}

// Get active doctors assigned to a specific active service.
async function getDoctorsByService(serviceId) {
  const { rows } = await pool.query(
    `SELECT d.*
     FROM doctors d
     JOIN doctor_services ds
       ON d.doctor_id = ds.doctor_id
     JOIN services s
       ON ds.service_id = s.service_id
     WHERE ds.service_id = $1
       AND d.is_active = TRUE
       AND s.is_active = TRUE
     ORDER BY d.name`,
    [serviceId],
  );

  return rows;
}

// Edit an existing doctor's profile.
async function updateDoctor(id, name, specialisation, gender) {
  const { rows } = await pool.query(
    `UPDATE doctors
     SET name = $1,
         specialisation = $2,
         gender = CASE WHEN $5::boolean THEN $4::varchar ELSE gender END
     WHERE doctor_id = $3
     RETURNING *`,
    [name, specialisation, id, gender ?? null, gender !== undefined],
  );

  return rows[0];
}

async function deactivateDoctor(id) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Find and lock the doctor record.
    const doctorResult = await client.query(
      'SELECT * FROM doctors WHERE doctor_id = $1 FOR UPDATE',
      [id],
    );

    if (doctorResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const doctor = doctorResult.rows[0];

    // An inactive doctor does not need to be deactivated again.
    if (!doctor.is_active) {
      await client.query('COMMIT');
      return doctor;
    }

    // Do not deactivate unless appointment data is available.
    const tableResult = await client.query(
      "SELECT to_regclass('public.appointments') AS table_name",
    );

    if (!tableResult.rows[0].table_name) {
      const error = new Error('Cannot deactivate doctor until appointment data is available.');
      error.status = 503;
      throw error;
    }

    // Check whether the doctor has upcoming appointments.
    const bookingResult = await client.query(
      `SELECT 1
      FROM appointments
      WHERE doctor_id = $1
        AND status IN ('BOOKED', 'CHECKED_IN')
        AND (starts_at > clock_timestamp() OR ends_at > clock_timestamp()
             OR status = 'CHECKED_IN')
      LIMIT 1`,
      [id],
    );

    if (bookingResult.rows.length > 0) {
      const error = new Error('Cannot deactivate a doctor with upcoming appointments.');
      error.status = 409;
      throw error;
    }

    // Deactivate without deleting the doctor record.
    const result = await client.query(
      `UPDATE doctors
       SET is_active = FALSE
       WHERE doctor_id = $1
       RETURNING *`,
      [id],
    );

    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Permanently remove only doctors without appointment history.
async function deleteDoctor(id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Booking and schedule writers lock the same doctor before making changes.
    const doctor = (
      await client.query('SELECT * FROM doctors WHERE doctor_id = $1 FOR UPDATE', [id])
    ).rows[0];
    if (!doctor) {
      await client.query('ROLLBACK');
      return null;
    }
    const table = await client.query("SELECT to_regclass('public.appointments') AS table_name");
    if (!table.rows[0].table_name) {
      const error = new Error('Cannot delete a doctor until appointment data is available.');
      error.status = 503;
      throw error;
    }
    const appointments = await client.query(
      'SELECT 1 FROM appointments WHERE doctor_id = $1 LIMIT 1',
      [id],
    );
    if (appointments.rows.length) {
      const error = new Error(
        'This doctor has appointment history and cannot be deleted. Deactivate the doctor instead.',
      );
      error.status = 409;
      throw error;
    }
    await client.query('DELETE FROM doctor_schedules WHERE doctor_id = $1', [id]);
    await client.query('DELETE FROM doctor_services WHERE doctor_id = $1', [id]);
    await client.query('DELETE FROM doctors WHERE doctor_id = $1', [id]);
    await client.query('COMMIT');
    return doctor;
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23503') {
      const conflict = new Error(
        'This doctor is linked to other records and cannot be deleted. Deactivate the doctor instead.',
      );
      conflict.status = 409;
      throw conflict;
    }
    throw error;
  } finally {
    client.release();
  }
}

// Get the services assigned to a doctor.
async function getDoctorServices(doctorId) {
  const { rows } = await pool.query(
    `SELECT s.service_id, s.name, s.description,
            s.duration_minutes, s.is_active
     FROM doctor_services ds
     JOIN services s ON ds.service_id = s.service_id
     WHERE ds.doctor_id = $1
     ORDER BY s.name`,
    [doctorId],
  );

  return rows;
}

// Assign an active doctor to an active clinic service.
async function assignDoctorToService(doctorId, serviceId) {
  const { rows } = await pool.query(
    `INSERT INTO doctor_services (doctor_id, service_id)
     SELECT d.doctor_id, s.service_id
     FROM doctors d
     CROSS JOIN services s
     WHERE d.doctor_id = $1
       AND d.is_active = TRUE
       AND s.service_id = $2
       AND s.is_active = TRUE
     FOR KEY SHARE OF d, s
     ON CONFLICT (doctor_id, service_id) DO NOTHING
     RETURNING *`,
    [doctorId, serviceId],
  );

  return rows[0] || null;
}

module.exports = {
  getAllDoctors,
  getActiveDoctors,
  getDoctorsByService,
  createDoctor,
  updateDoctor,
  deactivateDoctor,
  deleteDoctor,
  getDoctorServices,
  assignDoctorToService,
};
