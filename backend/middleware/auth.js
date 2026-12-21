const AppError = require('../utils/AppError');
const { ApiToken } = require('../models');
const { sha256 } = require('../utils/security');
const { userFromToken, loadUser } = require('../services/tokenService');
const { requireProject } = require('../services/accessService');

// Personal API tokens are for scripts. They never reach accounts, users, roles or other settings.
const TOKEN_PATHS = /^\/(projects|tasks|meetings|announcements|search|calendar|goals|reports)(\/|$)/;
async function userFromApiToken(req, token) {
  const found = await ApiToken.findOne({ where: { token_hash: sha256(token) } });
  const user = found && found.expires_at > new Date() ? await loadUser(found.user_id) : null;
  if (!user) return null;
  if (!TOKEN_PATHS.test(req.path)) throw new AppError(403, 'API tokens cannot be used for this.');
  if (found.read_only && req.method !== 'GET') throw new AppError(403, 'This API token can only read.');
  await found.update({ last_used_at: new Date() });
  return user;
}

async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  let user = null;
  if (scheme === 'Bearer' && token) user = token.startsWith('ipm_') ? await userFromApiToken(req, token) : await userFromToken(token);
  if (!user) throw new AppError(401, 'Please log in.');
  req.user = user;
  next();
}

/** Allows the request only if the user's role has the permission. */
const can = (permission) => (req, res, next) => {
  if (!req.user.permissions.has(permission)) throw new AppError(403, 'You do not have permission to do this.');
  next();
};

const internalOnly = (req, res, next) => {
  if (req.user.isClient) throw new AppError(403, 'You do not have permission to do this.');
  next();
};

/** Loads req.project from the :projectId URL part and checks the access level. */
const project = (level = 'member') => async (req, res, next) => {
  const access = await requireProject(req.user, Number(req.params.projectId), level);
  req.project = access.project;
  req.level = access.level;
  next();
};

module.exports = { authenticate, can, internalOnly, project };
