const request = require('supertest');
const app = require('../../src/app');
const { pool, PASSWORD, createFixture, removeFixture } = require('../helpers/qnext.fixtures');
const { createPhotoPng } = require('../helpers/profilePhoto.fixture');
let fixture, admin, patient;
const photo = createPhotoPng();
beforeAll(async () => {
  fixture = await createFixture();
  admin = request.agent(app);
  patient = request.agent(app);
  for (const [agent, user] of [
    [admin, fixture.users[2]],
    [patient, fixture.users[0]],
  ])
    expect(
      (await agent.post('/api/auth/login').send({ identifier: user.email, password: PASSWORD }))
        .status,
    ).toBe(200);
});
afterAll(async () => {
  await removeFixture(fixture);
  await pool.end();
});
for (const kind of ['services', 'doctors']) {
  const id = () => (kind === 'services' ? fixture.service : fixture.doctors[0]);
  const uri = () => '/api/catalog-photos/' + kind + '/' + id();
  const upload = (agent, bytes = photo, type = 'image/png') =>
    agent.put(uri()).set('Content-Type', type).send(bytes);
  test(
    kind + ': admin uploads/replaces, patient reads and admin removes persistent image',
    async () => {
      expect((await patient.get(uri())).status).toBe(204);
      expect((await upload(admin)).status).toBe(200);
      const read = await patient.get(uri());
      expect(read.status).toBe(200);
      expect(read.body.equals(photo)).toBe(true);
      expect(read.headers['cache-control']).toBe('no-store');
      expect(read.headers['x-content-type-options']).toBe('nosniff');
      const replacement = createPhotoPng([80, 90, 140, 255]);
      expect((await upload(admin, replacement)).status).toBe(200);
      expect((await patient.get(uri())).body.equals(replacement)).toBe(true);
      expect((await admin.delete(uri())).status).toBe(200);
      expect((await patient.get(uri())).status).toBe(204);
    },
  );
  test(kind + ': anonymous access and patient writes are blocked', async () => {
    for (const method of ['get', 'put', 'delete'])
      expect((await request(app)[method](uri())).status).toBe(401);
    expect((await upload(patient)).status).toBe(403);
    expect((await patient.delete(uri())).status).toBe(403);
  });
  test(kind + ': invalid or oversized image never replaces valid photo', async () => {
    await upload(admin);
    expect((await upload(admin, Buffer.from('<svg/>'), 'image/svg+xml')).status).toBe(400);
    expect((await upload(admin, Buffer.from('not png'))).status).toBe(400);
    expect((await upload(admin, Buffer.alloc(524289))).status).toBe(413);
    expect((await patient.get(uri())).body.equals(photo)).toBe(true);
    await admin.delete(uri());
  });
  test(kind + ': invalid and missing IDs are rejected', async () => {
    const base = '/api/catalog-photos/' + kind + '/';
    expect(
      (
        await admin
          .put(base + '2147483647')
          .set('Content-Type', 'image/png')
          .send(photo)
      ).status,
    ).toBe(404);
    for (const value of ['0', '-1', 'abc', '2147483648'])
      expect((await admin.get(base + value)).status).toBe(400);
  });
  test(kind + ': inactive records retain admin photo but hide it from patients', async () => {
    await upload(admin);
    const table = kind === 'services' ? 'services' : 'doctors';
    const key = kind === 'services' ? 'service_id' : 'doctor_id';
    try {
      await pool.query(`UPDATE ${table} SET is_active=FALSE WHERE ${key}=$1`, [id()]);
      expect((await patient.get(uri())).status).toBe(204);
      expect((await admin.get(uri())).status).toBe(200);
    } finally {
      await pool.query(`UPDATE ${table} SET is_active=TRUE WHERE ${key}=$1`, [id()]);
      await admin.delete(uri());
    }
  });
}
test('photo kind is a fixed allowlist', async () => {
  expect((await admin.get('/api/catalog-photos/users/1')).status).toBe(404);
});
