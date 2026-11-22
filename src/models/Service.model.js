
const pool = require('./db');

// Get all services for the Admin Services page.
async function getAllServices() {
  const { rows } = await pool.query(
    'SELECT * FROM services ORDER BY service_id'
  );
  return rows;
}

// Get active services for the Patient Booking page.
async function getActiveServices() {
  const { rows } = await pool.query(
    'SELECT * FROM services WHERE is_active = TRUE ORDER BY name'
  );
  return rows;
}

// Add a new clinic service.
async function createService(name, description, durationMinutes) {
  const { rows } = await pool.query(
    `INSERT INTO services (name, description, duration_minutes)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [name, description, durationMinutes]
  );

  return rows[0];
}

// Edit an existing service.
async function updateService(id, name, description, durationMinutes) {
  const { rows } = await pool.query(
    `UPDATE services
     SET name = $1,
         description = $2,
         duration_minutes = $3
     WHERE service_id = $4
     RETURNING *`,
    [name, description, durationMinutes, id]
  );

  return rows[0];
}

// Deactivate a service without deleting its record.
async function deactivateService(id) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Find and lock the service being changed.
    const serviceResult = await client.query(
      'SELECT * FROM services WHERE service_id = $1 FOR UPDATE',
      [id]
    );

    if (serviceResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    // Check that the appointments table exists.
    const tableResult = await client.query(
      "SELECT to_regclass('public.appointments') AS table_name"
    );

    if (!tableResult.rows[0].table_name) {
      const error = new Error(
        'Cannot deactivate service until appointment data is available.'
      );
      error.status = 503;
      throw error;
    }

    // Check for future bookings that would be affected.
    const bookingResult = await client.query(
      `SELECT 1
      FROM appointments
      WHERE service_id = $1
        AND (appointment_date + appointment_time)
            > (NOW() AT TIME ZONE 'Asia/Singapore')
        AND status = 'BOOKED'
      LIMIT 1`,
      [id]
    );

    if (bookingResult.rows.length > 0) {
      const error = new Error(
        'Cannot deactivate a service with upcoming appointments.'
      );
      error.status = 409;
      throw error;
    }

    // Deactivate without deleting the service record.
    const result = await client.query(
      `UPDATE services
       SET is_active = FALSE
       WHERE service_id = $1
       RETURNING *`,
      [id]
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

module.exports = {
  getAllServices,
  getActiveServices,
  createService,
  updateService,
  deactivateService
};

//$1 $2 $3 instead of true to prevent sql injection
