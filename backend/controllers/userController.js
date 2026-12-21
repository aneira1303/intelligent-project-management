const { body } = require('express-validator');
const { User, UserToken, Role, Permission, RolePermission, Project, sequelize, query } = require('../models');
const AppError = require('../utils/AppError');
const passwords = require('../utils/passwords');
const { passwordRule, emailRule, sendInvitation, sendResetMail } = require('./authController');
const { randomToken } = require('../utils/security');
const { publicUser, loadUser } = require('../services/tokenService');
const { log } = require('../services/activityService');
const { securityMail } = require('../services/mailService');
const sockets = require('../sockets');

const AVAILABILITY = ['Available', 'Busy', 'On Leave', 'Offline'];
const profile = [
  body('full_name').optional().isString().trim().isLength({ min: 2, max: 150 }).withMessage('Enter a full name.'),
  body('job_title').optional({ values: 'null' }).isString().trim().isLength({ max: 100 }),
  body('phone').optional({ values: 'null' }).isString().trim().isLength({ max: 30 }),
  body('skills').optional({ values: 'null' }).isString().trim().isLength({ max: 1000 }),
];
const work = [
  body('experience_years').optional().isFloat({ min: 0, max: 60 }).withMessage('Enter years of experience from 0 to 60.').toFloat(),
  body('weekly_capacity_hours').optional().isFloat({ min: 0, max: 80 }).withMessage('Enter weekly hours from 0 to 80.').toFloat(),
];
const rules = {
  profile: [...profile, body('email_notifications').optional().isBoolean().toBoolean(), body('daily_digest').optional().isBoolean().toBoolean(),
    body('portrait').optional({ values: 'null' }).matches(/^p([1-9]|1[0-2])$/).withMessage('Choose a portrait.')],
  availability: [body('availability_status').isIn(AVAILABILITY).withMessage('Choose an availability status.')],
  invite: [body('full_name').isString().trim().isLength({ min: 2, max: 150 }).withMessage('Enter a full name.'), emailRule(),
    body('role_id').isInt().withMessage('Choose a role.').toInt(), body('job_title').optional({ values: 'null' }).isString().trim().isLength({ max: 100 })],
  create: [body('full_name').isString().trim().isLength({ min: 2, max: 150 }).withMessage('Enter a full name.'),
    emailRule(), passwordRule('password'), body('role_id').isInt().withMessage('Choose a role.').toInt(), ...profile.slice(1), ...work],
  update: [emailRule().optional(), ...profile, ...work, body('role_id').optional().isInt().toInt(), body('is_active').optional().isBoolean().toBoolean()],
  permissions: [body('permissions').isArray(), body('permissions.*').isString()],
};

async function list(req, res) {
  const admin = req.user.permissions.has('users.manage');
  const users = await query(
    `SELECT u.user_id, u.full_name, u.job_title, u.skills, u.experience_years, u.availability_status, r.role_name AS role
            ${admin ? ', u.email, u.phone, u.role_id, u.is_active, u.weekly_capacity_hours, u.last_login_at, u.created_at' : ''}
       FROM users u JOIN roles r ON r.role_id = u.role_id ${admin ? '' : 'WHERE u.is_active'} ORDER BY u.full_name`);
  res.json(users);
}

async function updateMe(req, res) {
  await User.update(req.data, { where: { user_id: req.user.user_id } });
  res.json(publicUser(await loadUser(req.user.user_id)));
}

async function setAvailability(req, res) {
  await User.update(req.data, { where: { user_id: req.user.user_id } });
  await log(req, 'user.availability', req.data.availability_status);
  res.json(req.data);
}

async function checkNewUser(req, data) {
  if (await User.findOne({ where: { email: data.email } })) throw new AppError(409, 'An account with this email already exists.');
  const role = await Role.findByPk(data.role_id);
  if (!role) throw new AppError(422, 'Choose a role.');
  if (!['Employee', 'Client'].includes(role.role_name) && !req.user.permissions.has('roles.manage')) {
    throw new AppError(403, 'You can only create Employee and Client accounts.');
  }
}

async function create(req, res) {
  const { password, ...data } = req.data;
  await checkNewUser(req, data);
  const user = await User.create({ ...data, password_hash: await passwords.hash(password) });
  await log(req, 'user.created', data.full_name);
  res.status(201).json({ user_id: user.user_id });
}

/** Creates an account without a usable password and emails a link where the person chooses one. */
async function invite(req, res) {
  await checkNewUser(req, req.data);
  const user = await User.create({ ...req.data, password_hash: await passwords.hash(randomToken()), email_verified: false });
  await sendInvitation(user, req.user.full_name);
  await log(req, 'user.invited', user.full_name);
  res.status(201).json({ user_id: user.user_id });
}

