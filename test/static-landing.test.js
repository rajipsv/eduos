// index.html carries the public landing page as plain HTML, so it can be read without JavaScript.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndexHtml, buildTeachersHtml, INDEX_PATH, TEACHERS_PATH } from '../scripts/build-landing.mjs';

const html = readFileSync(INDEX_PATH, 'utf8');

test('index.html contains the landing page before any script runs', () => {
  assert.match(html, /<h1 class="landing-headline">One place for families and the teachers they trust/);
  assert.match(html, /Are you a teacher, coach or centre\?/);
  assert.match(html, /href="\/for-teachers"/);
  assert.match(html, /href="\/list-centre"/);
  assert.match(html, /Book free demo/);
  assert.match(html, /free 30-day pilot/i);
  // Pricing is shared one-to-one, never on the public page.
  assert.doesNotMatch(html, /₹\s?\d/);
  assert.match(html, /href="\/privacy"/);
});

test('index.html landing matches js/home-landing.js (run `npm run build:landing` if this fails)', () => {
  assert.equal(html, buildIndexHtml(html));
});

test('index.html has no developer notes or local addresses', () => {
  for (const s of ['start.bat', '127.0.0.1', 'rponnuru', 'tutor-hub', 'Export Data']) {
    assert.ok(!html.includes(s), `index.html should not contain ${s}`);
  }
});

test('for-teachers.html matches the teachers page (run `npm run build:landing` if this fails)', () => {
  const teachers = readFileSync(TEACHERS_PATH, 'utf8');
  assert.equal(teachers, buildTeachersHtml(html));
  assert.match(teachers, /Get found by parents\. Run your centre without the chase\./);
  assert.match(teachers, /href="\/list-centre"/);
  assert.match(teachers, /<link rel="canonical" href="https:\/\/www\.tutorsala\.com\/for-teachers">/);
});
