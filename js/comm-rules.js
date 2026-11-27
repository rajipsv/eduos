// Pure helpers for parent communication, shared by the browser and the tests.

/**
 * Digits for WhatsApp (no plus sign). A number typed with its own country code (+1 512…, 0044…)
 * keeps it; a local number gets the center's default code. A leading 0 (trunk prefix) is dropped.
 */
export function formatPhone(phone, countryCode = '+91') {
  const raw = String(phone ?? '').trim();
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (raw.startsWith('+')) return digits;
  if (raw.startsWith('00')) return digits.slice(2);
  const code = String(countryCode || '+91').replace(/\D/g, '') || '91';
  digits = digits.replace(/^0+/, '');
  // Already has the default code: longer than a 10-digit national number.
  if (digits.startsWith(code) && digits.length > 10) return digits;
  return code + digits;
}

/** What parents and staff see instead of internal message type codes. */
export const MESSAGE_LABELS = {
  general: 'Update',
  attendance: 'Attendance',
  attendance_absent: 'Absence alert',
  attendance_late: 'Late arrival',
  test_result: 'Test result',
  fee_due: 'Fee reminder',
  fee_overdue: 'Fee overdue',
  fee_payment_reported: 'Payment reported',
  feedback: 'Teacher feedback',
  homework_due: 'Homework reminder',
  class_upcoming: 'Class reminder',
  intervention: 'Support plan',
  parent_summary: 'Progress summary',
  parent_inquiry: 'Parent message',
  parent_inquiry_ack: 'Confirmation',
  parent_inquiry_reply: 'Reply from the centre',
};

const CHANNEL_LABELS = { whatsapp: 'WhatsApp', email: 'Email', sms: 'SMS', push: 'App', voice: 'Voice' };

export function messageLabel(type) {
  if (!type) return MESSAGE_LABELS.general;
  if (MESSAGE_LABELS[type]) return MESSAGE_LABELS[type];
  const words = String(type).replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : MESSAGE_LABELS.general;
}

export function channelLabel(channel) {
  return CHANNEL_LABELS[String(channel || 'whatsapp').toLowerCase()] || String(channel);
}

/** Students whose mark is new or changed since parents were last told (`notified` = { studentId: score }). */
export function marksToNotify(marks = {}, notified = {}) {
  return Object.keys(marks).filter((id) => marks[id] != null && notified?.[id] !== marks[id]);
}

/** Teacher feedback had no automation, so "Save & Notify Parent" sent nothing. */
export const FEEDBACK_AUTOMATION = {
  id: 'auto_fb',
  event: 'Teacher feedback posted',
  channels: ['whatsapp'],
  enabled: true,
  templateId: 'tpl_fb',
  eventKey: 'feedback',
};

/** Newest first; unanswered before answered. */
export function sortInquiries(list = []) {
  const when = (q) => q.createdAt || q.date || '';
  return [...list].sort((a, b) => {
    const aOpen = (a.replies || []).length === 0;
    const bOpen = (b.replies || []).length === 0;
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    return when(b).localeCompare(when(a));
  });
}

export function isInquiryOpen(q) {
  return !(q?.replies || []).length;
}
