/** Things a person manages for their own account: devices, two-factor login, API tokens, emails and the calendar link. */
const QRCode = require('qrcode');
const { body } = require('express-validator');
const env = require('../config/env');
const { User, UserSession, UserToken, ApiToken, Email, ReportSchedule } = require('../models');
const AppError = require('../utils/AppError');
const passwords = require('../utils/passwords');
const { sha256, randomToken, encrypt, decrypt, newTotpSecret, checkTotp } = require('../utils/security');
const mail = require('../services/mailService');
const { log } = require('../services/activityService');
const { checkSecondFactor } = require('./authController');
const { visibleProjectIds } = require('../services/accessService');
const sockets = require('../sockets');

const password = () => body('password').isString().notEmpty().withMessage('Enter your password.');
const rules = {
  password: [password()],
  code: [body('code').isString().trim().matches(/^\d{6}$/).withMessage('Enter the 6-digit code from your app.')],
  disable: [password(), body('code').isString().trim().isLength({ min: 6, max: 20 }).withMessage('Enter a code.')],
  token: [body('name').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Enter a name.'), body('read_only').isBoolean().toBoolean(),
    body('days').isInt({ min: 1, max: 365 }).withMessage('Choose 1 to 365 days.').toInt()],
  preferences: [body('email_notifications').optional().isBoolean().toBoolean(), body('daily_digest').optional().isBoolean().toBoolean(),
    ...Object.keys(mail.CATEGORIES).map((c) => body(`categories.${c}`).optional().isBoolean().toBoolean())],
  schedule: [body('report_type').isIn(['performance', 'tasks', 'budget', 'workload', 'productivity', 'risks']), body('frequency').isIn(['Daily', 'Weekly', 'Monthly']),
    body('project_id').optional({ values: 'null' }).isInt().toInt()],
  testMail: [body('to').isEmail().withMessage('Enter a valid email address.')],
};
async function requirePassword(req) {
  if (!await passwords.matches(req.data.password, req.user.password_hash)) throw new AppError(422, 'Your password is not correct.', { password: 'Not correct.' });
}

// Devices -------------------------------------------------------------------
async function sessions(req, res) {
  const rows = await UserSession.findAll({ where: { user_id: req.user.user_id, revoked_at: null }, order: [['last_seen_at', 'DESC']], raw: true });
  const oldest = Date.now() - env.jwt.refreshDays * 86400000;
  res.json(rows.filter((s) => s.last_seen_at > oldest).map(({ user_id, revoked_at, ...s }) => ({ ...s, current: s.session_id === req.user.sessionId })));
}
async function endSession(req, res) {
  const where = { user_id: req.user.user_id, revoked_at: null };
  const all = await UserSession.findAll({ where });
  const ending = all.filter((s) => (req.params.sessionId === 'others' ? s.session_id !== req.user.sessionId : s.session_id === req.params.sessionId));
  if (!ending.length && req.params.sessionId !== 'others') throw new AppError(404, 'Device not found.');
  await Promise.all(ending.map((s) => s.update({ revoked_at: new Date() })));
  ending.forEach((s) => sockets.disconnectSession(s.session_id));
  res.status(204).end();
}

