// "Download all my data": turns GET /api/centers/:id/export into one .zip with data.json
// (everything) and one Excel-friendly CSV per collection.
import { createZip } from './zip.js';
import { apiFetch } from './api-client.js';

/** One CSV cell: nested objects and lists become JSON text. */
function cellText(value) {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  // Spreadsheet apps run cells that start with = + - @ as formulas. Text like that gets a
  // leading apostrophe; numbers and phone numbers (+91 98…, -5) are left as they are.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d\s().-]+$/.test(text)) {
    return `'${text}`;
  }
  return text;
}

const BOM = String.fromCharCode(0xfeff); // lets Excel read the file as UTF-8
const quote = (text) => `"${text.replace(/"/g, '""')}"`;

/**
 * Rows of objects -> CSV text for Excel: UTF-8 byte-order mark, CRLF line ends, every
 * field quoted. Columns are every top-level field seen, `id` first, in first-seen order.
 * @param {Array<Record<string, any>>} rows
 */
export function toCsv(rows) {
  const columns = [];
  const seen = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row || {})) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  const idAt = columns.indexOf('id');
  if (idAt > 0) columns.unshift(...columns.splice(idAt, 1));
  const lines = [columns.map(quote).join(',')];
  for (const row of rows) lines.push(columns.map((c) => quote(cellText(row?.[c]))).join(','));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

const slugify = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/** e.g. tutorsala-bright-minds-2026-10-31.zip */
export function exportFileName(center, date = new Date()) {
  const slug = slugify(center?.slug) || slugify(center?.name) || 'center';
  const day = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return `tutorsala-${slug}-${day}.zip`;
}

const safeFileName = (name) => String(name).replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'collection';

function readme(data) {
  return [
    `Tutorsala data export for ${data.center?.name || 'your center'}`,
    `Created: ${data.exportedAt}`,
    '',
    'data.json      Everything in one file (center profile, logins, every collection).',
    'center.csv     Your center profile.',
    'users.csv      Logins for your center: name, email and role. Passwords are never exported.',
    'inquiries.csv  Enquiries sent from the Tutorsala marketplace.',
    'Other .csv     One file per kind of record (students, batches, attendance, tests, invoices, ...).',
    '',
    'CSV files open in Excel or Google Sheets. Lists and details inside a record are written',
    'as JSON text in one cell. Text that starts with = + - or @ has an apostrophe added in',
    'front so spreadsheet apps do not treat it as a formula.',
    '',
  ].join('\r\n');
}

/**
 * The files that go in the zip.
 * @param {any} data the `export` object from the server
 * @returns {Array<{ name: string, data: string }>}
 */
export function buildExportFiles(data) {
  const files = [
    { name: 'README.txt', data: readme(data) },
    { name: 'data.json', data: JSON.stringify(data, null, 2) },
    { name: 'center.csv', data: toCsv(data.center ? [data.center] : []) },
    { name: 'users.csv', data: toCsv(data.users || []) },
    { name: 'inquiries.csv', data: toCsv(data.inquiries || []) },
  ];
  const used = new Set(files.map((f) => f.name));
  for (const [collection, rows] of Object.entries(data.collections || {})) {
    let name = `${safeFileName(collection)}.csv`;
    for (let i = 2; used.has(name); i++) name = `${safeFileName(collection)}_${i}.csv`;
    used.add(name);
    files.push({ name, data: toCsv(rows) });
  }
  return files;
}

/** Builds the zip for an export. Returns { name, bytes }. */
export function buildExportZip(data, date = new Date()) {
  return { name: exportFileName(data.center, date), bytes: createZip(buildExportFiles(data), { date }) };
}

/**
 * Downloads every record of a center as a .zip (center admins: their own center;
 * platform owner: any center). Returns { ok } or { ok: false, error }.
 */
export async function downloadCenterExport(centerId) {
  let res;
  try {
    res = await apiFetch(`/api/centers/${encodeURIComponent(centerId)}/export`, { method: 'GET' });
  } catch {
    return { ok: false, error: 'Could not reach the server. Please try again.' };
  }
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.export) {
    if (res.status === 429) return { ok: false, error: 'Too many downloads in the last hour. Please try again later.' };
    return { ok: false, error: payload.message || `Could not prepare the download (${res.status})` };
  }
  const { name, bytes } = buildExportZip(payload.export);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { ok: true, name };
}
