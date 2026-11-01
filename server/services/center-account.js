// @ts-check
// A center's data, start to end of its account:
//   GET  /api/centers/:id/export                 everything the center owns (its admin, or the platform owner)
//   POST /api/platform/centers/:id/close         platform owner closes the account (data kept 90 days)
//   POST /api/platform/centers/:id/reopen        platform owner undoes that, before the 90 days are up
//   POST /api/platform/centers/:id/purge         platform owner deletes a closed center once the 90 days are up
//   GET  /api/cron/purge-closed-centers          daily Vercel cron: deletes every center that is due
import { createHash, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { SECRET_SETTINGS_FIELDS } from '../../js/sync-rules.js';
import { closureInfo, confirmsName, deleteAfterFor } from '../../js/center-closure.js';
import { getPool } from '../db.js';
import { rowToCenter, upsertCenter, centerForViewer } from '../db/centers.js';
import { hitRateLimit } from '../rate-limit.js';
import { parseCenterConfirm } from '../validation.js';
import { authenticateRequest } from '../auth/middleware.js';

export const EXPORT_LIMIT = { limit: 10, windowSec: 60 * 60 };
const PURGE_BATCH = 20;
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** Everything a center owns, as one object. Never password hashes, tokens or API secrets. */
export async function buildCenterExport(db, centerId, user) {
  const c = await db.query('SELECT * FROM centers WHERE id = $1', [centerId]);
  if (!c.rows[0]) return null;
  const [records, users, inquiries, apiKeys] = await Promise.all([
    db.query(
      `SELECT collection, id, data FROM records
        WHERE center_id = $1 AND deleted_at IS NULL ORDER BY collection, created_at, id`,
      [centerId],
    ),
    db.query(
      `SELECT id, name, email, role, linked_teacher_id, linked_student_id, linked_student_ids, parent_name, created_at
         FROM auth_users WHERE center_id = $1 ORDER BY created_at, id`,
      [centerId],
    ),
    db.query(
      'SELECT id, status, data, created_at FROM public_inquiries WHERE center_id = $1 ORDER BY created_at, id',
      [centerId],
    ),
    db.query(
      `SELECT id, name, key_prefix, scopes, created_at, revoked_at FROM center_api_keys
        WHERE center_id = $1 ORDER BY created_at, id`,
      [centerId],
    ),
  ]);

  const collections = {};
  for (const row of records.rows) {
    let data = row.data && typeof row.data === 'object' ? row.data : { value: row.data };
    if (row.collection === 'centerSettings') {
      data = Object.fromEntries(Object.entries(data).filter(([k]) => !SECRET_SETTINGS_FIELDS.includes(k)));
    }
    (collections[row.collection] ||= []).push({ id: row.id, ...data });
  }

  return {
    format: 'tutorsala-export',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    exportedBy: { name: user.name, role: user.role },
    // The center's own view of its profile and plan (no platform-only notes).
    center: centerForViewer(rowToCenter(c.rows[0]), 'center_admin'),
    users: users.rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      linkedTeacherId: u.linked_teacher_id,
      linkedStudentId: u.linked_student_id,
      linkedStudentIds: u.linked_student_ids || [],
      parentName: u.parent_name,
      createdAt: iso(u.created_at),
    })),
    inquiries: inquiries.rows.map((r) => ({ id: r.id, status: r.status, createdAt: iso(r.created_at), ...r.data })),
    developerApiKeys: apiKeys.rows.map((k) => ({
      id: k.id,
      name: k.name,
      keyPrefix: k.key_prefix,
      scopes: k.scopes,
      createdAt: iso(k.created_at),
      revokedAt: iso(k.revoked_at),
    })),
    collections,
  };
}

/** GET /api/centers/:id/export. Works for a closed center's admin too (see router.js). */
export async function handleCenterExport(req, res, centerId) {
  const auth = await authenticateRequest(req, res, { allowClosedCenter: true });
  if (!auth.ok) return;
  if (!auth.auth) return res.status(503).json({ error: 'auth_not_configured' });
  const user = auth.user;
  const allowed = user.role === 'platform_owner' || (user.role === 'center_admin' && user.centerId === centerId);
  if (!allowed) return res.status(403).json({ error: 'forbidden' });

  const limit = await hitRateLimit('export:center', centerId, EXPORT_LIMIT);
  if (!limit.ok) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: 'rate_limited', retryAfterSec: limit.retryAfterSec });
  }

  const data = await buildCenterExport(getPool(), centerId, user);
  if (!data) return res.status(404).json({ error: 'center_not_found' });
  res.setHeader('Cache-Control', 'no-store');

  // Large centers: send it compressed (JSON shrinks ~10x), which keeps it well under hosting
  // response size limits. Browsers unpack it on their own.
  const accepts = String(req.headers['accept-encoding'] || '');
  if (/\bgzip\b/.test(accepts) && typeof res.end === 'function') {
    const body = gzipSync(Buffer.from(JSON.stringify({ ok: true, export: data })));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.status(200);
    return res.end(body);
  }
  return res.status(200).json({ ok: true, export: data });
}

