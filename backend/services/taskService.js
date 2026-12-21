/** Task rules: reading tasks, status changes, dependencies, recurrence and time totals. */
const { Op } = require('sequelize');
const {
  sequelize, query, Task, Subtask, TaskAssignment, TaskDependency, TimeLog, TaskLabel, TaskHistory, TaskWatcher, Project, CustomFieldValue,
} = require('../models');
const AppError = require('../utils/AppError');
const { today, addDays, addMonth, daysBetween } = require('../utils/dates');
const { atLeast, projectPeople } = require('./accessService');
const { notify } = require('./notificationService');
const sockets = require('../sockets');

// Loaded when used, because automations call back into this file.
const publish = (...args) => require('./eventService').publish(...args);

const STATUSES = ['Pending', 'In Progress', 'In Review', 'Completed'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];

const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value) || [];

/** Returns tasks with assignees, counts and whether each is blocked or overdue. */
async function findTasks(where, replacements = {}, order = 't.due_date IS NULL, t.due_date, t.task_id') {
  const rows = await query(
    `SELECT t.*, p.project_name, m.title AS milestone_title, s.name AS sprint_name,
       (SELECT JSON_ARRAYAGG(JSON_OBJECT('label_id', l.label_id, 'name', l.name, 'color', l.color))
          FROM task_labels tl JOIN labels l ON l.label_id = tl.label_id WHERE tl.task_id = t.task_id) AS labels,
       (SELECT JSON_ARRAYAGG(JSON_OBJECT('user_id', u.user_id, 'full_name', u.full_name))
          FROM task_assignments a JOIN users u ON u.user_id = a.user_id WHERE a.task_id = t.task_id) AS assignees,
       (SELECT JSON_ARRAYAGG(d.depends_on_task_id) FROM task_dependencies d WHERE d.task_id = t.task_id) AS depends_on,
       (SELECT COUNT(*) FROM task_dependencies d JOIN tasks b ON b.task_id = d.depends_on_task_id
         WHERE d.task_id = t.task_id AND b.status <> 'Completed') AS open_dependencies,
       (SELECT COUNT(*) FROM subtasks s WHERE s.task_id = t.task_id) AS subtask_count,
       (SELECT COUNT(*) FROM subtasks s WHERE s.task_id = t.task_id AND s.is_done) AS subtasks_done,
       (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.task_id) AS comment_count,
       (SELECT COUNT(*) FROM attachments f WHERE f.task_id = t.task_id) AS attachment_count,
       (t.status <> 'Completed' AND t.due_date < :today) AS is_overdue
     FROM tasks t JOIN projects p ON p.project_id = t.project_id LEFT JOIN milestones m ON m.milestone_id = t.milestone_id
     LEFT JOIN sprints s ON s.sprint_id = t.sprint_id
     WHERE ${where} ORDER BY ${order}`, { ...replacements, today: today() });
  return rows.map((row) => ({
    ...row, assignees: parse(row.assignees), labels: parse(row.labels), depends_on: parse(row.depends_on), is_overdue: Boolean(row.is_overdue),
  }));
}

const findTask = async (taskId) => (await findTasks('t.task_id = :taskId', { taskId }))[0];
const assigneeIds = async (taskId) =>
  (await TaskAssignment.findAll({ where: { task_id: taskId } })).map((a) => a.user_id);

/** Writes one history line for each field that is really different. */
async function recordHistory(task, before, after, { userId = null, source = 'Person' } = {}) {
  const text = (value) => (value === null || value === undefined || value === '' ? null : String(value).slice(0, 500));
  const rows = Object.keys(after).filter((field) => text(before[field]) !== text(after[field]))
    .map((field) => ({ task_id: task.task_id, user_id: userId, source, field, old_value: text(before[field]), new_value: text(after[field]), created_at: new Date() }));
  await TaskHistory.bulkCreate(rows);
}
const watcherIds = async (taskId) => (await TaskWatcher.findAll({ where: { task_id: taskId } })).map((w) => w.user_id);

