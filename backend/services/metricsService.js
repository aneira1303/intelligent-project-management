/** Numbers shared by dashboards, reports and the AI service. */
const { query } = require('../models');
const { today, addDays, daysBetween, toDay } = require('../utils/dates');

const { colorOf } = require('../utils/colors');

const WORKLOAD_DAYS = 14;
const round = (value, digits = 1) => Number(Number(value || 0).toFixed(digits));

/** Progress, schedule and budget figures for each project id. */
async function projectStats(projectIds) {
  if (!projectIds.length) return [];
  const rows = await query(
    `SELECT p.project_id, p.project_name, p.category, p.priority, p.status, p.approval_status, p.start_date, p.end_date,
            p.budget, p.completed_at, p.manager_id, p.color, mgr.full_name AS manager_name, c.full_name AS client_name,
            COALESCE(t.total, 0) AS total_tasks, COALESCE(t.completed, 0) AS completed_tasks,
            COALESCE(t.overdue, 0) AS overdue_tasks, COALESCE(t.blocked, 0) AS blocked_tasks,
            COALESCE(t.unassigned, 0) AS unassigned_tasks, COALESCE(t.remaining_hours, 0) AS remaining_hours,
            t.avg_task_days, COALESCE(b.spent, 0) AS spent, COALESCE(m.team_size, 0) AS team_size,
            COALESCE(m.available_share, 0) AS available_share, COALESCE(r.high_risks, 0) AS high_risks
       FROM projects p
       LEFT JOIN users mgr ON mgr.user_id = p.manager_id
       LEFT JOIN users c ON c.user_id = p.client_id
       LEFT JOIN (SELECT tk.project_id, COUNT(*) AS total, SUM(tk.status = 'Completed') AS completed,
                         SUM(tk.status <> 'Completed' AND tk.due_date < :today) AS overdue,
                         SUM(tk.status <> 'Completed' AND w.task_id IS NOT NULL) AS blocked,
                         SUM(tk.status <> 'Completed' AND a.task_id IS NULL) AS unassigned,
                         SUM(IF(tk.status = 'Completed', 0, GREATEST(tk.estimated_hours - tk.actual_hours, tk.estimated_hours * 0.1))) AS remaining_hours,
                         AVG(IF(tk.status = 'Completed', GREATEST(DATEDIFF(tk.completed_at, tk.start_date) + 1, 1), NULL)) AS avg_task_days
                    FROM tasks tk
                    LEFT JOIN (SELECT DISTINCT d.task_id FROM task_dependencies d JOIN tasks x ON x.task_id = d.depends_on_task_id
                                WHERE x.status <> 'Completed') w ON w.task_id = tk.task_id
                    LEFT JOIN (SELECT DISTINCT task_id FROM task_assignments) a ON a.task_id = tk.task_id
                   GROUP BY tk.project_id) t ON t.project_id = p.project_id
       LEFT JOIN (SELECT project_id, SUM(spent_amount) AS spent FROM project_budgets GROUP BY project_id) b ON b.project_id = p.project_id
       LEFT JOIN (SELECT project_id, COUNT(*) AS team_size, AVG(u.availability_status = 'Available') AS available_share
                    FROM project_members JOIN users u ON u.user_id = project_members.user_id WHERE u.is_active GROUP BY project_id) m ON m.project_id = p.project_id
       LEFT JOIN (SELECT project_id, SUM(level = 'High') AS high_risks FROM project_risks WHERE status = 'Open' GROUP BY project_id) r ON r.project_id = p.project_id
      WHERE p.project_id IN (:ids) ORDER BY FIELD(p.status, 'Active', 'Pending', 'On Hold', 'Completed', 'Cancelled'), p.end_date`,
    { ids: projectIds, today: today() });
  return rows.map((row) => {
    const numbers = Object.fromEntries(['total_tasks', 'completed_tasks', 'overdue_tasks', 'blocked_tasks', 'unassigned_tasks',
      'high_risks'].map((key) => [key, Number(row[key])]));
    return {
      ...row, ...numbers, color: colorOf(row),
      remaining_hours: round(row.remaining_hours), avg_task_days: row.avg_task_days === null ? null : round(row.avg_task_days),
      available_share: round(row.available_share, 2),
      progress: numbers.total_tasks ? Math.round((numbers.completed_tasks / numbers.total_tasks) * 100) : 0,
      budget_used: row.budget > 0 ? Math.round((row.spent / row.budget) * 100) : 0,
    };
  });
}

/**
 * Open work per person compared with their capacity for the next two weeks.
 * Overdue work counts. A task shared by several people is split between them.
 */
