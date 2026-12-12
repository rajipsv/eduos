// School outreach rules (js/school-outreach.js): names, numbers, message and the daily limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { principalName, schoolName, schoolMessage, schoolMobile, indiaDayStart, DAILY_SCHOOL_LIMIT } from '../js/school-outreach.js';

test('principal and school names read naturally', () => {
  assert.equal(principalName('MRS. K SUNITHA RAO'), 'Mrs. K Sunitha Rao');
  assert.equal(principalName('dr ravi kumar'), 'Dr. Ravi Kumar');
  assert.equal(principalName(''), 'Principal');
  assert.equal(principalName('NA'), 'Principal');
  assert.equal(schoolName("ST. JOHN'S HIGH SCHOOL"), "St. John's High School");
});

test('the message fills in the principal and school', () => {
  const msg = schoolMessage('Dear {principal}, about {school}.', { principal: 'MR. A RAO', name: 'DELHI PUBLIC SCHOOL' });
  assert.equal(msg, 'Dear Mr. A Rao, about Delhi Public School.');
  assert.match(schoolMessage('', { principal: '', name: 'X' }), /^Dear Principal,/);
});

test('only real Indian mobiles are used, with 91 added', () => {
  assert.equal(schoolMobile('040-23456789, 9876543210'), '919876543210');
  assert.equal(schoolMobile('+91 98765 43210'), '919876543210');
  assert.equal(schoolMobile('09876543210'), '919876543210');
  assert.equal(schoolMobile('040-23456789'), '');
  assert.equal(schoolMobile('1234567890'), '');
});

test('the daily limit resets at midnight India time', () => {
  assert.equal(DAILY_SCHOOL_LIMIT, 20);
  // 11 Dec 2026 20:00 UTC is 12 Dec 01:30 in India: the day starts 11 Dec 18:30 UTC.
  assert.equal(indiaDayStart(new Date('2026-12-11T20:00:00Z')).toISOString(), '2026-12-11T18:30:00.000Z');
});
