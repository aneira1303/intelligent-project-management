const { body } = require('express-validator');
const { Op } = require('sequelize');
const { User, Role, UserSession, UserToken, Email } = require('../models');
const AppError = require('../utils/AppError');
const passwords = require('../utils/passwords');
const tokens = require('../services/tokenService');
const { securityMail } = require('../services/mailService');
const { sha256, randomToken, randomCode, sameText, decrypt, checkTotp } = require('../utils/security');
const { log } = require('../services/activityService');
const sockets = require('../sockets');

const passwordRule = (field) => body(field).isString().isLength({ min: 8, max: 72 })
  .withMessage('Use a password of 8 to 72 characters.').matches(/[A-Za-z]/).matches(/\d/)
  .withMessage('Use at least one letter and one number in the password.');
const emailRule = () => body('email').isEmail().withMessage('Enter a valid email address.').customSanitizer((v) => v.toLowerCase().trim());

const rules = {
  register: [
    body('full_name').isString().trim().isLength({ min: 2, max: 150 }).withMessage('Enter your full name.'),
    emailRule(), passwordRule('password'),
    body('account_type').isIn(['Employee', 'Client']).withMessage('Choose Employee or Client.'),
  ],
  login: [emailRule(), body('password').isString().notEmpty().withMessage('Enter your password.')],
  forgot: [emailRule()],
  reset: [body('token').optional().isString().isLength({ min: 20, max: 200 }), body('email').optional().isEmail().customSanitizer((v) => v.toLowerCase().trim()),
    body('code').optional().isString().trim().matches(/^\d{6}$/).withMessage('Enter the 6-digit code from the email.'), passwordRule('password')],
  token: [body('token').isString().isLength({ min: 20, max: 200 })],
  invite: [body('token').isString().isLength({ min: 20, max: 200 }), passwordRule('password')],
  twoFactor: [body('ticket').isString().isLength({ max: 1000 }), body('code').isString().trim().isLength({ min: 6, max: 20 }).withMessage('Enter the code.')],
  change: [body('current_password').isString().notEmpty().withMessage('Enter your current password.'), passwordRule('new_password')],
};

/** Starts a session: refresh token in an httpOnly cookie, access token in the response. */
async function startSession(req, res, user, sessionId) {
  const id = sessionId || (await tokens.createSession(req, user)).session_id;
  tokens.setRefreshCookie(res, user, id);
  const accessToken = tokens.accessToken(user, id);
  return { access_token: accessToken, user: tokens.publicUser(await tokens.loadUser(user.user_id)) };
}

/** Finishes a login. Emails the owner when the browser has never been used for this account. */
async function completeLogin(req, res, user) {
  const agent = (req.get('user-agent') || 'Unknown').slice(0, 255);
  const before = await UserSession.count({ where: { user_id: user.user_id } });
  const known = before && await UserSession.count({ where: { user_id: user.user_id, user_agent: agent } });
  await user.update({ last_login_at: new Date() });
  await log(req, 'user.logged_in', user.full_name, null, user.user_id);
  if (before && !known) {
    await securityMail(user, {
      subject: 'New login to your account', body: `Your account was used in a new browser.\n\nBrowser: ${agent}\nAddress: ${req.ip}`,
      link: '/profile?tab=security', linkLabel: 'Check your devices', footer: 'If this was not you, change your password now. That signs out every device.',
    });
  }
  return startSession(req, res, user);
}

const makeToken = async (user, purpose, hours) => {
  const token = randomToken();
  await UserToken.destroy({ where: { user_id: user.user_id, purpose } });
  await UserToken.create({ user_id: user.user_id, purpose, token_hash: sha256(token), expires_at: new Date(Date.now() + hours * 3600000) });
  return token;
};
/** Finds the user of a link that is still valid. */
async function userOfToken(token, purpose) {
  const found = await UserToken.findOne({ where: { token_hash: sha256(token), purpose } });
  const user = found && found.expires_at > new Date() ? await User.findOne({ where: { user_id: found.user_id, is_active: true } }) : null;
  if (!user) throw new AppError(400, 'This link is not valid any more. Ask for a new one.');
  return { user, found };
}

async function sendVerification(user) {
  const token = await makeToken(user, 'verify', 48);
  await securityMail(user, { subject: 'Confirm your email address', body: 'Confirm this address to get notifications by email. The link works for 48 hours.', link: `/verify-email?token=${token}`, linkLabel: 'Confirm email', footer: 'If you did not create this account, ignore this email.' });
}
async function sendInvitation(user, inviter) {
  const token = await makeToken(user, 'invite', 72);
  await securityMail(user, { subject: 'You are invited to IPM Platform', body: `${inviter} created an account for you. Choose a password to start. The link works for 3 days.`, link: `/accept-invite?token=${token}`, linkLabel: 'Choose a password' });
}

