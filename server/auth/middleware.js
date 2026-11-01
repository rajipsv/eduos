import { isAuthConfigured } from './config.js';
import { verifyAccessToken, getBearerToken } from './jwt.js';
import { findUserById } from './users.js';
import { isProduction } from '../env.js';
import { CLOSED_SIGN_IN_MESSAGE } from '../../js/center-closure.js';

export function authUnavailable(res) {
  return res.status(503).json({ error: 'auth_not_configured' });
}

/**
 * A closed center's teachers and families can't use the API at all. Its admin can only
 * download the data, so routes allow them with { allowClosedCenter: true }.
 * @param {any} user
 * @param {{ allowClosedCenter?: boolean }} options
 */
export function closedCenterBlocks(user, { allowClosedCenter = false } = {}) {
  if (user?.centerStatus !== 'closed') return null;
  if (user.role === 'center_admin') {
    return allowClosedCenter
      ? null
      : { error: 'center_closed', message: 'This Tutorsala account is closed. You can still download your data.' };
  }
  return { error: 'center_closed', message: CLOSED_SIGN_IN_MESSAGE };
}

export async function authenticateRequest(req, res, options = {}) {
  if (!isAuthConfigured()) {
    // Local demo without JWT secrets runs open; production never does.
    if (isProduction()) {
      res.status(503).json({ error: 'auth_not_configured' });
      return { ok: false };
    }
    return { ok: true, auth: false, user: null, claims: null };
  }

  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'unauthorized' });
    return { ok: false };
  }

  const claims = verifyAccessToken(token, process.env.JWT_SECRET);
  if (!claims?.sub) {
    res.status(401).json({ error: 'invalid_token' });
    return { ok: false };
  }

  const user = await findUserById(claims.sub);
  if (!user) {
    res.status(401).json({ error: 'user_not_found' });
    return { ok: false };
  }

  const blocked = closedCenterBlocks(user, options);
  if (blocked) {
    res.status(403).json(blocked);
    return { ok: false };
  }

  return { ok: true, auth: true, user, claims };
}

export async function requireAuth(req, res) {
  const result = await authenticateRequest(req, res);
  if (!result.ok) return null;
  if (!isAuthConfigured()) return { auth: false, user: null };
  return result;
}
