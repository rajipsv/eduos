// @ts-check
// Free listings: a teacher fills in /list-centre, the platform owner approves it, and it
// becomes a "listing-only" center in the marketplace: a public profile with no login,
// no students and no subscription. Parent trial requests for these centers come to the
// platform owner, who forwards them to the teacher on WhatsApp.
//   POST /api/leads/:id/approve-listing   platform owner publishes a listing
import { getPool } from '../db.js';
import { createCenterWithDefaults } from '../db/centers.js';
import { uid } from '../auth/crypto.js';

const MODE_LABEL = { online: 'Online classes', 'in-person': 'In-person classes', both: 'Online and in-person classes' };

const splitList = (s) =>
  String(s || '')
    .split(/[,;\n/]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 12);

export function slugify(name) {
  return (
    String(name || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'centre'
  );
}

/**
 * The public center made from a listing. Only public fields: never the phone or email,
 * which stay on the private listing record so trial requests are forwarded by hand.
 * @param {any} lead  a kind "listing" inbound lead
 * @param {{ id: string, slug: string, now: string }} ids
 */
export function listingToCenter(lead, { id, slug, now }) {
  const tagline = [
    MODE_LABEL[lead.mode],
    lead.languages && `Teaches in ${lead.languages}`,
    lead.ages && `Ages ${lead.ages}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id,
    name: lead.centerName,
    slug,
    status: 'active',
    plan: 'listing',
    ownerUserId: null,
    createdAt: now.slice(0, 10),
    city: lead.city,
    publicSubjects: splitList(lead.subjects),
    publicTagline: tagline,
    listingEnabled: true,
    listingOnly: true,
    listingLeadId: lead.id,
    mode: lead.mode,
    languages: lead.languages || null,
    ages: lead.ages || null,
    slots: lead.slots || null,
    sampleLink: lead.sampleLink || null,
    teachesAbroad: Boolean(lead.teachesAbroad),
  };
}

async function uniqueSlug(db, base) {
  const r = await db.query('SELECT slug FROM centers WHERE slug = $1 OR slug LIKE $2', [base, `${base}-%`]);
  const taken = new Set(r.rows.map((x) => x.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** POST /api/leads/:id/approve-listing */
export async function approveListing(user, _req, leadId) {
  if (user.role !== 'platform_owner') return { status: 403, body: { error: 'forbidden' } };
  const db = await getPool().connect();
  try {
    await db.query('BEGIN');
    const r = await db.query('SELECT data FROM platform_inbound_leads WHERE id = $1 FOR UPDATE', [leadId]);
    const lead = r.rows[0]?.data;
    if (!lead) {
      await db.query('ROLLBACK');
      return { status: 404, body: { error: 'not_found' } };
    }
    if (lead.kind !== 'listing') {
      await db.query('ROLLBACK');
      return { status: 400, body: { error: 'not_a_listing' } };
    }
    if (lead.listedCenterId) {
      await db.query('ROLLBACK');
      return { status: 409, body: { error: 'already_listed', centerId: lead.listedCenterId } };
    }

    const now = new Date().toISOString();
    const center = listingToCenter(lead, {
      id: uid('center'),
      slug: await uniqueSlug(db, slugify(lead.centerName)),
      now,
    });
    await createCenterWithDefaults(db, center);

    const next = {
      ...lead,
      listedCenterId: center.id,
      listedSlug: center.slug,
      listedAt: now,
      updatedAt: now,
      activities: [
        { id: uid('act'), type: 'listed', note: 'Listing approved and published', at: now },
        ...(lead.activities || []),
      ],
    };
    await db.query('UPDATE platform_inbound_leads SET data = $2, updated_at = NOW() WHERE id = $1', [leadId, next]);
    await db.query(
      `INSERT INTO audit_log (user_id, role, center_id, action, collection, record_id, detail)
       VALUES ($1, $2, $3, 'listing.approve', 'centers', $3, $4)`,
      [user.id, user.role, center.id, JSON.stringify({ leadId })],
    );
    await db.query('COMMIT');
    return { status: 200, body: { ok: true, lead: next, center: { id: center.id, slug: center.slug } } };
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

/**
 * Parent trial requests sent to listing-only centers, newest first, with the teacher's
 * WhatsApp number from the private listing so the owner can forward them.
 */
export async function listListingInquiries(db = getPool()) {
  const r = await db.query(
    `SELECT i.id, i.data, i.created_at, c.name AS center_name, c.data->>'listingLeadId' AS lead_id
       FROM public_inquiries i JOIN centers c ON c.id = i.center_id
      WHERE c.plan = 'listing'
      ORDER BY i.created_at DESC
      LIMIT 200`,
  );
  const leadIds = [...new Set(r.rows.map((x) => x.lead_id).filter(Boolean))];
  const leads = leadIds.length
    ? (await db.query('SELECT id, data FROM platform_inbound_leads WHERE id = ANY($1)', [leadIds])).rows
    : [];
  const phoneOf = Object.fromEntries(leads.map((l) => [l.id, { phone: l.data.phone, contact: l.data.firstName }]));
  return r.rows.map((x) => ({
    id: x.id,
    createdAt: new Date(x.created_at).toISOString(),
    centerName: x.center_name,
    teacherPhone: phoneOf[x.lead_id]?.phone || null,
    teacherFirstName: phoneOf[x.lead_id]?.contact || null,
    parentName: x.data.name,
    childName: x.data.childName || null,
    parentPhone: x.data.phone || null,
    parentEmail: x.data.email || null,
    grade: x.data.grade || null,
    message: x.data.message || null,
  }));
}
