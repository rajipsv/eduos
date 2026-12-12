// @ts-check
// Platform owner's CBSE school list (customer discovery by hand, one WhatsApp at a time).
//   GET   /api/platform/schools?district=&status=   list, with today's remaining WhatsApp count
//   PATCH /api/platform/schools/:id  { status }     contacted | not_interested | new
// Private to the platform owner. The daily limit is enforced here, not only in the page.
import { getPool } from '../db.js';
import { DAILY_SCHOOL_LIMIT, indiaDayStart } from '../../js/school-outreach.js';

const STATUSES = ['new', 'contacted', 'not_interested'];
const ownerOnly = (user) => (user.role === 'platform_owner' ? null : { status: 403, body: { error: 'forbidden' } });

async function contactedToday(db) {
  const r = await db.query('SELECT count(*)::int AS n FROM platform_schools WHERE contacted_at >= $1', [
    indiaDayStart(),
  ]);
  return r.rows[0].n;
}

const todayInfo = (used) => ({ used, limit: DAILY_SCHOOL_LIMIT, remaining: Math.max(0, DAILY_SCHOOL_LIMIT - used) });

export async function listSchools(user, req) {
  const denied = ownerOnly(user);
  if (denied) return denied;
  const db = getPool();
  const district = String(req.query?.district || '').trim();
  const status = STATUSES.includes(req.query?.status) ? req.query.status : '';
  const where = [];
  const args = [];
  if (district) {
    args.push(district);
    where.push(`data->>'district' = $${args.length}`);
  }
  if (status) {
    args.push(status);
    where.push(`status = $${args.length}`);
  }
  const r = await db.query(
    `SELECT id, data, status, contacted_at FROM platform_schools
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY (status = 'new') DESC, data->>'district', data->>'name' LIMIT 1000`,
    args,
  );
  const districts = await db.query(
    `SELECT data->>'district' AS district, count(*)::int AS n,
            count(*) FILTER (WHERE status = 'new')::int AS fresh
       FROM platform_schools GROUP BY 1 ORDER BY n DESC`,
  );
  return {
    status: 200,
    body: {
      schools: r.rows.map((x) => ({ id: x.id, ...x.data, status: x.status, contactedAt: x.contacted_at })),
      districts: districts.rows,
      today: todayInfo(await contactedToday(db)),
    },
  };
}

export async function updateSchool(user, req, id) {
  const denied = ownerOnly(user);
  if (denied) return denied;
  const status = req.body?.status;
  if (!STATUSES.includes(status)) return { status: 400, body: { error: 'invalid_status' } };
  const db = getPool();
  const cur = await db.query('SELECT status FROM platform_schools WHERE id = $1', [id]);
  if (!cur.rows[0]) return { status: 404, body: { error: 'not_found' } };

  if (status === 'contacted' && cur.rows[0].status !== 'contacted') {
    if ((await contactedToday(db)) >= DAILY_SCHOOL_LIMIT) {
      return { status: 429, body: { error: 'daily_limit', limit: DAILY_SCHOOL_LIMIT } };
    }
    await db.query(
      `UPDATE platform_schools SET status = 'contacted', contacted_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [id],
    );
  } else {
    await db.query('UPDATE platform_schools SET status = $2, updated_at = NOW() WHERE id = $1', [id, status]);
  }
  return { status: 200, body: { ok: true, today: todayInfo(await contactedToday(db)) } };
}
