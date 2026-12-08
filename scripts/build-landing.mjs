// Writes the public landing page into index.html so it can be read without JavaScript
// (search engines, link previews, slow phones). Run after editing js/home-landing.js:
//   npm run build:landing
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderLandingPage, renderTeachersPage, STATIC_MARKETPLACE_PLACEHOLDER } from '../js/home-landing.js';

export const INDEX_PATH = fileURLToPath(new URL('../index.html', import.meta.url));
export const TEACHERS_PATH = fileURLToPath(new URL('../for-teachers.html', import.meta.url));
const START = /<!-- landing:start[^>]*-->/;
const END = '<!-- landing:end -->';

/** index.html with the landing block replaced by freshly rendered markup. */
export function buildIndexHtml(html) {
  const start = html.match(START);
  const end = html.indexOf(END);
  if (!start || end < 0) throw new Error('index.html is missing the landing:start / landing:end markers');
  const before = html.slice(0, start.index + start[0].length);
  // Keep the file's line endings (Windows checkouts may use CRLF).
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  const landing = renderLandingPage(STATIC_MARKETPLACE_PLACEHOLDER).trim().replace(/\r?\n/g, eol);
  return `${before}${eol}${landing}${eol}${html.slice(end)}`;
}

/** for-teachers.html: the same app shell as index.html, with the teachers' page and its own title. */
export function buildTeachersHtml(indexHtml) {
  const start = indexHtml.match(START);
  const end = indexHtml.indexOf(END);
  const eol = indexHtml.includes('\r\n') ? '\r\n' : '\n';
  const page = renderTeachersPage().trim().replace(/\r?\n/g, eol);
  return `${indexHtml.slice(0, start.index + start[0].length)}${eol}${page}${eol}${indexHtml.slice(end)}`
    .replace(/<title>[^<]*<\/title>/, '<title>For teachers, coaches and centres | Tutor Śālā</title>')
    .replace(/(<link rel="canonical" href=")[^"]*/, '$1https://www.tutorsala.com/for-teachers')
    .replace(/(<meta property="og:url" content=")[^"]*/, '$1https://www.tutorsala.com/for-teachers')
    .replace(/(<meta property="og:title" content=")[^"]*/, '$1Get found by parents. Run your centre without the chase.')
    .replace(/(<meta name="description" content=")[^"]*/, '$1List your classes free so parents can find you, and run enquiries, batches, attendance, fees and parent updates in one app. Free 30-day pilot.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = readFileSync(INDEX_PATH, 'utf8');
  const next = buildIndexHtml(html);
  if (next === html) console.log('index.html landing is up to date.');
  else {
    writeFileSync(INDEX_PATH, next);
    console.log('index.html landing updated.');
  }
  const teachers = buildTeachersHtml(next);
  let old = '';
  try { old = readFileSync(TEACHERS_PATH, 'utf8'); } catch { /* first build */ }
  if (teachers !== old) {
    writeFileSync(TEACHERS_PATH, teachers);
    console.log('for-teachers.html updated.');
  }
}
