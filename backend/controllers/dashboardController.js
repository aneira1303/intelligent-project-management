const { query } = require('../models');
const { visibleProjectIds, teamScope } = require('../services/accessService');
const { projectStats, workload, performance } = require('../services/metricsService');
const { findTasks } = require('../services/taskService');
const overview = require('../services/overviewService');
const { colorOf } = require('../utils/colors');
const { present } = require('./projectController');
const { today, addDays } = require('../utils/dates');

const upcomingMeetings = (userId) => query(
  `SELECT m.meeting_id, m.title, m.start_time, m.end_time, p.project_name FROM meetings m JOIN meeting_participants mp ON mp.meeting_id = m.meeting_id
     JOIN projects p ON p.project_id = m.project_id WHERE mp.user_id = :userId AND m.end_time > UTC_TIMESTAMP() ORDER BY m.start_time LIMIT 5`, { userId });
const milestones = (ids, filter) => (ids.length ? query(
  `SELECT m.*, p.project_name FROM milestones m JOIN projects p ON p.project_id = m.project_id WHERE m.project_id IN (:ids) AND ${filter} LIMIT 8`, { ids }) : []);
const slim = (people) => people.map(({ tasks, skills, ...person }) => person);

async function admin(user, stats) {
  const [users] = await query(`SELECT COUNT(*) AS total, SUM(is_active) AS active,
    SUM(is_active AND role_id IN (SELECT role_id FROM roles WHERE role_name <> 'Client')) AS staff FROM users`);
  const byRole = await query(`SELECT r.role_name AS name, COUNT(u.user_id) AS value FROM roles r LEFT JOIN users u ON u.role_id = r.role_id AND u.is_active
    GROUP BY r.role_id, r.role_name ORDER BY r.role_id`);
  const activity = await query(`SELECT a.activity_id, a.action, a.details, a.created_at, u.full_name FROM activity_logs a LEFT JOIN users u ON u.user_id = a.user_id
    ORDER BY a.activity_id DESC LIMIT 8`);
  return {
    users: { total: Number(users.total), active: Number(users.active), staff: Number(users.staff) }, by_role: byRole, activity,
    waiting_approval: stats.filter((p) => p.approval_status === 'Submitted').length,
  };
}

async function get(req, res) {
  const { user } = req;
  const role = user.roleName;
  const ids = await visibleProjectIds(user);
  const stats = await projectStats(ids);
  const data = { role, projects: stats.map((s) => present(user, s)) };

  if (role === 'Client') {
    data.milestones = await milestones(ids, "m.status = 'Approved' ORDER BY m.completed_at DESC");
    data.updates = ids.length ? await query(`SELECT a.announcement_id, a.title, a.body, a.created_at, p.project_name, p.project_id
      FROM announcements a JOIN projects p ON p.project_id = a.project_id WHERE a.client_visible AND a.project_id IN (:ids) ORDER BY a.announcement_id DESC LIMIT 5`, { ids }) : [];
    data.documents = ids.length ? await query(`SELECT a.attachment_id, a.original_name, a.created_at, p.project_name
      FROM attachments a JOIN projects p ON p.project_id = a.project_id WHERE a.client_visible AND a.project_id IN (:ids) ORDER BY a.attachment_id DESC LIMIT 5`, { ids }) : [];
    return res.json(data);
  }

  data.meetings = await upcomingMeetings(user.user_id);
  if (role === 'Administrator') Object.assign(data, await admin(user, stats));
  if (role === 'Project Manager') data.milestones = await milestones(ids, "m.status = 'Pending' ORDER BY m.due_date");
  if (user.permissions.has('ai.insights')) data.workload = slim(await workload(await teamScope(user)));
  if (role === 'Team Leader') {
    const leading = await visibleProjectIds(user, 'lead');
    data.pending_reviews = leading.length ? await findTasks("t.project_id IN (:leading) AND t.status = 'In Review'", { leading }) : [];
    data.team_tasks = leading.length ? await query(
      `SELECT u.full_name AS name, SUM(t.status = 'Pending') AS pending, SUM(t.status = 'In Progress') AS in_progress,
              SUM(t.status = 'In Review') AS in_review, SUM(t.status = 'Completed') AS completed
         FROM task_assignments a JOIN tasks t ON t.task_id = a.task_id JOIN users u ON u.user_id = a.user_id JOIN projects p ON p.project_id = t.project_id
        WHERE t.project_id IN (:leading) AND p.status = 'Active' GROUP BY u.user_id, u.full_name ORDER BY u.full_name`, { leading }) : [];
    data.team_tasks = data.team_tasks.map((r) => ({ name: r.name, Pending: Number(r.pending), 'In Progress': Number(r.in_progress), 'In Review': Number(r.in_review), Completed: Number(r.completed) }));
    data.productivity = await performance(await teamScope(user), { from: addDays(today(), -30), to: today() });
  }
  if (role === 'Employee' || role === 'Team Leader') {
    const mine = 'EXISTS (SELECT 1 FROM task_assignments a WHERE a.task_id = t.task_id AND a.user_id = :user)';
    data.my_tasks = await findTasks(`${mine} AND t.status <> 'Completed' AND p.status IN ('Active','Pending')`, { user: user.user_id });
    data.completed_tasks = await findTasks(`${mine} AND t.status = 'Completed'`, { user: user.user_id }, 't.completed_at DESC LIMIT 5');
    data.hours_by_day = await query(`SELECT log_date AS day, SUM(hours) AS hours FROM time_logs
      WHERE user_id = :user AND log_date > :from GROUP BY log_date ORDER BY log_date`, { user: user.user_id, from: addDays(today(), -14) });
  }
  return res.json(data);
}

async function activity(req, res) {
  const before = Number(req.query.before) || 2147483647;
  res.json(await query(`SELECT a.*, u.full_name, p.project_name FROM activity_logs a LEFT JOIN users u ON u.user_id = a.user_id
    LEFT JOIN projects p ON p.project_id = a.project_id WHERE a.activity_id < :before ORDER BY a.activity_id DESC LIMIT 100`, { before }));
}

/** What every screen needs: the projects in the menu with their colors, and the portraits people chose. */
async function workspace(req, res) {
  const ids = await visibleProjectIds(req.user);
  const leading = new Set(req.user.isClient ? [] : await visibleProjectIds(req.user, 'lead'));
  const projects = ids.length ? await query(`SELECT project_id, project_name, color, status FROM projects WHERE project_id IN (:ids)
    ORDER BY FIELD(status, 'Active', 'Pending', 'On Hold', 'Completed', 'Cancelled'), end_date, project_id`, { ids }) : [];
  const people = req.user.isClient ? [] : await query(`SELECT u.user_id, u.full_name, u.portrait FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.is_active AND r.role_name <> 'Client' ORDER BY u.full_name`);
  res.json({ projects: projects.map((p) => ({ ...p, color: colorOf(p), can_lead: leading.has(p.project_id) })), people });
}
const plan = async (req, res) => res.json(await overview.planProgress(req.user));
const team = async (req, res) => res.json(await overview.team(req.user));

module.exports = { get, activity, workspace, plan, team };
