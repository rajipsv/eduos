// Taking data out and ending an account: the full export (content and who may download it),
// closing a center (who can still sign in and what they may do), reopening, and deletion
// (by the platform owner and by the daily cron) without touching other centers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { skip, useScratchSchema, createSchema, dropSchema } from './helpers.js';

const schema = useScratchSchema();

let pool;
let handleApi;
let signAccessToken;
let createRefreshToken;
let DEMO;

const USERS = {
  owner: 'user_platform_owner_demo',
  admin: 'user_center_admin_demo',
  anita: 'user_teacher_anita_demo',
  family: 'user_family_sharma_demo',
};
const OTHER = { center: null, admin: null, name: 'Sunrise Tuition Point' };

before(async () => {
  if (skip) return;
  const { getPool } = await import('../../server/db.js');
  pool = getPool();
  await createSchema(pool, schema);
  await (await import('../../server/migrate.js')).runMigrations({ log: () => {} });
  await (await import('../../server/demo-seed.js')).seedDemo();
  ({ handleApi } = await import('../../server/router.js'));
  ({ signAccessToken } = await import('../../server/auth/jwt.js'));
  ({ createRefreshToken } = await import('../../server/auth/refresh-tokens.js'));
  ({ DEMO_IDS: DEMO } = await import('../../server/demo-accounts.js'));

  // A second center, created through normal sign-up.
  const reg = await call('POST', '/api/auth/register-center', {
    body: {
      centerName: OTHER.name,
      ownerName: 'Ravi Kumar',
      email: 'ravi@sunrise.test',
      phone: '+919812345678',
      city: 'Pune',
      password: 'Kq7#mangoTree-91',
    },
  });
  assert.equal(reg.statusCode, 200, JSON.stringify(reg.body));
  OTHER.admin = reg.body.user.id;
  OTHER.center = reg.body.session.centerId;
  USERS.otherAdmin = OTHER.admin;
  await pool.query(
    `INSERT INTO records (center_id, collection, id, data) VALUES ($1, 'students', 'stu_other_1', '{"id":"stu_other_1","name":"Other Kid"}')`,
    [OTHER.center],
  );

  // Secrets that must never appear in an export.
  await pool.query(
    `INSERT INTO center_secrets (center_id, openai_api_key_enc, whatsapp_token_enc, whatsapp_phone_id)
     VALUES ($1, 'ENC-OPENAI-SECRET-VALUE', 'ENC-WHATSAPP-SECRET-VALUE', '12345')`,
    [DEMO.center],
  );
  await pool.query(
    `INSERT INTO center_api_keys (id, center_id, name, key_prefix, key_hash)
     VALUES ('key_demo_1', $1, 'Website form', 'ts_abcd', 'APIKEY-HASH-SECRET-VALUE')`,
    [DEMO.center],
  );
  await pool.query(
    `UPDATE records SET data = data || '{"openaiApiKey":"sk-PLAINTEXT-SHOULD-NOT-EXPORT"}'::jsonb
      WHERE center_id = $1 AND collection = 'centerSettings'`,
    [DEMO.center],
  );
  await pool.query(
    `INSERT INTO auth_password_reset_tokens (id, user_id, token_hash, email, expires_at)
     VALUES ('reset_demo_1', $1, 'RESET-TOKEN-HASH-VALUE', 'anita@tutorhub.com', NOW() + INTERVAL '1 hour')`,
    [USERS.anita],
  );
  const inquiry = await call('POST', `/api/public/centers/${DEMO.center}/inquiries`, {
    body: { name: 'Meena', phone: '9876500000', message: 'Grade 9 maths?' },
    ip: '10.9.9.1',
  });
  assert.equal(inquiry.statusCode, 201, JSON.stringify(inquiry.body));
});

after(async () => {
  if (pool) await dropSchema(pool, schema);
});

async function tokenFor(who) {
  const r = await pool.query('SELECT id, role, email, center_id FROM auth_users WHERE id = $1', [USERS[who]]);
  return signAccessToken(r.rows[0], process.env.JWT_SECRET);
}

