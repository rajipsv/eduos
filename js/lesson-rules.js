// Pure lesson-plan rules, shared by the browser and the tests.

const HELD = new Set(['present', 'late']);

/** A class counts as held when at least one student was marked present or late. */
export function classWasHeld(records) {
  return Object.values(records || {}).some((status) => HELD.has(status));
}

/**
 * Lesson plans that saving attendance should mark as delivered: same batch, same date,
 * not yet delivered, and only when the class was actually held.
 */
export function plansDeliveredByAttendance(plans, batchId, date, records) {
  if (!batchId || !date || !classWasHeld(records)) return [];
  return (plans || []).filter((p) => p.batchId === batchId && p.date === date && p.status !== 'delivered');
}