/** Lets an administrator help someone who is locked out, without ever seeing or choosing the password. */
async function sendReset(req, res) {
  const user = await User.findOne({ where: { user_id: req.params.id, is_active: true } });
  if (!user) throw new AppError(404, 'User not found.');
  if (await UserToken.count({ where: { user_id: user.user_id, purpose: 'invite' } })) await sendInvitation(user, req.user.full_name);
  else await sendResetMail(user);
  await log(req, 'user.reset_sent', user.full_name);
  res.json({ message: 'Sent.' });
}

/** Stops a change that would leave nobody able to manage accounts. */
async function assertManagerRemains(transaction) {
  for (const key of ['users.manage', 'roles.manage']) {
    const [row] = await query(
      `SELECT COUNT(*) AS count FROM users u JOIN role_permissions rp ON rp.role_id = u.role_id JOIN permissions p ON p.permission_id = rp.permission_id
        WHERE u.is_active AND p.permission_key = :key`, { key }, { transaction });
    if (!Number(row.count)) throw new AppError(409, 'At least one active user must be able to manage users and roles.');
  }
}

async function update(req, res) {
  const user = await User.findByPk(req.params.id);
  if (!user) throw new AppError(404, 'User not found.');
  const roleChanged = req.data.role_id && req.data.role_id !== user.role_id;
  if (roleChanged) {
    const role = await Role.findByPk(req.data.role_id);
    if (!role) throw new AppError(422, 'Choose a role.');
    if (!req.user.permissions.has('roles.manage')) throw new AppError(403, 'You do not have permission to change roles.');
    if (role.role_name === 'Client' && await Project.findOne({ where: { manager_id: user.user_id } })) {
      throw new AppError(409, 'This person manages a project. Choose another manager for it first.');
    }
  }
  const oldEmail = user.email;
  const emailChanged = req.data.email && req.data.email !== oldEmail;
  if (emailChanged) {
    const role = await Role.findByPk(user.role_id);
    // The email address can reset the password, so it needs the same right as choosing a role.
    if (!['Employee', 'Client'].includes(role.role_name) && !req.user.permissions.has('roles.manage')) throw new AppError(403, 'You do not have permission to change this email address.');
    if (await User.findOne({ where: { email: req.data.email } })) throw new AppError(409, 'An account with this email already exists.', { email: 'Already used.' });
  }
  await sequelize.transaction(async (transaction) => {
    await user.update(req.data, { transaction });
    await assertManagerRemains(transaction);
  });
  if (roleChanged || req.data.is_active === false) sockets.disconnectUser(user.user_id);
  if (emailChanged) {
    const content = { subject: 'Your login email was changed', body: `${req.user.full_name} changed the email address of your account from ${oldEmail} to ${user.email}. Log in with the new address.`, footer: 'If you did not expect this, contact your administrator.' };
    await securityMail(user, { ...content, to: oldEmail });
    await securityMail(user, content);
  }
  await log(req, 'user.updated', user.full_name);
  res.json({ user_id: user.user_id });
}

async function roles(req, res) {
  const [allRoles, permissions, links] = await Promise.all([Role.findAll({ raw: true }), Permission.findAll({ raw: true }), RolePermission.findAll({ raw: true })]);
  const keys = new Map(permissions.map((p) => [p.permission_id, p.permission_key]));
  res.json({
    permissions: permissions.map(({ permission_key, description }) => ({ permission_key, description })),
    roles: allRoles.map((role) => ({ ...role, permissions: links.filter((l) => l.role_id === role.role_id).map((l) => keys.get(l.permission_id)) })),
  });
}

async function setPermissions(req, res) {
  const role = await Role.findByPk(req.params.id);
  if (!role) throw new AppError(404, 'Role not found.');
  if (role.role_name === 'Client' && req.data.permissions.length) {
    throw new AppError(409, 'Clients are outside the organization, so they cannot be given staff permissions.');
  }
  const chosen = await Permission.findAll({ where: { permission_key: req.data.permissions } });
  await sequelize.transaction(async (transaction) => {
    await RolePermission.destroy({ where: { role_id: role.role_id }, transaction });
    await RolePermission.bulkCreate(chosen.map((p) => ({ role_id: role.role_id, permission_id: p.permission_id })), { transaction });
    await assertManagerRemains(transaction);
  });
  await log(req, 'role.updated', role.role_name);
  res.json({ role_id: role.role_id, permissions: chosen.map((p) => p.permission_key) });
}

module.exports = { rules, list, updateMe, setAvailability, create, invite, sendReset, update, roles, setPermissions };
