// Loads CBSE schools (JSON array prepared from the owner's Excel export) into the private
// platform_schools table. Existing schools are left alone, so statuses are never reset.
//   node scripts/import-cbse-schools.mjs <schools.json>
import { readFileSync } from 'node:fs';
import { getPool } from '../server/db.js';
import { schoolMobile } from '../js/school-outreach.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/import-cbse-schools.mjs <schools.json>');
  process.exit(1);
}
const rows = JSON.parse(readFileSync(file, 'utf8'));
const db = getPool();
let added = 0;
let skipped = 0;
for (const r of rows) {
  const mobile = schoolMobile(r.mobile);
  if (!r.id || !r.name || !mobile) {
    skipped += 1;
    continue;
  }
  const data = {
    name: String(r.name).trim(),
    principal: String(r.principal || '').trim(),
    address: String(r.address || '').trim(),
    district: String(r.district || '').trim(),
    state: String(r.state || '').trim(),
    pin: String(r.pin || '').trim(),
    mobile,
    mobileDisplay: `+${mobile.slice(0, 2)} ${mobile.slice(2, 7)} ${mobile.slice(7)}`,
    email: String(r.email || '').trim(),
    web: String(r.web || '').trim(),
    source: 'CBSE affiliated schools export',
  };
  const res = await db.query('INSERT INTO platform_schools (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [String(r.id).trim(), data]);
  added += res.rowCount;
}
console.log(`Imported ${added} new schools (${rows.length - added - skipped} already there, ${skipped} without a usable mobile).`);
await db.end();