// Anyone can register, so only the two roles without management rights are offered.
// An administrator gives out the other roles.
async function register(req, res) {
  const { full_name, email, password, account_type } = req.data;
  if (await User.findOne({ where: { email } })) throw new AppError(409, 'An account with this email already exists.');
  const role = await Role.findOne({ where: { role_name: account_type } });
  const created = await User.create({ full_name, email, role_id: role.role_id, password_hash: await passwords.hash(password), email_verified: false });
  const user = await User.findByPk(created.user_id);
  await log(req, 'user.registered', full_name, null, user.user_id);
  await sendVerification(user);
  res.status(201).json(await startSession(req, res, user));
}

async function login(req, res) {
  const user = await User.findOne({ where: { email: req.data.email } });
  const correct = await passwords.matches(req.data.password, user?.password_hash || passwords.DUMMY_HASH);
  if (!user || !correct) throw new AppError(401, 'The email or password is not correct.');
  if (!user.is_active) throw new AppError(403, 'This account is deactivated. Contact your administrator.');
  if (user.totp_enabled) return res.json({ two_factor: true, ticket: tokens.loginTicket(user) });
  return res.json(await completeLogin(req, res, user));
}

/** Checks a code from the app, or uses up one recovery code. */
async function checkSecondFactor(user, code) {
  const step = /^\d{6}$/.test(code) ? checkTotp(decrypt(user.totp_secret), code, Number(user.totp_last_step)) : null;
  if (step) {
    // The condition makes sure that two requests at the same moment cannot use the same code.
    const [used] = await User.update({ totp_last_step: step }, { where: { user_id: user.user_id, totp_last_step: { [Op.lt]: step } } });
    return Boolean(used);
  }
  return Boolean(await UserToken.destroy({ where: { user_id: user.user_id, purpose: 'recovery', token_hash: sha256(`${user.user_id}:${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`) } }));
}

async function twoFactor(req, res) {
  const ticket = tokens.readTicket(req.data.ticket);
  const user = ticket && await User.findOne({ where: { user_id: Number(ticket.sub), is_active: true } });
  if (!user || user.token_version !== ticket.v || !user.totp_enabled) throw new AppError(401, 'This login took too long. Start again.');
  if (!await checkSecondFactor(user, req.data.code)) throw new AppError(422, 'That code is not correct, or it was already used.', { code: 'Not correct, or already used.' });
  res.json(await completeLogin(req, res, user));
}

async function refresh(req, res) {
  const cookie = tokens.readRefreshCookie(req);
  const user = cookie && await tokens.userFromToken(cookie, 'refresh');
  if (!user) {
    tokens.clearRefreshCookie(res);
    throw new AppError(401, 'Please log in.');
  }
  await UserSession.update({ last_seen_at: new Date(), ip_address: req.ip }, { where: { session_id: user.sessionId } });
  res.json(await startSession(req, res, user, user.sessionId));
}

async function logout(req, res) {
  const cookie = tokens.readRefreshCookie(req);
  const user = cookie && await tokens.userFromToken(cookie, 'refresh');
  if (user) await UserSession.update({ revoked_at: new Date() }, { where: { session_id: user.sessionId } });
  tokens.clearRefreshCookie(res);
  res.status(204).end();
}

const me = (req, res) => res.json(tokens.publicUser(req.user));

const RESET_MINUTES = 30;
const RESET_TRIES = 5;

/** Emails a link and a 6-digit code. Either one works, once, for 30 minutes. */
async function sendResetMail(user) {
  const token = randomToken();
  const code = randomCode();
  const expires = new Date(Date.now() + RESET_MINUTES * 60000);
  await user.update({ reset_token_hash: sha256(token), reset_code_hash: sha256(`${user.user_id}:${code}`), reset_token_expires: expires, reset_attempts: 0, reset_sent_at: new Date() });
  await securityMail(user, {
    subject: 'Reset your password', body: `Use the button, or type this code on the reset page. Both work for ${RESET_MINUTES} minutes.`, code,
    link: `/reset-password?token=${token}`, linkLabel: 'Choose a new password', expiresAt: expires,
    footer: 'If you did not ask for this, ignore this email. Your password stays the same.',
  });
}

