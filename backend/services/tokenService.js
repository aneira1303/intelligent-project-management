const jwt = require('jsonwebtoken');
const env = require('../config/env');
const crypto = require('crypto');
const { User, Role, UserSession, query } = require('../models');

const REFRESH_COOKIE = 'ipm_refresh';
const sign = (user, sessionId, secret, expiresIn) =>
  jwt.sign({ sub: String(user.user_id), v: user.token_version, sid: sessionId }, secret, { expiresIn, algorithm: 'HS256' });

const accessToken = (user, sessionId) => sign(user, sessionId, env.jwt.accessSecret, env.jwt.accessTtl);
const refreshToken = (user, sessionId) => sign(user, sessionId, env.jwt.refreshSecret, `${env.jwt.refreshDays}d`);

// After the password, a person with two-factor login gets this short-lived ticket instead of a session.
const loginTicket = (user) => jwt.sign({ sub: String(user.user_id), v: user.token_version, use: 'two-factor' }, env.jwt.accessSecret, { expiresIn: '5m', algorithm: 'HS256' });
function readTicket(ticket) {
  try {
    const payload = jwt.verify(ticket, env.jwt.accessSecret, { algorithms: ['HS256'] });
    return payload.use === 'two-factor' ? payload : null;
  } catch {
    return null;
  }
}

const createSession = (req, user) => {
  const now = new Date();
  return UserSession.create({
    session_id: crypto.randomUUID(), user_id: user.user_id, user_agent: (req.get('user-agent') || 'Unknown').slice(0, 255), ip_address: req.ip, created_at: now, last_seen_at: now,
  });
};

const cookieOptions = {
  httpOnly: true,
  sameSite: env.cookieSameSite,
  secure: env.isProduction || env.cookieSameSite === 'none',
  path: '/api/auth',
};
const setRefreshCookie = (res, user, sessionId) =>
  res.cookie(REFRESH_COOKIE, refreshToken(user, sessionId), { ...cookieOptions, maxAge: env.jwt.refreshDays * 86400000 });
const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, cookieOptions);
const readRefreshCookie = (req) => {
  const match = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(REFRESH_COOKIE.length + 1)) : null;
};

/** An active user with role and permissions, or null. */
async function loadUser(userId) {
  const user = await User.findByPk(userId, { include: [{ model: Role, as: 'role' }] });
  if (!user || !user.is_active) return null;
  const permissions = await query(
    `SELECT p.permission_key FROM role_permissions rp JOIN permissions p ON p.permission_id = rp.permission_id WHERE rp.role_id = :role`,
    { role: user.role_id });
  user.permissions = new Set(permissions.map((p) => p.permission_key));
  user.roleName = user.role.role_name;
  user.isClient = user.roleName === 'Client';
  return user;
}

/** Returns the signed-in user, or null if the token is invalid, expired or revoked. */
async function userFromToken(token, type = 'access') {
  let payload;
  try {
    payload = jwt.verify(token, type === 'access' ? env.jwt.accessSecret : env.jwt.refreshSecret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  if (!payload.sid) return null;
  const [user, session] = await Promise.all([loadUser(Number(payload.sub)), UserSession.findByPk(payload.sid)]);
  if (!user || user.token_version !== payload.v || !session || session.revoked_at || session.user_id !== user.user_id) return null;
  user.sessionId = payload.sid;
  return user;
}

const publicUser = (user) => ({
  user_id: user.user_id, full_name: user.full_name, email: user.email, role: user.roleName, job_title: user.job_title, portrait: user.portrait,
  phone: user.phone, skills: user.skills, experience_years: user.experience_years,
  weekly_capacity_hours: user.weekly_capacity_hours, availability_status: user.availability_status,
  email_notifications: user.email_notifications, daily_digest: user.daily_digest, email_verified: user.email_verified,
  two_factor: user.totp_enabled, permissions: [...user.permissions],
});

module.exports = { accessToken, loginTicket, readTicket, createSession, loadUser, setRefreshCookie, clearRefreshCookie, readRefreshCookie, userFromToken, publicUser };