const changed = (task) => sockets.toProject(task.project_id, 'task:changed', { project_id: task.project_id, task_id: task.task_id });

/** Replaces the assignees. Every assignee must belong to the project. */
async function setAssignees(task, userIds, transaction) {
  const ids = [...new Set(userIds)];
  const people = new Set((await projectPeople(task.project_id)).map((p) => p.user_id));
  if (ids.some((id) => !people.has(id))) throw new AppError(422, 'Only members of this project can be assigned.');
  const before = await assigneeIds(task.task_id);
  await TaskAssignment.destroy({ where: { task_id: task.task_id, user_id: { [Op.notIn]: ids.length ? ids : [0] } }, transaction });
  const added = ids.filter((id) => !before.includes(id));
  await TaskAssignment.bulkCreate(added.map((user_id) => ({ task_id: task.task_id, user_id })), { transaction });
  return added;
}

const DAY = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
const readable = (value) => (value === null || value === undefined || value === '' ? 'none' : /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value).toLocaleDateString('en-GB', DAY) : String(value));
/** The facts about a task at the end of each email. */
async function taskDetails(taskId) {
  const t = await findTask(taskId);
  return t ? [['Task', t.task_title], ['Project', t.project_name], ['Status', t.status], ['Priority', t.priority], ['Due', readable(t.due_date)], ['Assigned to', t.assignees.map((a) => a.full_name).join(', ') || 'Nobody']] : null;
}
/** Everyone who follows a task: the people doing it, its watchers, the person who created it and the project manager. */
async function followers(task) {
  const project = await Project.findByPk(task.project_id);
  const staff = new Set((await projectPeople(task.project_id)).map((p) => p.user_id));
  const own = [...await assigneeIds(task.task_id), task.created_by, project.manager_id].filter((id) => staff.has(id));
  return [...new Set([...own, ...await watcherIds(task.task_id)])];
}
/** Tells the followers what somebody did. "skip" holds people who already get their own message about it. */
async function tellActivity(task, actor, title, body = null, { skip = [], to = null, email = true } = {}) {
  const people = (to || await followers(task)).filter((id) => !skip.includes(id));
  if (!people.length) return;
  await notify(people, { type: 'activity', title, body: [actor && `By ${actor.full_name}`, body].filter(Boolean).join('\n\n') || null, link: `/tasks?open=${task.task_id}`, details: await taskDetails(task.task_id) }, { except: actor?.user_id, email });
}
/** One message that lists every field that changed, with the old and the new value. */
async function tellChanges(task, before, after, actor, options) {
  const lines = Object.keys(after).filter((field) => readable(before[field]) !== readable(after[field]))
    .map((field) => { const name = field[0].toUpperCase() + field.slice(1); return field === 'description' ? 'The description was changed' : `${name}: ${readable(before[field])} → ${readable(after[field])}`; });
  if (lines.length) await tellActivity(task, actor, `${task.task_title} was changed`, lines.join('\n'), options);
}

const tellAssigned = async (task, userIds, actor, { email = true } = {}) => userIds.length && notify(userIds, {
  type: 'task', title: 'You have a new task',
  body: `${task.task_title}${task.due_date ? `, due ${task.due_date}` : ''}`, link: `/tasks?open=${task.task_id}`, details: await taskDetails(task.task_id),
}, { except: actor?.user_id, email });

/** Refuses a dependency that would make a task wait for itself, directly or through other tasks. */
async function addDependency(task, dependsOnId) {
  const other = await Task.findByPk(dependsOnId);
  if (!other || other.project_id !== task.project_id) throw new AppError(422, 'Choose a task from the same project.');
  const loop = await query(
    `WITH RECURSIVE chain AS (
       SELECT CAST(:start AS SIGNED) AS id
       UNION SELECT d.depends_on_task_id FROM task_dependencies d JOIN chain ON d.task_id = chain.id)
     SELECT id FROM chain WHERE id = :task`, { start: dependsOnId, task: task.task_id });
  if (loop.length) throw new AppError(409, 'This would make the tasks wait for each other.');
  await TaskDependency.create({ task_id: task.task_id, depends_on_task_id: dependsOnId });
}

