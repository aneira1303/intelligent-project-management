/** Reminders before a deadline, follow-ups while a task is overdue, and messages about late work. */
const env = require('../config/env');
const { query } = require('../models');
const { notify, emailPeople } = require('./notificationService');
const { taskDetails } = require('./taskService');
const { visibleProjectIds } = require('./accessService');
const { today, addDays, daysBetween } = require('../utils/dates');

/** Reminders go out from this hour on, in the organization's time zone. */
const START_HOUR = 9;
/** Days late on which the people doing a task hear again: every day for three days, then once a week. */
const remindOn = (late) => late <= 3 || late % 7 === 0;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const hourNow = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: env.timezone, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
const readable = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Sends each message at most once a day, so the job can run every hour and after every restart. */
async function notifyOnce(userIds, content) {
  const fresh = [];
  for (const id of new Set(userIds)) {
    const [seen] = await query(`SELECT 1 AS seen FROM notifications WHERE user_id = :id AND title = :title AND link <=> :link AND created_at > NOW() - INTERVAL 20 HOUR LIMIT 1`,
      { id, title: content.title.slice(0, 200), link: content.link || null });
    if (!seen) fresh.push(id);
  }
  await notify(fresh, content);
  return fresh.length;
}

/** Open tasks in active projects that are due by the given day, with the people doing them. */
async function openTasks(until, projectIds) {
  const rows = await query(
    `SELECT t.task_id, t.task_title, t.status, t.due_date, t.project_id, p.project_name, p.manager_id,
       (SELECT JSON_ARRAYAGG(JSON_OBJECT('user_id', u.user_id, 'full_name', u.full_name)) FROM task_assignments a JOIN users u ON u.user_id = a.user_id WHERE a.task_id = t.task_id) AS people
     FROM tasks t JOIN projects p ON p.project_id = t.project_id
     WHERE p.status = 'Active' AND t.status <> 'Completed' AND t.due_date <= :until ${projectIds ? 'AND t.project_id IN (:projectIds)' : ''}
     ORDER BY t.due_date, t.task_id`, { until, projectIds: projectIds?.length ? projectIds : [0] });
  const now = today();
  return rows.map((r) => ({ ...r, people: (typeof r.people === 'string' ? JSON.parse(r.people) : r.people) || [], late: daysBetween(r.due_date, now) }));
}
const personal = (t) => `- ${t.task_title} (${t.project_name}): ${plural(t.late, 'day')} late, due ${readable(t.due_date)}`;
const line = (t) => `- ${t.task_title} (${t.project_name}): ${plural(t.late, 'day')} late, ${t.people.map((p) => p.full_name).join(', ') || 'nobody assigned'}, ${t.status}`;

/** Runs every hour. "wait" holds everything back until the start hour. */
async function remindDeadlines({ wait = false } = {}) {
  if (wait && hourNow() < START_HOUR) return { reminders: 0, summaries: 0 };
  const now = today();
  const tasks = await openTasks(addDays(now, 1));
  let reminders = 0;
  for (const t of tasks) {
    const ids = t.people.map((p) => p.user_id);
    if (!ids.length || t.status === 'In Review') continue; // Work in review waits for the leader, not for the people doing it.
    const link = `/tasks?open=${t.task_id}`;
    const base = { type: 'deadline', link, details: await taskDetails(t.task_id) };
    if (t.late === -1) reminders += await notifyOnce(ids, { ...base, title: 'Task due tomorrow', body: t.task_title });
    else if (t.late === 0) reminders += await notifyOnce(ids, { ...base, title: 'Task due today', body: t.task_title });
    else if (remindOn(t.late)) {
      reminders += await notifyOnce(ids, {
        ...base, title: `Overdue by ${plural(t.late, 'day')}: ${t.task_title}`,
        body: `This task was due on ${readable(t.due_date)}. Please finish it, or tell your manager why it is late: open the task and choose Explain the delay.`,
      });
    }
  }
  // Each manager and team leader gets one list a day of everything late in their projects.
  const late = tasks.filter((t) => t.late > 0);
  const leaders = new Map();
  if (late.length) {
    const ids = [...new Set(late.map((t) => t.project_id))];
    const leads = await query(`SELECT project_id, user_id FROM project_members WHERE project_role = 'Team Leader' AND project_id IN (:ids)
      UNION SELECT project_id, manager_id FROM projects WHERE manager_id IS NOT NULL AND project_id IN (:ids)`, { ids });
    for (const { project_id, user_id } of leads) leaders.set(user_id, [...(leaders.get(user_id) || []), project_id]);
  }
  let summaries = 0;
  for (const [userId, projects] of leaders) {
    const own = late.filter((t) => projects.includes(t.project_id));
    summaries += await notifyOnce([userId], {
      type: 'deadline', title: `${plural(own.length, 'task')} overdue in your projects`, link: '/tasks?tab=overdue',
      body: `${own.map(line).join('\n')}\n\nOn the Overdue tab you can remind everyone at once.`,
    });
  }
  return { reminders, summaries };
}

/** A leader reminds the people doing overdue tasks now. Each person gets one email listing all their late tasks. */
async function sendReminders(user, { task_ids: chosen, message }) {
  const leading = await visibleProjectIds(user, 'lead');
  const late = (await openTasks(addDays(today(), -1), leading)).filter((t) => (!chosen || chosen.includes(t.task_id)) && t.status !== 'In Review');
  const byPerson = new Map();
  for (const t of late) for (const p of t.people) byPerson.set(p.user_id, [...(byPerson.get(p.user_id) || []), t]);
  const results = [];
  for (const [userId, own] of byPerson) {
    const [result] = await emailPeople([userId], {
      type: 'deadline', title: own.length === 1 ? `Reminder: ${own[0].task_title} is overdue` : `Reminder: ${own.length} of your tasks are overdue`,
      body: [message && `${user.full_name} wrote:\n\n${message}`, `${message ? '' : `${user.full_name} reminds you that these tasks are late:\n`}${own.map(personal).join('\n')}`,
        'If you cannot finish on time, open the task and choose Explain the delay.'].filter(Boolean).join('\n\n'),
      link: own.length === 1 ? `/tasks?open=${own[0].task_id}` : '/tasks?tab=overdue', details: own.length === 1 ? await taskDetails(own[0].task_id) : null,
    });
    if (result) results.push({ ...result, tasks: own.length });
  }
  return { results, tasks: late.length };
}

module.exports = { remindDeadlines, sendReminders, remindOn, START_HOUR };
