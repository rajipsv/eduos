// Closing a center's account. Shared by the browser and the server.
// A closed center keeps its data for RETENTION_DAYS so its admin can download it; after
// that it is deleted (see server/services/center-account.js).

export const RETENTION_DAYS = 90;
export const SUPPORT_EMAIL = 'hello@tutorsala.com';

// Shown to teachers and families of a closed center when they try to sign in.
export const CLOSED_SIGN_IN_MESSAGE =
  "This tuition center's Tutorsala account has been closed. Please contact your center.";

/** When the data of a center closed at `closedAt` may be deleted (ISO timestamp). */
export function deleteAfterFor(closedAt) {
  return new Date(new Date(closedAt).getTime() + RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Where a center stands: { closed, closedAt, deleteAfter, canReopen, canPurge }.
 * @param {any} center
 * @param {Date} [now]
 */
export function closureInfo(center, now = new Date()) {
  const closed = center?.status === 'closed';
  const closedAt = closed ? center.closedAt || null : null;
  const deleteAfter = closed ? center.deleteAfter || (closedAt ? deleteAfterFor(closedAt) : null) : null;
  const due = Boolean(deleteAfter) && new Date(deleteAfter).getTime() <= now.getTime();
  return { closed, closedAt, deleteAfter, canReopen: closed && !due, canPurge: closed && due };
}

/** Typed confirmation: the center's name, ignoring case and spaces at the ends. */
export function confirmsName(typed, name) {
  const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(typed) !== '' && norm(typed) === norm(name);
}
