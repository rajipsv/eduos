// Shape checks in server/validation.js. Pins which inputs are accepted or rejected
// (and the "path: message" error form) so a zod upgrade can't change them silently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSyncRequest, checkRecord, parseSubscriptionUpdate } from '../server/validation.js';

test('sync envelope: accepts valid changes, drops unknown keys, rejects bad input', () => {
  const ok = parseSyncRequest({
    changes: [{ collection: 'students', id: 's1', op: 'upsert', data: { a: 1 }, baseVersion: 2, extra: 1 }],
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.changes[0], {
    collection: 'students',
    id: 's1',
    op: 'upsert',
    data: { a: 1 },
    baseVersion: 2,
  });

  for (const bad of [
    {},
    { changes: [{ collection: 'nope', id: 's1', op: 'upsert' }] },
    { changes: [{ collection: 'students', id: 's1', op: 'upsert', data: [1] }] },
    { changes: [{ collection: 'students', id: '', op: 'upsert' }] },
    { changes: [{ collection: 'students', id: 's1', op: 'upsert', baseVersion: -1 }] },
  ]) {
    const r = parseSyncRequest(bad);
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal(typeof r.error, 'string');
    assert.ok(r.error.length > 0);
  }
});

test('records: valid ones pass (extra fields kept), invalid ones name the field', () => {
  assert.equal(checkRecord('students', { id: 's1', name: 'A', anything: { b: 1 } }), null);
  assert.equal(
    checkRecord('attendance', { id: 'a', batchId: 'b', date: '2026-01-01', records: { s1: 'present' } }),
    null,
  );
  assert.equal(checkRecord('tests', { id: 'a', batchId: 'b', name: 'T', marks: { s1: 5, s2: null, s3: 'AB' } }), null);
  assert.equal(checkRecord('assignments', { id: 'a', batchId: 'b', submissions: { s1: { x: 1 } } }), null);
  assert.equal(
    checkRecord('teachers', {
      id: 't',
      name: 'T',
      profileDraft: null,
      publicProfile: { sections: [] },
      profileStatus: 'draft',
    }),
    null,
  );
  assert.equal(checkRecord('unknownCollection', { id: 'x' }), null);

  const cases = [
    ['students', { id: 's1' }, /^name: /],
    ['students', { id: 's1', name: 'x'.repeat(201) }, /^name: /],
    ['students', { id: 's1', name: 5 }, /^name: /],
    ['attendance', { id: 'a', batchId: 'b', date: 'd', records: { s1: 5 } }, /^records\.s1: /],
    ['attendance', { id: 'a', batchId: 'b', date: 'd', records: ['x'] }, /^records: /],
    ['tests', { id: 'a', batchId: 'b', name: 'T', marks: { s1: true } }, /^marks\.s1: /],
    ['assignments', { id: 'a', batchId: 'b', submissions: { s1: 3 } }, /^submissions\.s1: /],
    ['teachers', { id: 't', name: 'T', profileStatus: 'zz' }, /^profileStatus: /],
    ['tutorReviews', { id: 'r', teacherId: 't', studentId: 's', rating: 6, status: 'visible' }, /^rating: /],
    ['tutorReviews', { id: 'r', teacherId: 't', studentId: 's', rating: 2.5, status: 'visible' }, /^rating: /],
    ['batches', { id: 'b', name: 'B', sessions: [{ id: 'x' }, { nope: 1 }] }, /^sessions\.1\.id: /],
  ];
  for (const [collection, data, expected] of cases) {
    assert.match(checkRecord(collection, data) || '', expected, `${collection} ${JSON.stringify(data)}`);
  }
  assert.equal(
    checkRecord('teachers', {
      id: 't',
      name: 'T',
      profileDraft: { sections: [{ id: 's', title: 'x', items: [{ id: 'i', text: 'a', link: 'ftp://x' }] }] },
    }),
    'profileDraft.sections.0.items.0.link: link must start with http:// or https://',
  );
  assert.equal(checkRecord('students', []), 'record must be an object');
});

test('subscription update: strict keys, real dates, defaults filled in', () => {
  const ok = parseSubscriptionUpdate({ plan: 'starter', payment: { date: '2026-01-02', amount: 100, method: 'UPI' } });
  assert.deepEqual(ok, {
    ok: true,
    value: { plan: 'starter', payment: { date: '2026-01-02', amount: 100, method: 'UPI', reference: '', note: '' } },
  });
  assert.deepEqual(parseSubscriptionUpdate({ studentLimit: null, paidUntil: null }), {
    ok: true,
    value: { studentLimit: null, paidUntil: null },
  });

  assert.deepEqual(parseSubscriptionUpdate({}), { ok: false, error: 'nothing to change' });
  assert.deepEqual(parseSubscriptionUpdate({ pilotEndsAt: '2026-02-30' }), {
    ok: false,
    error: 'pilotEndsAt: dates must be real days written as YYYY-MM-DD',
  });
  for (const [body, prefix] of [
    [{ plan: 'starter', bogus: 1 }, ''],
    [{ plan: 'zzz' }, 'plan: '],
    [{ payment: { date: '2026-01-02', amount: 100, method: 'UPI', x: 1 } }, 'payment: '],
    [{ payment: { date: '2026-01-02', amount: -1, method: 'UPI' } }, 'payment.amount: '],
    [{ studentLimit: 1.5 }, 'studentLimit: '],
  ]) {
    const r = parseSubscriptionUpdate(body);
    assert.equal(r.ok, false, JSON.stringify(body));
    assert.ok(r.error.startsWith(prefix) && r.error.length > prefix.length, r.error);
  }
});