async function workload(userIds) {
  if (!userIds.length) return [];
  const now = today();
  const people = await query(
    `SELECT user_id, full_name, job_title, skills, experience_years, weekly_capacity_hours, availability_status
       FROM users WHERE user_id IN (:ids) ORDER BY full_name`, { ids: userIds });
  const open = await query(
    `SELECT a.user_id, t.task_id, t.task_title, t.status,
            (SELECT COUNT(*) FROM task_assignments y WHERE y.task_id = t.task_id) AS people, t.due_date, t.start_date, t.priority, t.project_id, t.required_skills,
            GREATEST(t.estimated_hours - t.actual_hours, t.estimated_hours * 0.1)
              / (SELECT COUNT(*) FROM task_assignments x WHERE x.task_id = t.task_id) AS hours
       FROM task_assignments a JOIN tasks t ON t.task_id = a.task_id JOIN projects p ON p.project_id = t.project_id
      WHERE a.user_id IN (:ids) AND t.status IN ('Pending','In Progress') AND p.status IN ('Active','Pending')`, { ids: userIds });
  const limit = addDays(now, WORKLOAD_DAYS);
  const leave = await query(`SELECT user_id, start_date, end_date FROM leave_requests WHERE status = 'Approved' AND user_id IN (:ids) AND end_date >= :now AND start_date < :limit`,
    { ids: userIds, now, limit });
  /** Share of the working days in the period that a person is not on approved leave. */
  const presentShare = (userId) => {
    const days = Array.from({ length: WORKLOAD_DAYS }, (_, i) => addDays(now, i)).filter((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
    const away = days.filter((d) => leave.some((l) => l.user_id === userId && l.start_date <= d && l.end_date >= d));
    return 1 - away.length / days.length;
  };
  return people.map((person) => {
    const tasks = open.filter((t) => t.user_id === person.user_id);
    const soon = tasks.filter((t) => !t.due_date || t.due_date <= limit);
    const capacity = round(person.weekly_capacity_hours * (WORKLOAD_DAYS / 7) * presentShare(person.user_id));
    const hours = soon.reduce((sum, t) => sum + Number(t.hours), 0);
    return {
      ...person, open_tasks: tasks.length, overdue_tasks: tasks.filter((t) => t.due_date && t.due_date < now).length,
      hours_due: round(hours), capacity_hours: capacity, load_percent: capacity ? Math.round((hours / capacity) * 100) : hours ? 999 : 0,
      tasks: tasks.map((t) => ({
        task_id: t.task_id, task_title: t.task_title, project_id: t.project_id, priority: t.priority, status: t.status, people: Number(t.people),
        required_skills: t.required_skills, hours: round(t.hours, 2), days_until_due: t.due_date ? daysBetween(now, t.due_date) : null,
      })),
    };
  });
}

/** Finished-work figures per person, optionally for a date range. */
async function performance(userIds, { from = '2000-01-01', to = '2999-12-31' } = {}) {
  if (!userIds.length) return [];
  const rows = await query(
    `SELECT u.user_id, u.full_name, u.job_title, COALESCE(d.done, 0) AS completed_tasks,
            d.on_time_rate, d.estimate_ratio, d.avg_days_late, COALESCE(l.hours, 0) AS logged_hours
       FROM users u
       LEFT JOIN (SELECT a.user_id, COUNT(*) AS done, AVG(DATE(t.completed_at) <= t.due_date) AS on_time_rate,
                         SUM(t.actual_hours) / NULLIF(SUM(t.estimated_hours), 0) AS estimate_ratio,
                         AVG(GREATEST(DATEDIFF(t.completed_at, t.due_date), 0)) AS avg_days_late
                    FROM task_assignments a JOIN tasks t ON t.task_id = a.task_id
                   WHERE t.status = 'Completed' AND DATE(t.completed_at) BETWEEN :from AND :to GROUP BY a.user_id) d ON d.user_id = u.user_id
       LEFT JOIN (SELECT user_id, SUM(hours) AS hours FROM time_logs WHERE log_date BETWEEN :from AND :to GROUP BY user_id) l ON l.user_id = u.user_id
      WHERE u.user_id IN (:ids) ORDER BY u.full_name`, { ids: userIds, from, to });
  return rows.map((r) => ({
    ...r, completed_tasks: Number(r.completed_tasks),
    on_time_rate: r.on_time_rate === null ? null : round(r.on_time_rate, 2),
    estimate_ratio: r.estimate_ratio === null ? null : round(r.estimate_ratio, 2),
    avg_days_late: r.avg_days_late === null ? null : round(r.avg_days_late), logged_hours: round(r.logged_hours),
  }));
}

/** Average days that this manager's finished projects ran late. Falls back to every finished project. */
async function previousDelay(managerId) {
  const [own] = await query(`SELECT AVG(GREATEST(DATEDIFF(completed_at, end_date), 0)) AS days FROM projects
    WHERE status = 'Completed' AND manager_id = :managerId`, { managerId: managerId || 0 });
  if (own.days !== null) return round(own.days);
  const [all] = await query(`SELECT AVG(GREATEST(DATEDIFF(completed_at, end_date), 0)) AS days FROM projects WHERE status = 'Completed'`);
  return round(all.days);
}

/** Remaining work at the end of each day compared with an even pace. */
async function burndown(project) {
  const tasks = await query('SELECT created_at, completed_at FROM tasks WHERE project_id = :id', { id: project.project_id });
  if (!tasks.length || !project.start_date || !project.end_date) return [];
  const now = today();
  const length = Math.max(1, daysBetween(project.start_date, project.end_date));
  const step = Math.max(1, Math.ceil(length / 30));
  const points = [];
  for (let offset = 0; offset <= length; offset += step) points.push(addDays(project.start_date, offset));
  if (points.at(-1) !== project.end_date) points.push(project.end_date);
  if (!points.includes(now) && now > project.start_date && now < project.end_date) points.push(now);
  return points.sort().map((day) => ({
    day,
    remaining: day > now ? null : tasks.filter((t) => !t.completed_at || toDay(t.completed_at) > day).length,
    planned: round(tasks.length * (1 - daysBetween(project.start_date, day) / length)),
  }));
}

module.exports = { projectStats, workload, performance, previousDelay, burndown, WORKLOAD_DAYS, round };