async function call(method, path, { as, token, body, headers = {}, ip = '10.0.0.9' } = {}) {
  const bearer = token || (as ? await tokenFor(as) : null);
  const req = {
    method,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), 'x-forwarded-for': ip, ...headers },
    body: body || {},
    query: {},
    socket: { remoteAddress: ip },
  };
  const res = {
    statusCode: 200,
    body: undefined,
    raw: undefined,
    headers: {},
    headersSent: false,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      this.headersSent = true;
      return this;
    },
    end(buf) {
      this.raw = buf;
      this.headersSent = true;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
    },
    getHeader(k) {
      return this.headers[k];
    },
  };
  await handleApi(req, res, path);
  return res;
}

const exportPath = (id) => `/api/centers/${id}/export`;
const login = (email, password = 'demo123') => call('POST', '/api/auth/login', { body: { email, password }, ip: '10.1.1.1' });
const centerRow = async (id) => (await pool.query('SELECT * FROM centers WHERE id = $1', [id])).rows[0];

test('a center admin downloads everything their center owns, without secrets', { skip }, async () => {
  const r = await call('GET', exportPath(DEMO.center), { as: 'admin' });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.headers['Cache-Control'], 'no-store');
  const data = r.body.export;
  assert.equal(data.format, 'tutorsala-export');
  assert.equal(data.center.id, DEMO.center);

  // Every live collection stored for the center is there, record for record.
  const live = await pool.query(
    `SELECT collection, count(*)::int AS n FROM records WHERE center_id = $1 AND deleted_at IS NULL GROUP BY collection`,
    [DEMO.center],
  );
  assert.ok(live.rows.length >= 8, 'the demo has many collections');
  for (const { collection, n } of live.rows) assert.equal(data.collections[collection]?.length, n, collection);
  for (const c of ['students', 'teachers', 'batches', 'attendance', 'branches', 'leads']) {
    assert.ok(data.collections[c]?.length > 0, `${c} exported`);
  }
  assert.ok(data.collections.students.some((s) => s.id === DEMO.studentAarav));
  assert.ok(!JSON.stringify(data).includes('stu_other_1'), "another center's records are not included");

  // Logins: who they are, never how they sign in.
  const emails = data.users.map((u) => u.email).sort();
  assert.deepEqual(emails, ['admin@brightminds.demo', 'anita@tutorhub.com', 'sharma@family.demo', 'vikram@tutorhub.com']);
  for (const u of data.users) {
    assert.deepEqual(Object.keys(u).sort(), [
      'createdAt', 'email', 'id', 'linkedStudentId', 'linkedStudentIds', 'linkedTeacherId', 'name', 'parentName', 'role',
    ]);
  }
  assert.equal(data.inquiries.length, 1);
  assert.equal(data.inquiries[0].name, 'Meena');
  assert.deepEqual(data.developerApiKeys.map((k) => k.keyPrefix), ['ts_abcd']);

  const text = JSON.stringify(data);
  const hashes = await pool.query('SELECT password_hash FROM auth_users');
  for (const { password_hash: h } of hashes.rows) assert.ok(!text.includes(h), 'no password hash');
  for (const secret of [
    'ENC-OPENAI-SECRET-VALUE', 'ENC-WHATSAPP-SECRET-VALUE', 'APIKEY-HASH-SECRET-VALUE',
    'sk-PLAINTEXT-SHOULD-NOT-EXPORT', 'RESET-TOKEN-HASH-VALUE', 'password', 'token_hash', 'key_hash',
  ]) {
    assert.ok(!text.includes(secret), `export must not contain ${secret}`);
  }
  const tokens = await pool.query('SELECT token_hash FROM auth_refresh_tokens');
  for (const { token_hash: h } of tokens.rows) assert.ok(!text.includes(h), 'no refresh token');
  // Platform-only payment notes are left out, as in the admin's own view.
  assert.equal(data.center.subscription?.payments?.some((p) => 'note' in p) ?? false, false);
});

