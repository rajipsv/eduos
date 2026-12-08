// "List my centre free" form: server-side checks (server/inbound-leads.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateListingBody } from '../server/inbound-leads.js';

const good = {
  kind: 'listing',
  center_name: 'Swara Music School',
  contact_name: 'Lakshmi S',
  phone: '+91 98765 43210',
  city: 'Hyderabad',
  mode: 'both',
  subjects: 'Carnatic vocal, veena',
  consent: 'on',
};

test('a complete listing is accepted and marked as a listing', () => {
  const { lead, error } = validateListingBody({ ...good, sample_link: 'https://instagram.com/p/abc' });
  assert.equal(error, undefined);
  assert.equal(lead.kind, 'listing');
  assert.equal(lead.stage, 'inquiry');
  assert.equal(lead.centerName, 'Swara Music School');
  assert.equal(lead.firstName, 'Lakshmi');
  assert.ok(lead.consentAt);
});

test('consent and the core fields are required', () => {
  const r = validateListingBody({ ...good, consent: undefined, subjects: '' });
  assert.equal(r.error, 'missing_fields');
  assert.deepEqual(r.fields.sort(), ['consent', 'subjects']);
});

test('bad mode, phone, email or link are rejected', () => {
  assert.equal(validateListingBody({ ...good, mode: 'anywhere' }).error, 'invalid_mode');
  assert.equal(validateListingBody({ ...good, phone: '12345' }).error, 'invalid_phone');
  assert.equal(validateListingBody({ ...good, email: 'nope' }).error, 'invalid_email');
  assert.equal(validateListingBody({ ...good, sample_link: 'javascript:alert(1)' }).error, 'invalid_link');
});

test('the hidden spam field is ignored quietly', () => {
  assert.equal(validateListingBody({ ...good, website: 'spam.example' }).honeypot, true);
});

// Approving a listing: the public centre it becomes (server/services/listings.js).
import { listingToCenter, slugify } from '../server/services/listings.js';

test('slugs are simple, readable and never empty', () => {
  assert.equal(slugify('Swara Music School'), 'swara-music-school');
  assert.equal(slugify('Śrī Nāda Kalā'), 'sri-nada-kala');
  assert.equal(slugify('!!!'), 'centre');
});

test('a listing becomes a public, login-free centre with no private contact details', () => {
  const { lead } = validateListingBody({ ...good, languages: 'Telugu, English', ages: '5-12', email: 'l@example.com' });
  const c = listingToCenter(lead, { id: 'center_x', slug: 'swara-music-school', now: '2026-12-07T10:00:00Z' });
  assert.equal(c.plan, 'listing');
  assert.equal(c.listingOnly, true);
  assert.equal(c.ownerUserId, null);
  assert.deepEqual(c.publicSubjects, ['Carnatic vocal', 'veena']);
  assert.match(c.publicTagline, /Online and in-person classes · Teaches in Telugu, English · Ages 5-12/);
  assert.equal(c.phone, undefined);
  assert.equal(c.email, undefined);
  assert.equal(c.listingLeadId, lead.id);
});

// Public centre pages (server/services/centre-page.js).
import { renderCentrePage, pageTitle } from '../server/services/centre-page.js';

const publicCentre = {
  id: 'center_x', slug: 'swara-music-school', name: 'Swara Music School', city: 'Hyderabad',
  publicSubjects: ['Carnatic vocal', 'veena'], publicTagline: 'Online and in-person classes',
  mode: 'both', languages: 'Telugu, English', ages: '5-12', slots: 'Sat mornings',
  sampleLink: 'https://instagram.com/p/abc', reviewCount: 0, phone: '9999999999',
};

test('a centre page has a Google-friendly title, canonical link and share preview', () => {
  assert.equal(pageTitle(publicCentre), 'Swara Music School – Carnatic vocal, veena classes – in Hyderabad | Tutor Śālā');
  const html = renderCentrePage(publicCentre);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.tutorsala\.com\/c\/swara-music-school">/);
  assert.match(html, /<meta property="og:title" content="Swara Music School/);
  assert.match(html, /Request a free trial/);
  assert.match(html, /New on Tutor Śālā/);
  assert.match(html, /href="\/list-centre"/);
});

test('a centre page never shows the phone number and escapes what teachers typed', () => {
  const html = renderCentrePage({ ...publicCentre, name: 'A <script>alert(1)</script> Academy', sampleLink: 'javascript:alert(1)' });
  assert.doesNotMatch(html, /9999999999/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /javascript:alert/);
});

test('the "teaches abroad" answer is kept and shown on the public page', () => {
  const { lead } = validateListingBody({ ...good, abroad: 'on' });
  assert.equal(lead.teachesAbroad, true);
  assert.equal(validateListingBody(good).lead.teachesAbroad, false);
  const c = listingToCenter(lead, { id: 'center_y', slug: 'swara', now: '2026-12-08T10:00:00Z' });
  assert.equal(c.teachesAbroad, true);
  assert.match(renderCentrePage({ ...publicCentre, teachesAbroad: true }), /Teaches students abroad/);
  assert.doesNotMatch(renderCentrePage(publicCentre), /Teaches students abroad/);
});
