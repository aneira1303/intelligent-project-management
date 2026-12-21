/** Timesheet weeks and locks. */
const { query, Timesheet } = require('../models');
const AppError = require('../utils/AppError');
const { addDays } = require('../utils/dates');
const { visibleProjectIds, teamScope } = require('./accessService');

/** The Monday of the week that contains the day. */
const weekStart = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** A submitted or approved week cannot change. */
async function assertUnlocked(userId, day) {
  const sheet = await Timesheet.findOne({ where: { user_id: userId, week_start: weekStart(day), status: ['Submitted', 'Approved'] } });
  if (sheet) throw new AppError(409, `The timesheet for this week is ${sheet.status.toLowerCase()}, so its time cannot change.`);
}

/** People who may approve time and leave for a user: managers and leaders of their projects, and administrators. */
async function approversOf(userId) {
  const rows = await query(
    `SELECT DISTINCT x.id FROM (
       SELECT p.manager_id AS id FROM project_members m JOIN projects p ON p.project_id = m.project_id WHERE m.user_id = :userId AND p.status IN ('Active','Pending')
       UNION SELECT l.user_id FROM project_members m JOIN project_members l ON l.project_id = m.project_id AND l.project_role = 'Team Leader'
         JOIN projects p ON p.project_id = m.project_id WHERE m.user_id = :userId AND p.status IN ('Active','Pending')) x
      WHERE x.id IS NOT NULL AND x.id <> :userId`, { userId });
  if (rows.length) return rows.map((r) => r.id);
  return (await query(`SELECT user_id AS id FROM users JOIN roles ON roles.role_id = users.role_id WHERE role_name = 'Administrator' AND is_active AND user_id <> :userId`, { userId })).map((r) => r.id);
}

/** People whose time and leave this user decides about. Never themselves. */
async function teamToApprove(user) {
  if (user.permissions.has('projects.view_all')) {
    return (await query(`SELECT user_id FROM users JOIN roles ON roles.role_id = users.role_id WHERE is_active AND role_name <> 'Client' AND user_id <> :me`, { me: user.user_id })).map((r) => r.user_id);
  }
  return (await visibleProjectIds(user, 'lead')).length ? (await teamScope(user)).filter((id) => id !== user.user_id) : [];
}

module.exports = { weekStart, assertUnlocked, approversOf, teamToApprove };