test('who may download a center export', { skip }, async () => {
  assert.equal((await call('GET', exportPath(DEMO.center))).statusCode, 401);
  for (const who of ['anita', 'family', 'otherAdmin']) {
    const r = await call('GET', exportPath(DEMO.center), { as: who });
    assert.equal(r.statusCode, 403, who);
    assert.equal(r.body.export, undefined);
  }
  // A teacher or family can't export even "their own" center.
  assert.equal((await call('GET', exportPath(OTHER.center), { as: 'admin' })).statusCode, 403);
  const owner = await call('GET', exportPath(OTHER.center), { as: 'owner' });
  assert.equal(owner.statusCode, 200);
  assert.deepEqual(owner.body.export.collections.students.map((s) => s.id), ['stu_other_1']);
  assert.equal((await call('GET', exportPath('center_missing'), { as: 'owner' })).statusCode, 404);
});

test('the export is sent gzip-compressed when the browser accepts it', { skip }, async () => {
  const r = await call('GET', exportPath(DEMO.center), { as: 'admin', headers: { 'accept-encoding': 'gzip, deflate, br' } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.headers['Content-Encoding'], 'gzip');
  const body = JSON.parse(gunzipSync(r.raw).toString('utf8'));
  assert.equal(body.export.center.id, DEMO.center);
});

test('closing a center: only the platform owner, with the right name', { skip }, async () => {
  const path = `/api/platform/centers/${DEMO.center}/close`;
  for (const who of ['admin', 'anita', 'family']) {
    assert.equal((await call('POST', path, { as: who, body: { confirmName: 'Bright Minds Academy' } })).statusCode, 403, who);
  }
  const name = (await centerRow(DEMO.center)).name;
  assert.equal((await call('POST', path, { as: 'owner', body: {} })).statusCode, 400);
  const wrong = await call('POST', path, { as: 'owner', body: { confirmName: 'Something else' } });
  assert.equal(wrong.statusCode, 400);
  assert.equal(wrong.body.error, 'name_mismatch');
  assert.equal((await centerRow(DEMO.center)).status, 'active');

  // Visible before closing.
  const listedBefore = await call('GET', '/api/public/centers');
  assert.ok(listedBefore.body.centers.some((c) => c.id === DEMO.center));

  // Sessions that exist before the close.
  const teacherLogin = await login('anita@tutorhub.com');
  assert.equal(teacherLogin.statusCode, 200);
  const teacherCookie = String(teacherLogin.headers['Set-Cookie']).split(';')[0];

  const closed = await call('POST', path, { as: 'owner', body: { confirmName: `  ${name.toUpperCase()} ` } });
  assert.equal(closed.statusCode, 200, JSON.stringify(closed.body));
  const row = await centerRow(DEMO.center);
  assert.equal(row.status, 'closed');
  const days = (new Date(row.data.deleteAfter) - new Date(row.data.closedAt)) / 86400000;
  assert.equal(days, 90);
  assert.equal(row.data.statusBeforeClose, 'active');
  const audit = await pool.query(`SELECT * FROM audit_log WHERE action = 'center_closed'`);
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0].user_id, USERS.owner);

  assert.equal((await call('POST', path, { as: 'owner', body: { confirmName: name } })).statusCode, 409);

  // The teacher's existing refresh cookie stopped working.
  const refreshed = await call('POST', '/api/auth/refresh', { headers: { cookie: teacherCookie } });
  assert.notEqual(refreshed.statusCode, 200);
});

