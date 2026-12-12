// Owner pipeline WhatsApp button: messages the lead's own number, with the right text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waNumber, leadWhatsAppText } from '../js/platform-views.js';

test('WhatsApp goes to the lead, with India code added to 10-digit numbers', () => {
  assert.equal(waNumber('98765 43210'), '919876543210');
  assert.equal(waNumber('+91 98765-43210'), '919876543210');
  assert.equal(waNumber('098765 43210'), '919876543210');
  assert.equal(waNumber('+1 512 555 0100'), '15125550100');
  assert.equal(waNumber('12345'), '');
  assert.equal(waNumber(''), '');
});

test('a listing gets its page link only after approval', () => {
  const lead = { kind: 'listing', firstName: 'Lakshmi', centerName: 'Swara Music' };
  assert.match(leadWhatsAppText(lead, 'https://www.tutorsala.com'), /will send your page link here shortly/);
  const listed = { ...lead, listedSlug: 'swara-music' };
  assert.match(leadWhatsAppText(listed, 'https://www.tutorsala.com'), /https:\/\/www\.tutorsala\.com\/c\/swara-music/);
  assert.match(leadWhatsAppText({ firstName: 'Ravi', centerName: 'X' }, ''), /demo request for X/);
});