// Two-factor login ------------------------------------------------------------
async function setupTwoFactor(req, res) {
  await requirePassword(req);
  if (req.user.totp_enabled) throw new AppError(409, 'Two-factor login is already on.');
  const secret = newTotpSecret();
  await User.update({ totp_secret: encrypt(secret), totp_last_step: 0 }, { where: { user_id: req.user.user_id } });
  const url = `otpauth://totp/Project%20Platform:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=Project%20Platform`;
  res.json({ secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
}
async function enableTwoFactor(req, res) {
  const { user } = req;
  if (user.totp_enabled || !user.totp_secret) throw new AppError(409, 'Start the setup again.');
  const step = checkTotp(decrypt(user.totp_secret), req.data.code);
  if (!step) throw new AppError(422, 'That code is not correct.', { code: 'Not correct. Check the time on your phone.' });
  const codes = Array.from({ length: 8 }, () => randomToken().slice(0, 10));
  await UserToken.destroy({ where: { user_id: user.user_id, purpose: 'recovery' } });
  await UserToken.bulkCreate(codes.map((code) => ({ user_id: user.user_id, purpose: 'recovery', token_hash: sha256(`${user.user_id}:${code}`), expires_at: new Date('2100-01-01') })));
  await User.update({ totp_enabled: true, totp_last_step: step }, { where: { user_id: user.user_id } });
  await mail.securityMail(user, { subject: 'Two-factor login is on', body: 'You now need a code from your phone when you log in.', footer: 'If this was not you, change your password now.' });
  await log(req, 'user.two_factor_on', user.full_name);
  res.json({ recovery_codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`) });
}
async function disableTwoFactor(req, res) {
  await requirePassword(req);
  if (!req.user.totp_enabled) throw new AppError(409, 'Two-factor login is already off.');
  if (!await checkSecondFactor(req.user, req.data.code)) throw new AppError(422, 'That code is not correct.', { code: 'Not correct, or already used.' });
  await User.update({ totp_enabled: false, totp_secret: null }, { where: { user_id: req.user.user_id } });
  await UserToken.destroy({ where: { user_id: req.user.user_id, purpose: 'recovery' } });
  await mail.securityMail(req.user, { subject: 'Two-factor login is off', body: 'Your password is now enough to log in.', footer: 'If this was not you, change your password now.' });
  await log(req, 'user.two_factor_off', req.user.full_name);
  res.status(204).end();
}

// API tokens --------------------------------------------------------------------
const listTokens = async (req, res) => res.json(await ApiToken.findAll({ where: { user_id: req.user.user_id }, attributes: { exclude: ['token_hash', 'user_id'] }, order: [['api_token_id', 'DESC']] }));
async function createToken(req, res) {
  const token = `ipm_${randomToken()}`;
  await ApiToken.create({ user_id: req.user.user_id, name: req.data.name, read_only: req.data.read_only, token_hash: sha256(token), expires_at: new Date(Date.now() + req.data.days * 86400000) });
  await log(req, 'user.api_token', req.data.name);
  res.status(201).json({ token });
}
async function removeToken(req, res) {
  if (!await ApiToken.destroy({ where: { api_token_id: req.params.id, user_id: req.user.user_id } })) throw new AppError(404, 'Token not found.');
  res.status(204).end();
}

// Emails --------------------------------------------------------------------------
const emailSettings = (req, res) => res.json({
  email_notifications: req.user.email_notifications, daily_digest: req.user.daily_digest, email_verified: req.user.email_verified,
  categories: mail.preferences(req.user), labels: mail.CATEGORIES, provider: mail.provider(),
  address: req.user.email, has_mailbox: !mail.noMailbox(req.user.email),
});
async function saveEmailSettings(req, res) {
  const { categories = {}, ...data } = req.data;
  await User.update({ ...data, email_preferences: { ...mail.preferences(req.user), ...categories } }, { where: { user_id: req.user.user_id } });
  res.status(204).end();
}
async function emailLog(req, res) {
  const rows = await Email.findAll({ attributes: { exclude: ['text_body', 'html_body', 'attachment_data'] }, order: [['email_id', 'DESC']], limit: 200 });
  res.json({ provider: mail.provider(), emails: rows });
}
async function testMail(req, res) {
  const id = await mail.sendMail({ user: req.user, to: req.data.to, category: 'test', subject: 'Test email', body: 'If you can read this, email works.' });
  await mail.settle();
  const { status, last_error } = await Email.findByPk(id);
  res.json({ status, last_error });
}
async function retryMail(req, res) {
  const [count] = await Email.update({ status: 'Queued', attempts: 0, next_attempt_at: new Date(Date.now() - 1000) }, { where: { email_id: req.params.id, status: 'Failed' } });
  if (!count) throw new AppError(409, 'Only failed emails can be sent again.');
  await mail.deliver(Number(req.params.id));
  res.status(204).end();
}

// Calendar link and scheduled reports ------------------------------------------------
async function calendarLink(req, res) {
  const token = randomToken();
  await User.update({ calendar_token_hash: sha256(token) }, { where: { user_id: req.user.user_id } });
  res.json({ path: `/api/calendar/${token}.ics` });
}
async function removeCalendarLink(req, res) {
  await User.update({ calendar_token_hash: null }, { where: { user_id: req.user.user_id } });
  res.status(204).end();
}
const schedules = async (req, res) => res.json(await ReportSchedule.findAll({ where: { user_id: req.user.user_id } }));
async function createSchedule(req, res) {
  if (req.data.report_type === 'budget' && !req.user.permissions.has('budget.view')) throw new AppError(403, 'You do not have permission to see budgets.');
  if (req.data.project_id && !(await visibleProjectIds(req.user, 'lead')).includes(req.data.project_id)) throw new AppError(404, 'Project not found.');
  res.status(201).json(await ReportSchedule.create({ ...req.data, user_id: req.user.user_id }));
}
async function removeSchedule(req, res) {
  if (!await ReportSchedule.destroy({ where: { schedule_id: req.params.id, user_id: req.user.user_id } })) throw new AppError(404, 'Not found.');
  res.status(204).end();
}

module.exports = {
  rules, sessions, endSession, setupTwoFactor, enableTwoFactor, disableTwoFactor, listTokens, createToken, removeToken, emailSettings, saveEmailSettings,
  emailLog, testMail, retryMail, calendarLink, removeCalendarLink, schedules, createSchedule, removeSchedule,
};