test('after closing: teachers and families are refused, the admin may only download', { skip }, async () => {
  for (const email of ['anita@tutorhub.com', 'sharma@family.demo', 'vikram@tutorhub.com']) {
    const r = await login(email);
    assert.equal(r.statusCode, 403, email);
    assert.equal(r.body.code, 'center_closed');
    assert.match(r.body.error, /closed/);
  }
  // Existing access tokens and a refresh token made after the close are refused too.
  for (const who of ['anita', 'family']) {
    const r = await call('GET', '/api/bootstrap', { as: who });
    assert.equal(r.statusCode, 403, who);
    assert.equal(r.body.error, 'center_closed');
    assert.equal((await call('GET', '/api/auth/me', { as: who })).statusCode, 403);
  }
  const fresh = await createRefreshToken(USERS.anita);
  const refresh = await call('POST', '/api/auth/refresh', { headers: { cookie: `tutorsala_refresh=${fresh}` } });
  assert.ok([401, 403].includes(refresh.statusCode), String(refresh.statusCode));

  const admin = await login('admin@brightminds.demo');
  assert.equal(admin.statusCode, 200);
  assert.equal(admin.body.session.centerStatus, 'closed');
  assert.ok(admin.body.session.centerDeleteAfter);
  const me = await call('GET', '/api/auth/me', { as: 'admin' });
  assert.equal(me.statusCode, 200);
  assert.equal(me.body.session.centerStatus, 'closed');

  for (const [method, path, body] of [
    ['GET', '/api/bootstrap'],
    ['POST', '/api/sync', { changes: [] }],
    ['POST', '/api/users', { name: 'X', email: 'x@y.in', role: 'teacher' }],
    ['PUT', '/api/settings/secrets', {}],
    ['POST', '/api/ai/chat', { message: 'hi' }],
  ]) {
    const r = await call(method, path, { as: 'admin', body });
    assert.equal(r.statusCode, 403, `${method} ${path}`);
    assert.equal(r.body.error, 'center_closed');
  }
  const exported = await call('GET', exportPath(DEMO.center), { as: 'admin' });
  assert.equal(exported.statusCode, 200);
  assert.ok(exported.body.export.collections.students.length > 0);
  assert.equal((await call('POST', '/api/auth/logout')).statusCode, 200);

  // Gone from the marketplace, and enquiries are refused.
  const listed = await call('GET', '/api/public/centers');
  assert.ok(!listed.body.centers.some((c) => c.id === DEMO.center));
  const inq = await call('POST', `/api/public/centers/${DEMO.center}/inquiries`, {
    body: { name: 'Late', phone: '9876500001' },
    ip: '10.9.9.2',
  });
  assert.equal(inq.statusCode, 404);

  // The other center is unaffected.
  assert.equal((await call('GET', '/api/bootstrap', { as: 'otherAdmin' })).statusCode, 200);
});

test('sync cannot reopen a closed center or move its deletion date', { skip }, async () => {
  const boot = await call('GET', '/api/bootstrap', { as: 'owner', headers: { 'x-center-id': DEMO.center } });
  assert.equal(boot.statusCode, 200, 'the platform owner can still look at a closed center');
  const center = boot.body.data.centers.find((c) => c.id === DEMO.center);
  const before = await centerRow(DEMO.center);
  const r = await call('POST', '/api/sync', {
    as: 'owner',
    headers: { 'x-center-id': DEMO.center },
    body: {
      changes: [{
        collection: 'centers', id: DEMO.center, op: 'upsert', baseVersion: boot.body.versions.centers[DEMO.center],
        data: { ...center, status: 'active', deleteAfter: '2099-01-01T00:00:00.000Z', closedAt: null },
      }],
    },
  });
  assert.equal(r.statusCode, 200);
  const row = await centerRow(DEMO.center);
  assert.equal(row.status, 'closed');
  assert.equal(row.data.deleteAfter, before.data.deleteAfter);
  assert.equal(row.data.closedAt, before.data.closedAt);
});

test('reopening restores normal use', { skip }, async () => {
  const path = `/api/platform/centers/${DEMO.center}/reopen`;
  assert.equal((await call('POST', path, { as: 'admin' })).statusCode, 403);
  const r = await call('POST', path, { as: 'owner' });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const row = await centerRow(DEMO.center);
  assert.equal(row.status, 'active');
  for (const f of ['closedAt', 'deleteAfter', 'closedBy', 'statusBeforeClose']) assert.equal(row.data[f], undefined, f);
  assert.equal((await login('anita@tutorhub.com')).statusCode, 200);
  assert.equal((await call('GET', '/api/bootstrap', { as: 'admin' })).statusCode, 200);
  assert.equal((await call('POST', path, { as: 'owner' })).statusCode, 409, 'not closed any more');
  const audit = await pool.query(`SELECT * FROM audit_log WHERE action = 'center_reopened'`);
  assert.equal(audit.rows.length, 1);
});

test('the export is limited to 10 downloads an hour per center', { skip }, async () => {
  await pool.query(`DELETE FROM auth_attempts WHERE key LIKE 'export:%'`);
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', exportPath(OTHER.center), { as: 'otherAdmin' })).statusCode, 200);
  const r = await call('GET', exportPath(OTHER.center), { as: 'otherAdmin' });
  assert.equal(r.statusCode, 429);
  assert.ok(Number(r.headers['Retry-After']) > 0);
  // Another center has its own allowance.
  assert.equal((await call('GET', exportPath(DEMO.center), { as: 'admin' })).statusCode, 200);
  await pool.query(`DELETE FROM auth_attempts WHERE key LIKE 'export:%'`);
});

