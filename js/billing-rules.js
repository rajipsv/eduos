// Pure billing date rules, shared by the browser and the tests.

export const LATE_INVOICE_GRACE_DAYS = 5;

/** A voided invoice no longer counts, so the centre can void a wrong invoice and make a new one. */
export function countsForPeriod(invoice) {
  return Boolean(invoice) && invoice.status !== 'void';
}

function lastDay(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function plusDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Due date for a monthly invoice: the batch's due day in that month. If that day has already
 * passed when the invoice is made (e.g. made on the 27th, due on the 5th), the parent gets
 * `graceDays` from today instead, so a new invoice is never overdue the moment it exists.
 */
export function invoiceDueDate(year, month, dueDay, today, graceDays = LATE_INVOICE_GRACE_DAYS) {
  const day = Math.min(Number(dueDay) || 5, lastDay(year, month));
  const due = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (today && due < today) return plusDays(today, graceDays);
  return due;
}