async function withCenterLocked(centerId, fn) {
  const db = await getPool().connect();
  try {
    await db.query('BEGIN');
    const r = await db.query('SELECT * FROM centers WHERE id = $1 FOR UPDATE', [centerId]);
    if (!r.rows[0]) {
      await db.query('ROLLBACK');
      return { status: 404, body: { error: 'center_not_found' } };
    }
    const result = await fn(db, rowToCenter(r.rows[0]));
    await db.query(result.status < 300 ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
}

const audit = (db, user, centerId, action, detail) =>
  db.query(
    `INSERT INTO audit_log (user_id, role, center_id, action, collection, record_id, detail)
     VALUES ($1, $2, $3, $4, 'centers', $3, $5)`,
    [user?.id || null, user?.role || 'system', centerId, action, JSON.stringify(detail)],
  );

const ownerOnly = (user) => (user.role === 'platform_owner' ? null : { status: 403, body: { error: 'forbidden' } });

/** POST /api/platform/centers/:id/close { confirmName } */
export async function closeCenter(user, req, centerId) {
  const denied = ownerOnly(user);
  if (denied) return denied;
  const parsed = parseCenterConfirm(req.body);
  if (!parsed.ok) return { status: 400, body: { error: 'invalid_body', message: parsed.error } };

  return withCenterLocked(centerId, async (db, live) => {
    if (live.status === 'closed') return { status: 409, body: { error: 'already_closed', message: 'This account is already closed.' } };
    if (!confirmsName(parsed.value.confirmName, live.name)) {
      return { status: 400, body: { error: 'name_mismatch', message: 'The name you typed does not match this center.' } };
    }
    const closedAt = new Date().toISOString();
    const center = {
      ...live,
      status: 'closed',
      statusBeforeClose: live.status || 'active',
      closedAt,
      deleteAfter: deleteAfterFor(closedAt),
      closedBy: user.id,
    };
    const version = await upsertCenter(db, center);
    // Teachers and families are signed out now; the admin keeps access to download the data.
    await db.query(
      `UPDATE auth_refresh_tokens SET revoked_at = NOW()
        WHERE revoked_at IS NULL AND user_id IN
          (SELECT id FROM auth_users WHERE center_id = $1 AND role <> 'center_admin')`,
      [centerId],
    );
    await audit(db, user, centerId, 'center_closed', { name: live.name, closedAt, deleteAfter: center.deleteAfter });
    return { status: 200, body: { center, version } };
  });
}

/** POST /api/platform/centers/:id/reopen */
export async function reopenCenter(user, _req, centerId) {
  const denied = ownerOnly(user);
  if (denied) return denied;
  return withCenterLocked(centerId, async (db, live) => {
    const info = closureInfo(live);
    if (!info.closed) return { status: 409, body: { error: 'not_closed', message: 'This account is not closed.' } };
    if (!info.canReopen) {
      return { status: 409, body: { error: 'too_late', message: 'The 90 days have passed; this account can no longer be reopened.' } };
    }
    const { closedAt: _a, deleteAfter: _d, closedBy: _b, statusBeforeClose, ...rest } = live;
    const status = statusBeforeClose && statusBeforeClose !== 'closed' ? statusBeforeClose : 'active';
    const center = { ...rest, status };
    const version = await upsertCenter(db, center);
    await audit(db, user, centerId, 'center_reopened', { name: live.name, closedAt: info.closedAt, status });
    return { status: 200, body: { center, version } };
  });
}

/**
 * Deletes a closed center whose 90 days are up, and everything that belongs to it, in the
 * caller's transaction. Leaves one audit_log entry. Returns null if the center is not due.
 */
async function purgeLockedCenter(db, live, actor, now = new Date()) {
  if (!closureInfo(live, now).canPurge) return null;
  const id = live.id;
  const counted = await db.query('SELECT count(*)::int AS n FROM records WHERE center_id = $1', [id]);
  const users = await db.query('SELECT id, email FROM auth_users WHERE center_id = $1', [id]);
  const userIds = users.rows.map((u) => u.id);
  const emails = users.rows.map((u) => String(u.email).toLowerCase());

  await db.query('DELETE FROM auth_refresh_tokens WHERE user_id = ANY($1)', [userIds]);
  await db.query('DELETE FROM auth_password_reset_tokens WHERE user_id = ANY($1)', [userIds]);
  // Sign-in attempt counters are keyed "<bucket>:<email>".
  await db.query(`DELETE FROM auth_attempts WHERE substring(key from '[^:]*:[^:]*:(.*)$') = ANY($1)`, [emails]);
  await db.query('DELETE FROM auth_users WHERE center_id = $1', [id]);
  await db.query('DELETE FROM records WHERE center_id = $1', [id]);
  await db.query('DELETE FROM center_secrets WHERE center_id = $1', [id]);
  await db.query('DELETE FROM center_api_keys WHERE center_id = $1', [id]);
  await db.query('DELETE FROM public_inquiries WHERE center_id = $1', [id]);
  await db.query('DELETE FROM audit_log WHERE center_id = $1', [id]);
  await db.query('DELETE FROM centers WHERE id = $1', [id]);

  // What stays: that the center existed and was deleted, and Tutorsala's own payment
  // records for it (kept for tax law, as the Privacy Policy says).
  const payments = (live.subscription?.payments || []).map((p) => ({
    date: p?.date,
    amount: p?.amount,
    method: p?.method,
    reference: p?.reference,
  }));
  const detail = {
    message: `center ${id} ${live.name} deleted, ${counted.rows[0].n} records`,
    name: live.name,
    records: counted.rows[0].n,
    users: userIds.length,
    closedAt: live.closedAt || null,
    deleteAfter: live.deleteAfter || null,
    ...(payments.length ? { subscriptionPayments: payments } : {}),
  };
  await audit(db, actor, id, 'center_deleted', detail);
  return { id, name: live.name, records: counted.rows[0].n, users: userIds.length };
}

/** POST /api/platform/centers/:id/purge { confirmName } */
export async function purgeCenter(user, req, centerId) {
  const denied = ownerOnly(user);
  if (denied) return denied;
  const parsed = parseCenterConfirm(req.body);
  if (!parsed.ok) return { status: 400, body: { error: 'invalid_body', message: parsed.error } };
  return withCenterLocked(centerId, async (db, live) => {
    if (!confirmsName(parsed.value.confirmName, live.name)) {
      return { status: 400, body: { error: 'name_mismatch', message: 'The name you typed does not match this center.' } };
    }
    const done = await purgeLockedCenter(db, live, user);
    if (!done) {
      return {
        status: 409,
        body: { error: 'not_due', message: 'Only a closed account can be deleted, once its 90 days have passed.' },
      };
    }
    return { status: 200, body: { ok: true, deleted: done } };
  });
}

/** Deletes every closed center whose 90 days are up, each in its own transaction. */
export async function purgeDueCenters(now = new Date()) {
  const due = await getPool().query(
    `SELECT id FROM centers
      WHERE status = 'closed' AND data ? 'deleteAfter' AND (data->>'deleteAfter')::timestamptz <= $1
      ORDER BY (data->>'deleteAfter')::timestamptz LIMIT ${PURGE_BATCH}`,
    [now.toISOString()],
  );
  const deleted = [];
  for (const { id } of due.rows) {
    const r = await withCenterLocked(id, async (db, live) => {
      const done = await purgeLockedCenter(db, live, null, now);
      return done ? { status: 200, body: done } : { status: 409, body: null };
    });
    if (r.status === 200) deleted.push(r.body);
  }
  return deleted;
}

function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET || '';
  if (secret.length < 16) return false;
  const header = String(req.headers?.authorization || '');
  // Compare hashes so the comparison takes the same time whatever was sent.
  const a = createHash('sha256').update(header).digest();
  const b = createHash('sha256').update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

/** GET /api/cron/purge-closed-centers: Vercel cron sends "Authorization: Bearer <CRON_SECRET>". */
export async function handlePurgeCron(req, res) {
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'unauthorized' });
  const deleted = await purgeDueCenters();
  for (const d of deleted) console.log(`Deleted closed center ${d.id} (${d.records} records)`);
  return res.status(200).json({ ok: true, deleted });
}
