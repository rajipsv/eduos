// Parent communication fixes (Nov 2026 live test): phone numbers, duplicate test results,
// feedback alerts, invoice due dates, friendly labels, and replies to parent messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPhone,
  messageLabel,
  channelLabel,
  marksToNotify,
  FEEDBACK_AUTOMATION,
  sortInquiries,
  isInquiryOpen,
} from '../js/comm-rules.js';
import { invoiceDueDate, countsForPeriod } from '../js/billing-rules.js';
import { mergeInquiryReplies, writeMode } from '../js/sync-rules.js';

test('a number typed with its own country code keeps it (was: +1 512 351 2049 -> 9115123512049)', () => {
  assert.equal(formatPhone('+1 512 351 2049', '+91'), '15123512049');
  assert.equal(formatPhone('+44 20 7946 0958', '+91'), '442079460958');
  assert.equal(formatPhone('001 512 351 2049', '+91'), '15123512049');
});

test('local numbers get the centre default code, once', () => {
  assert.equal(formatPhone('98765 43210', '+91'), '919876543210');
  assert.equal(formatPhone('919876543210', '+91'), '919876543210', 'already has 91');
  assert.equal(formatPhone('09876543210', '+91'), '919876543210', 'leading 0 dropped');
  // A 10-digit Indian mobile that happens to start with 91 still needs the code.
  assert.equal(formatPhone('9123456789', '+91'), '919123456789');
  assert.equal(formatPhone('5123512049', '+1'), '15123512049');
  assert.equal(formatPhone('', '+91'), '');
});

test('parents see friendly labels, not internal codes', () => {
  assert.equal(messageLabel('parent_inquiry_ack'), 'Confirmation');
  assert.equal(messageLabel('test_result'), 'Test result');
  assert.equal(messageLabel('fee_due'), 'Fee reminder');
  assert.equal(messageLabel('something_new'), 'Something new');
  assert.equal(messageLabel(undefined), 'Update');
  assert.equal(channelLabel('whatsapp'), 'WhatsApp');
  assert.equal(channelLabel(undefined), 'WhatsApp');
});

test('only new or changed marks are sent to parents', () => {
  assert.deepEqual(marksToNotify({ a: 82, b: 74, c: 68 }, {}), ['a', 'b', 'c']);
  assert.deepEqual(marksToNotify({ a: 82, b: 74, c: 68 }, { a: 82, b: 74, c: 68 }), [], 'nothing twice');
  assert.deepEqual(marksToNotify({ a: 82, b: 80, c: 68 }, { a: 82, b: 74, c: 68 }), ['b'], 'only the changed mark');
  assert.deepEqual(marksToNotify({ a: 82, d: 90 }, { a: 82 }), ['d'], 'a newly added student');
  assert.deepEqual(marksToNotify({ a: null }, {}), [], 'blank marks are skipped');
});

test('teacher feedback has an automation, so parents are actually told', () => {
  assert.equal(FEEDBACK_AUTOMATION.eventKey, 'feedback');
  assert.equal(FEEDBACK_AUTOMATION.enabled, true);
  assert.ok(FEEDBACK_AUTOMATION.channels.includes('whatsapp'));
  assert.equal(FEEDBACK_AUTOMATION.templateId, 'tpl_fb');
});

test('parent inbox: unanswered first, newest first', () => {
  const list = [
    { id: 'old-open', createdAt: '2026-11-20T10:00:00Z', replies: [] },
    { id: 'answered', createdAt: '2026-11-27T10:00:00Z', replies: [{ message: 'ok' }] },
    { id: 'new-open', createdAt: '2026-11-26T10:00:00Z' },
  ];
  assert.deepEqual(
    sortInquiries(list).map((q) => q.id),
    ['new-open', 'old-open', 'answered'],
  );
  assert.equal(isInquiryOpen(list[0]), true);
  assert.equal(isInquiryOpen(list[1]), false);
});

test('an invoice made after its due day is not overdue the moment it exists', () => {
  assert.equal(invoiceDueDate(2026, 11, 5, '2026-11-27'), '2026-12-02', 'made on the 27th: 5 days from today');
  assert.equal(invoiceDueDate(2026, 11, 5, '2026-11-01'), '2026-11-05', 'made before the due day: unchanged');
  assert.equal(invoiceDueDate(2026, 12, 5, '2026-11-27'), '2026-12-05', 'next month: unchanged');
  assert.equal(invoiceDueDate(2026, 2, 31, '2026-02-01'), '2026-02-28', 'clamped to the last day');
  assert.equal(invoiceDueDate(2026, 11, 5, '2026-11-05'), '2026-11-05', 'due today is fine');
});

test('teachers may reply to parent messages, but never change them', () => {
  assert.equal(writeMode('teacher', 'parentInquiries'), 'merge');
  assert.equal(writeMode('family', 'parentInquiries'), 'create');
  const stored = { id: 'q1', studentId: 's1', message: 'I will pay in 2 days', status: 'sent', replies: [] };
  const incoming = {
    ...stored,
    message: 'edited by teacher',
    replies: [
      { id: 'r1', at: '2026-11-27T11:00:00Z', byRole: 'center_admin', byName: 'Anita', message: '  Thank you!  ' },
    ],
  };
  const next = mergeInquiryReplies(stored, incoming);
  assert.equal(next.message, 'I will pay in 2 days', 'the parent text never changes');
  assert.equal(next.status, 'answered');
  assert.equal(next.replies.length, 1);
  assert.equal(next.replies[0].message, 'Thank you!');
  assert.equal(next.replies[0].byRole, 'teacher', 'a teacher cannot pose as the admin');
  assert.equal(mergeInquiryReplies(next, { ...next, replies: [] }), next, 'replies cannot be removed');
  assert.equal(mergeInquiryReplies(stored, { replies: [{ message: '   ' }] }), stored, 'blank replies are ignored');
});

test('a voided invoice does not stop a new one for the same month', () => {
  assert.equal(countsForPeriod({ status: 'void' }), false);
  for (const status of ['draft', 'sent', 'overdue', 'payment_reported', 'paid']) {
    assert.equal(countsForPeriod({ status }), true, status);
  }
  assert.equal(countsForPeriod(undefined), false);
});
