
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
  const { rows } = await pool.query(
    `UPDATE services
     SET is_active = FALSE
     WHERE service_id = $1
     RETURNING *`,
    [id]
  );

  return rows[0];
}

module.exports = {
  getAllServices,
  getActiveServices,
  createService,
  updateService,
  deactivateService
};

//$1 $2 $3 instead of true to prevent sql injection