const nextDay = (day, recurrence) =>
  recurrence === 'Daily' ? addDays(day, 1) : recurrence === 'Weekly' ? addDays(day, 7) : addMonth(day);

/** When a recurring task is completed, creates the next one with the same people and subtasks. */
async function createNextOccurrence(task, transaction) {
  if (task.recurrence === 'None') return null;
  const due = nextDay(task.due_date || today(), task.recurrence);
  if (task.recurrence_end && due > task.recurrence_end) return null;
  if (await Task.findOne({ where: { recurrence_source_id: task.task_id }, transaction })) return null;
  const length = task.start_date && task.due_date ? daysBetween(task.start_date, task.due_date) : null;
  const next = await Task.create({
    project_id: task.project_id, milestone_id: task.milestone_id, task_title: task.task_title,
    description: task.description, required_skills: task.required_skills, priority: task.priority,
    start_date: length === null ? null : addDays(due, -length), due_date: due,
    estimated_hours: task.estimated_hours, recurrence: task.recurrence, recurrence_end: task.recurrence_end,
    recurrence_source_id: task.task_id, created_by: task.created_by, board_position: 0,
  }, { transaction });
  const people = await TaskAssignment.findAll({ where: { task_id: task.task_id }, transaction });
  const subtasks = await Subtask.findAll({ where: { task_id: task.task_id }, transaction });
  const labels = await TaskLabel.findAll({ where: { task_id: task.task_id }, transaction });
  const values = await CustomFieldValue.findAll({ where: { task_id: task.task_id }, transaction });
  await TaskLabel.bulkCreate(labels.map((l) => ({ task_id: next.task_id, label_id: l.label_id })), { transaction });
  await CustomFieldValue.bulkCreate(values.map((v) => ({ task_id: next.task_id, field_id: v.field_id, value: v.value })), { transaction });
  await TaskAssignment.bulkCreate(people.map((p) => ({ task_id: next.task_id, user_id: p.user_id })), { transaction });
  await Subtask.bulkCreate(subtasks.map((s) => ({ task_id: next.task_id, title: s.title, is_done: false })), { transaction });
  return next;
}

/**
 * Moves a task to a status and a place in that board column.
 * Members can take work up to "In Review". Only a leader or manager can complete it.
 */