async function centerFootprint(centerId) {
  const tables = await pool.query(
    `SELECT table_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name = 'center_id' ORDER BY table_name`,
  );
  const out = {};
  for (const { table_name: t } of tables.rows) {
    out[t] = (await pool.query(`SELECT count(*)::int AS n FROM ${t} WHERE center_id = $1`, [centerId])).rows[0].n;
  }
  out.centers = (await pool.query('SELECT count(*)::int AS n FROM centers WHERE id = $1', [centerId])).rows[0].n;
  return out;
}

async function orphanedForeignKeys() {
  const fks = await pool.query(
    `SELECT kcu.table_name AS child, kcu.column_name AS col, ccu.table_name AS parent, ccu.column_name AS pcol
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = current_schema()`,
  );
  assert.ok(fks.rows.length >= 6, 'found the foreign keys');
  const bad = [];
  for (const fk of fks.rows) {
    const r = await pool.query(
      `SELECT count(*)::int AS n FROM ${fk.child} c
        WHERE c.${fk.col} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${fk.parent} p WHERE p.${fk.pcol} = c.${fk.col})`,
    );
    if (r.rows[0].n) bad.push(`${fk.child}.${fk.col}: ${r.rows[0].n}`);
  }
  return bad;
}

test('deleting: only closed centers past their 90 days; the cron needs its secret', { skip }, async () => {
  const name = (await centerRow(DEMO.center)).name;
  const purgePath = `/api/platform/centers/${DEMO.center}/purge`;
  // Active: can't be deleted.
  const active = await call('POST', purgePath, { as: 'owner', body: { confirmName: name } });
  assert.equal(active.statusCode, 409);

  // Closed, but the 90 days are not over.
  assert.equal((await call('POST', `/api/platform/centers/${DEMO.center}/close`, { as: 'owner', body: { confirmName: name } })).statusCode, 200);
  assert.equal((await call('POST', purgePath, { as: 'owner', body: { confirmName: name } })).statusCode, 409);
  assert.equal((await call('POST', purgePath, { as: 'admin', body: { confirmName: name } })).statusCode, 403);

  // The cron refuses without (or with the wrong) secret, and while CRON_SECRET is unset.
  delete process.env.CRON_SECRET;
  assert.equal((await call('GET', '/api/cron/purge-closed-centers', { headers: { authorization: 'Bearer ' } })).statusCode, 401);
  process.env.CRON_SECRET = 'test-cron-secret-0123456789';
  assert.equal((await call('GET', '/api/cron/purge-closed-centers')).statusCode, 401);
  assert.equal((await call('GET', '/api/cron/purge-closed-centers', { headers: { authorization: 'Bearer nope' } })).statusCode, 401);
  const cronAuth = { authorization: 'Bearer test-cron-secret-0123456789' };
  const early = await call('GET', '/api/cron/purge-closed-centers', { headers: cronAuth });
  assert.equal(early.statusCode, 200);
  assert.deepEqual(early.body.deleted, [], 'nothing is due yet');
  assert.equal((await centerRow(DEMO.center)).status, 'closed');

  // An active center with a stray past date is never deleted.
  await pool.query(
    `UPDATE centers SET data = data || '{"deleteAfter":"2020-01-01T00:00:00.000Z"}'::jsonb WHERE id = $1`,
    [OTHER.center],
  );
  // The demo center's 90 days are up.
  await pool.query(
    `UPDATE centers SET data = data || '{"closedAt":"2025-01-01T00:00:00.000Z","deleteAfter":"2025-04-01T00:00:00.000Z"}'::jsonb WHERE id = $1`,
    [DEMO.center],
  );
  const otherBefore = await centerFootprint(OTHER.center);
  const usersBefore = (await pool.query('SELECT count(*)::int AS n FROM auth_users')).rows[0].n;
  const recordCount = (await pool.query('SELECT count(*)::int AS n FROM records WHERE center_id = $1', [DEMO.center])).rows[0].n;

  const run = await call('GET', '/api/cron/purge-closed-centers', { headers: cronAuth });
  assert.equal(run.statusCode, 200, JSON.stringify(run.body));
  assert.deepEqual(run.body.deleted.map((d) => d.id), [DEMO.center]);
  assert.equal(run.body.deleted[0].records, recordCount);

  const gone = await centerFootprint(DEMO.center);
  for (const [table, n] of Object.entries(gone)) assert.equal(n, table === 'audit_log' ? 1 : 0, table);
  const entry = (await pool.query('SELECT * FROM audit_log WHERE center_id = $1', [DEMO.center])).rows[0];
  assert.equal(entry.action, 'center_deleted');
  assert.match(entry.detail.message, new RegExp(`center ${DEMO.center} .* deleted, ${recordCount} records`));
  for (const u of ['admin', 'anita', 'family']) {
    assert.equal((await pool.query('SELECT 1 FROM auth_users WHERE id = $1', [USERS[u]])).rows.length, 0, u);
    assert.equal((await pool.query('SELECT 1 FROM auth_refresh_tokens WHERE user_id = $1', [USERS[u]])).rows.length, 0);
  }
  assert.equal((await pool.query('SELECT 1 FROM auth_password_reset_tokens WHERE user_id = $1', [USERS.anita])).rows.length, 0);
  assert.equal((await pool.query(`SELECT 1 FROM auth_attempts WHERE key = 'login:email:anita@tutorhub.com'`)).rows.length, 0);
  assert.deepEqual(await orphanedForeignKeys(), []);

  // Nothing else touched: the other center, and the platform owner's login.
  assert.deepEqual(await centerFootprint(OTHER.center), otherBefore);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM auth_users')).rows[0].n, usersBefore - 4);
  assert.equal((await pool.query('SELECT 1 FROM auth_users WHERE id = $1', [USERS.owner])).rows.length, 1);
  assert.equal((await centerRow(OTHER.center)).status, 'active');

  // Running again finds nothing.
  assert.deepEqual((await call('GET', '/api/cron/purge-closed-centers', { headers: cronAuth })).body.deleted, []);
  delete process.env.CRON_SECRET;
});

