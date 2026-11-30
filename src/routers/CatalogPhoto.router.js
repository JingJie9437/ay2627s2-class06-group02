const express = require('express');
const pool = require('../models/db');
const { requireAuth, requireRole } = require('../middlewares/auth.middleware');
const { parseDatabaseId } = require('../validators/databaseInteger.validator');
const { validateProfilePhoto } = require('../validators/profilePhoto.validator');
const router = express.Router();
router.use(requireAuth, requireRole('ADMIN', 'PATIENT'));
// SQL identifiers come only from this fixed allowlist.
router.param('kind', (req, res, next, kind) => {
  const types = {
    services: ['services', 'service_photos', 'service_id'],
    doctors: ['doctors', 'doctor_photos', 'doctor_id'],
  };
  if (!Object.hasOwn(types, kind)) return res.status(404).json({ error: 'Unknown photo type.' });
  req.photoType = types[kind];
  return next();
});
router.param('id', (req, res, next, value) => {
  req.photoId = parseDatabaseId(value);
  if (!req.photoId) return res.status(400).json({ error: 'Invalid record ID.' });
  return next();
});
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.get('/:kind/:id', async (req, res, next) => {
  const [parent, table, key] = req.photoType;
  try {
    const { rows } = await pool.query(
      `SELECT p.image_data, p.content_type FROM ${table} p JOIN ${parent} c USING (${key}) WHERE p.${key}=$1 AND ($2::boolean OR c.is_active)`,
      [req.photoId, req.user.role === 'ADMIN'],
    );
    if (!rows.length) return res.status(204).end();
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    return res.type(rows[0].content_type).send(rows[0].image_data);
  } catch (error) {
    return next(error);
  }
});
const raw = express.raw({ type: ['image/png', 'image/jpeg'], limit: '512kb' });
router.put(
  '/:kind/:id',
  requireRole('ADMIN'),
  (req, res, next) => {
    raw(req, res, (error) =>
      error
        ? res
            .status(error.status || 400)
            .json({ error: 'Choose a JPG or PNG photo no larger than 512 KB after preparation.' })
        : next(),
    );
  },
  async (req, res, next) => {
    const type = req.get('Content-Type')?.split(';')[0].toLowerCase();
    const invalid = validateProfilePhoto(req.body, type);
    if (invalid) return res.status(400).json({ error: invalid });
    const [parent, table, key] = req.photoType;
    try {
      const result = await pool.query(
        `INSERT INTO ${table} (${key}, image_data, content_type) SELECT ${key}, $2, $3 FROM ${parent} WHERE ${key}=$1 ON CONFLICT (${key}) DO UPDATE SET image_data=EXCLUDED.image_data, content_type=EXCLUDED.content_type RETURNING ${key}`,
        [req.photoId, req.body, type],
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Record not found.' });
      return res.json({ message: 'Photo saved.' });
    } catch (error) {
      if (error.code === '23503')
        return res.status(404).json({ error: 'Record no longer exists.' });
      return next(error);
    }
  },
);
router.delete('/:kind/:id', requireRole('ADMIN'), async (req, res, next) => {
  const [, table, key] = req.photoType;
  try {
    await pool.query(`DELETE FROM ${table} WHERE ${key}=$1`, [req.photoId]);
    return res.json({ message: 'Photo removed.' });
  } catch (error) {
    return next(error);
  }
});
module.exports = router;
