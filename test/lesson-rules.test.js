// Lesson plans are marked delivered automatically when attendance is saved for that class.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classWasHeld, plansDeliveredByAttendance } from '../js/lesson-rules.js';

const plans = [
  { id: 'a', batchId: 'b1', date: '2026-11-30', status: 'ready' },
  { id: 'b', batchId: 'b1', date: '2026-11-30', status: 'draft' },
  { id: 'c', batchId: 'b1', date: '2026-11-30', status: 'delivered' },
  { id: 'd', batchId: 'b1', date: '2026-12-01', status: 'ready' },
  { id: 'e', batchId: 'b2', date: '2026-11-30', status: 'ready' },
];

test('a class is held when anyone was present or late', () => {
  assert.equal(classWasHeld({ s1: 'absent', s2: 'late' }), true);
  assert.equal(classWasHeld({ s1: 'present' }), true);
  assert.equal(classWasHeld({ s1: 'absent', s2: 'absent' }), false);
  assert.equal(classWasHeld({}), false);
  assert.equal(classWasHeld(undefined), false);
});

test('only plans for the same batch and date that are not yet delivered', () => {
  const ids = plansDeliveredByAttendance(plans, 'b1', '2026-11-30', { s1: 'present' }).map((p) => p.id);
  assert.deepEqual(ids, ['a', 'b']);
});

test('nothing is marked when everyone was absent', () => {
  assert.deepEqual(plansDeliveredByAttendance(plans, 'b1', '2026-11-30', { s1: 'absent' }), []);
});

test('missing batch, date or plans is safe', () => {
  assert.deepEqual(plansDeliveredByAttendance(plans, '', '2026-11-30', { s1: 'present' }), []);
  assert.deepEqual(plansDeliveredByAttendance(plans, 'b1', '', { s1: 'present' }), []);
  assert.deepEqual(plansDeliveredByAttendance(undefined, 'b1', '2026-11-30', { s1: 'present' }), []);
});