test('the platform owner deletes a closed center once it is due, typing its name', { skip }, async () => {
  const id = OTHER.center;
  assert.equal((await call('POST', `/api/platform/centers/${id}/close`, { as: 'owner', body: { confirmName: OTHER.name } })).statusCode, 200);
  assert.equal((await call('POST', `/api/platform/centers/${id}/reopen`, { as: 'owner' })).statusCode, 200);
  assert.equal((await call('POST', `/api/platform/centers/${id}/close`, { as: 'owner', body: { confirmName: OTHER.name } })).statusCode, 200);
  await pool.query(`UPDATE centers SET data = data || '{"deleteAfter":"2025-04-01T00:00:00.000Z"}'::jsonb WHERE id = $1`, [id]);

  // Too late to reopen.
  const late = await call('POST', `/api/platform/centers/${id}/reopen`, { as: 'owner' });
  assert.equal(late.statusCode, 409);
  assert.equal(late.body.error, 'too_late');

  const wrong = await call('POST', `/api/platform/centers/${id}/purge`, { as: 'owner', body: { confirmName: 'Sunrise' } });
  assert.equal(wrong.statusCode, 400);
  assert.equal((await centerRow(id)).status, 'closed');

  const r = await call('POST', `/api/platform/centers/${id}/purge`, { as: 'owner', body: { confirmName: OTHER.name } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.deleted.records > 0, true);
  const gone = await centerFootprint(id);
  for (const [table, n] of Object.entries(gone)) assert.equal(n, table === 'audit_log' ? 1 : 0, table);
  assert.equal((await pool.query('SELECT 1 FROM auth_users WHERE id = $1', [OTHER.admin])).rows.length, 0);
  assert.deepEqual(await orphanedForeignKeys(), []);
  assert.equal((await call('POST', `/api/platform/centers/${id}/purge`, { as: 'owner', body: { confirmName: OTHER.name } })).statusCode, 404);
});
