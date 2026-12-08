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
