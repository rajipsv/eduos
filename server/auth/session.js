import { closureInfo } from '../../js/center-closure.js';

export function buildClientSession(user, centerOverride = null) {
  const center = centerOverride || (user.centerId ? { id: user.centerId, name: null } : null);
  const centerName = centerOverride?.name || center?.name || null;

  return {
    userId: user.id,
    role: user.role,
    name: user.name,
    email: user.email,
    centerId: user.centerId || null,
    centerName,
    branchId: null,
    branchName: null,
    linkedTeacherId: user.linkedTeacherId || null,
    linkedStudentId: user.linkedStudentId || null,
    linkedStudentIds: user.linkedStudentIds || null,
    familyView: user.role === 'family' ? 'parent' : null,
    activeStudentId: null,
    viewCenterId: null,
  };
}

export function buildClientSessionFromDbUser(user, center) {
  const session = buildClientSession(user, user.centerId ? { id: user.centerId, name: center?.name || null } : null);
  // A closed center's admin sees only the "account closed" page with a download button.
  if (center?.status === 'closed') {
    const info = closureInfo(center);
    Object.assign(session, { centerStatus: 'closed', centerClosedAt: info.closedAt, centerDeleteAfter: info.deleteAfter });
  }
  return session;
}

// Shared with the browser so both apply the same rules.
export { validatePassword } from '../../js/account-rules.js';
