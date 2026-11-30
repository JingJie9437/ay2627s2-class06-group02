const { Pool } = require('pg');
const { createFixtureHelpers } = require('../../__tests__/helpers/qnext.fixtures');

function createBrowserDbFixtures() {
  // Playwright can reuse a worker across specs. Each spec owns the pool it closes.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { createFixture, resetFixture, removeFixture } = createFixtureHelpers(pool);

  async function closeFixture(fixture) {
    try {
      await removeFixture(fixture);
    } finally {
      await pool.end();
    }
  }

  return { pool, createFixture, resetFixture, removeFixture, closeFixture };
}

module.exports = { createBrowserDbFixtures };