async function moveTask({ task, status, position, level, user, reviewNote, source = 'Person', email = true }) {
  const isReviewer = atLeast(level, 'lead');
  const was = task.status;
  if (status !== was) {
    if (status === 'Completed' && !isReviewer) throw new AppError(403, 'Send the task for review. A team leader or manager completes it.');
    if (was === 'Completed' && !isReviewer) throw new AppError(403, 'Only a team leader or manager can reopen a completed task.');
    if (status !== 'Pending') {
      const waiting = await query(
        `SELECT b.task_title FROM task_dependencies d JOIN tasks b ON b.task_id = d.depends_on_task_id
          WHERE d.task_id = :id AND b.status <> 'Completed'`, { id: task.task_id });
      if (waiting.length) throw new AppError(409, `Finish this first: ${waiting.map((w) => w.task_title).join(', ')}.`);
    }
  }

  if (status !== was) {
    const limit = Number(((await Project.findByPk(task.project_id)).wip_limits || {})[status]) || 0;
    const count = limit && await Task.count({ where: { project_id: task.project_id, status } });
    if (limit && count >= limit) throw new AppError(409, `"${status}" is full. Its limit is ${limit} task${limit === 1 ? '' : 's'}. Finish something there first.`);
  }

  let next = null;
  await sequelize.transaction(async (transaction) => {
    if (status !== was) {
      const update = { status, completed_at: null, reviewed_by: null, review_note: null, review_status: 'None' };
      if (status === 'In Review') update.review_status = 'Submitted';
      if (status === 'Completed') {
        Object.assign(update, { completed_at: new Date(), review_status: 'Approved', reviewed_by: user.user_id, review_note: reviewNote || null });
      }
      await task.update(update, { transaction });
      if (status === 'Completed') next = await createNextOccurrence(task, transaction);
    }
    if (position !== undefined) {
      const column = await Task.findAll({
        where: { project_id: task.project_id, status, task_id: { [Op.ne]: task.task_id } },
        order: ['board_position', 'task_id'], transaction,
      });
      column.splice(Math.min(position, column.length), 0, task);
      for (const [index, item] of column.entries()) {
        if (item.board_position !== index) await item.update({ board_position: index }, { transaction });
      }
    }
  });

  const told = []; // People who get their own message about this move.
  if (status !== was) {
    await recordHistory(task, { status: was }, { status }, { userId: user.user_id, source });
    const details = await taskDetails(task.task_id);
    if (status === 'In Review') {
      const people = await query(
        `SELECT manager_id AS id FROM projects WHERE project_id = :p
         UNION SELECT user_id FROM project_members WHERE project_id = :p AND project_role = 'Team Leader'`, { p: task.project_id });
      told.push(...people.map((p) => p.id));
      await notify(people.map((p) => p.id), { type: 'review', title: 'Task ready for review', body: `${user.full_name} finished ${task.task_title}.`, link: '/approvals', details }, { except: user.user_id, email });
    }
    if (status === 'Completed') {
      told.push(...await assigneeIds(task.task_id));
      await notify(told, { type: 'review', title: 'Task approved', body: [task.task_title, reviewNote].filter(Boolean).join(': '), link: `/tasks?open=${task.task_id}`, details }, { except: user.user_id, email });
      const freed = await query(
        `SELECT DISTINCT a.user_id, t.task_id, t.task_title FROM task_dependencies d
           JOIN tasks t ON t.task_id = d.task_id JOIN task_assignments a ON a.task_id = t.task_id
          WHERE d.depends_on_task_id = :id AND t.status <> 'Completed' AND NOT EXISTS (
            SELECT 1 FROM task_dependencies x JOIN tasks b ON b.task_id = x.depends_on_task_id
             WHERE x.task_id = t.task_id AND b.status <> 'Completed')`, { id: task.task_id });
      for (const f of freed) {
        await notify([f.user_id], { type: 'task', title: 'A task is no longer blocked', body: f.task_title, link: `/tasks?open=${f.task_id}` }, { except: user.user_id, email });
      }
    }
  }
  if (status !== was) await tellActivity(task, user, `${task.task_title} is now ${status}`, `Status: ${was} → ${status}`, { skip: told, email });
  if (next) await tellAssigned(next, await assigneeIds(next.task_id), user, { email });
  changed(task);
  if (status !== was && ['In Review', 'Completed'].includes(status)) await publish(status === 'Completed' ? 'task.completed' : 'task.in_review', task, user);
  return next;
}

/** Sends a reviewed task back to the people working on it. */
async function requestChanges(task, user, note) {
  await recordHistory(task, { status: task.status }, { status: 'In Progress' }, { userId: user.user_id });
  await task.update({ status: 'In Progress', review_status: 'Changes Requested', review_note: note, reviewed_by: user.user_id });
  await notify(await assigneeIds(task.task_id),
    { type: 'review', title: 'Changes requested', body: `${task.task_title}: ${note}`, link: `/tasks?open=${task.task_id}`, details: await taskDetails(task.task_id) },
    { except: user.user_id });
  await tellActivity(task, user, `${task.task_title} needs changes`, note, { skip: await assigneeIds(task.task_id) });
  changed(task);
}

/** Keeps tasks.actual_hours equal to the logged time. */
async function refreshActualHours(taskId) {
  const total = (await TimeLog.sum('hours', { where: { task_id: taskId } })) || 0;
  await Task.update({ actual_hours: total }, { where: { task_id: taskId } });
}

module.exports = {
  STATUSES, PRIORITIES, findTasks, findTask, assigneeIds, setAssignees, tellAssigned, addDependency, moveTask,
  requestChanges, refreshActualHours, changed, recordHistory, watcherIds, publish, followers, taskDetails, tellActivity, tellChanges,
};
