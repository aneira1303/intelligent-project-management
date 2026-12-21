const { ActivityLog } = require('../models');

/** Writes one line to the audit log. */
const log = (req, action, details, projectId = null, userId = req.user?.user_id) =>
  ActivityLog.create({
    user_id: userId, project_id: projectId, action, details: details?.slice(0, 500), ip_address: req.ip,
  });

module.exports = { log };