/** At most one email a minute and five an hour, so nobody can flood an inbox or keep guessing codes. */
async function requestReset(user) {
  if (user.reset_sent_at && Date.now() - user.reset_sent_at < 60000) return;
  const recent = await Email.count({ where: { user_id: user.user_id, subject: 'Reset your password', created_at: { [Op.gt]: new Date(Date.now() - 3600000) } } });
  if (recent < 5) await sendResetMail(user);
}

async function forgotPassword(req, res) {
  const user = await User.findOne({ where: { email: req.data.email, is_active: true } });
  // Not awaited, so the answer takes the same time for every address.
  if (user) requestReset(user).catch((error) => console.error('Reset email:', error.message));
  // The same answer either way, so nobody can find out which emails have accounts.
  res.json({ message: 'If that email has an account, a reset email is on its way. Check your spam folder too.' });
}

async function userForReset({ token, email, code }) {
  const invalid = new AppError(400, 'This code or link is not valid any more. Ask for a new one.');
  const valid = (user) => user && user.is_active && user.reset_token_expires > new Date();
  if (token) {
    const user = await User.findOne({ where: { reset_token_hash: sha256(token) } });
    if (!valid(user)) throw invalid;
    return user;
  }
  const user = email && code ? await User.findOne({ where: { email } }) : null;
  if (!valid(user) || !user.reset_code_hash) throw invalid;
  // The try is counted before the check, in the database, so parallel guesses cannot get around the limit.
  const [allowed] = await User.update({ reset_attempts: user.sequelize.literal('reset_attempts + 1') }, { where: { user_id: user.user_id, reset_attempts: { [Op.lt]: RESET_TRIES } } });
  if (!allowed) throw invalid;
  if (!sameText(user.reset_code_hash, sha256(`${user.user_id}:${code}`))) throw new AppError(400, 'This code is not correct.', { code: 'Not correct.' });
  return user;
}

/** Sets a password, ends every session and tells the owner. */
async function replacePassword(user, password, how) {
  await user.update({
    password_hash: await passwords.hash(password), token_version: user.token_version + 1,
    reset_token_hash: null, reset_code_hash: null, reset_token_expires: null, reset_attempts: 0,
  });
  await UserSession.update({ revoked_at: new Date() }, { where: { user_id: user.user_id, revoked_at: null } });
  sockets.disconnectUser(user.user_id);
  await securityMail(user, { subject: 'Your password was changed', body: `${how} Every device was signed out.`, footer: 'If this was not you, reset your password at once and tell your administrator.' });
}

async function resetPassword(req, res) {
  const user = await userForReset(req.data);
  await replacePassword(user, req.data.password, 'Your password was reset by email.');
  if (!user.email_verified) await user.update({ email_verified: true }); // The email clearly arrived.
  await log(req, 'user.password_reset', user.full_name, null, user.user_id);
  res.json({ message: 'Your password is changed. You can log in now.' });
}

async function verifyEmail(req, res) {
  const { user, found } = await userOfToken(req.data.token, 'verify');
  await user.update({ email_verified: true });
  await found.destroy();
  res.json({ message: 'Your email address is confirmed.' });
}
async function resendVerification(req, res) {
  if (req.user.email_verified) throw new AppError(409, 'Your email address is already confirmed.');
  await sendVerification(req.user);
  res.json({ message: 'Sent. Check your inbox.' });
}
async function acceptInvite(req, res) {
  const { user, found } = await userOfToken(req.data.token, 'invite');
  await user.update({ password_hash: await passwords.hash(req.data.password), email_verified: true });
  await found.destroy();
  await log(req, 'user.joined', user.full_name, null, user.user_id);
  res.json(await startSession(req, res, user));
}

async function changePassword(req, res) {
  if (!await passwords.matches(req.data.current_password, req.user.password_hash)) {
    throw new AppError(422, 'Your current password is not correct.', { current_password: 'Not correct.' });
  }
  const user = await User.findByPk(req.user.user_id);
  await replacePassword(user, req.data.new_password, 'Your password was changed on the Profile page.');
  await log(req, 'user.password_changed', user.full_name);
  res.json(await startSession(req, res, user)); // This browser continues with a new session.
}

module.exports = {
  rules, passwordRule, emailRule, register, login, twoFactor, checkSecondFactor, refresh, logout, me, forgotPassword, resetPassword, changePassword,
  verifyEmail, resendVerification, acceptInvite, sendInvitation, sendResetMail,
};
