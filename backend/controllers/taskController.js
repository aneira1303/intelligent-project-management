const { body } = require('express-validator');
const {
  sequelize, query, Task, Subtask, TaskDependency, Comment, TimeLog, Project, Milestone, Attachment, Sprint, Label, TaskLabel, CustomField, Commit, TaskWatcher,
} = require('../models');
const AppError = require('../utils/AppError');
const tasks = require('../services/taskService');
const { requireProject, visibleProjectIds, projectPeople, atLeast } = require('../services/accessService');
const { notify, mentioned, emailPeople } = require('../services/notificationService');
const { log } = require('../services/activityService');
const deadlines = require('../services/deadlineService');
const { today } = require('../utils/dates');
const { removeFile } = require('../middleware/upload');
const { assertUnlocked } = require('../services/timeService');

const optional = { values: 'null' };
const day = (field) => body(field).optional(optional).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.');
const title = () => body('task_title').isString().trim().isLength({ min: 2, max: 200 }).withMessage('Enter a task title.');
const fields = [
  body('description').optional(optional).isString().trim().isLength({ max: 5000 }),
  body('required_skills').optional(optional).isString().trim().isLength({ max: 500 }),
  body('priority').optional().isIn(tasks.PRIORITIES), day('start_date'), day('due_date'), day('recurrence_end'),
  body('estimated_hours').optional().isFloat({ min: 0, max: 10000 }).withMessage('Enter estimated hours of 0 or more.').toFloat(),
  body('milestone_id').optional(optional).isInt().toInt(), body('recurrence').optional().isIn(['None', 'Daily', 'Weekly', 'Monthly']),
  body('sprint_id').optional(optional).isInt().toInt(), body('label_ids').optional().isArray({ max: 20 }), body('label_ids.*').isInt().toInt(),
  body('assignee_ids').optional().isArray({ max: 20 }), body('assignee_ids.*').isInt().toInt(), body('send_email').optional().isBoolean().toBoolean(),
];
const rules = {
  create: [body('project_id').isInt().withMessage('Choose a project.').toInt(), title(), ...fields],
  update: [title().optional(), ...fields],
  move: [body('send_email').optional().isBoolean().toBoolean(), body('status').isIn(tasks.STATUSES), body('position').optional().isInt({ min: 0 }).toInt()],
  review: [body('approved').isBoolean().toBoolean(), body('note').optional(optional).isString().trim().isLength({ max: 500 })],
  email: [body('user_ids').isArray({ min: 1, max: 30 }).withMessage('Choose at least one person.'), body('user_ids.*').isInt().toInt(), body('message').optional(optional).isString().trim().isLength({ max: 2000 })],
  delay: [body('reason').isString().trim().isLength({ min: 5, max: 1000 }).withMessage('Explain in at least 5 characters.'),
    body('new_due_date').optional({ values: 'null' }).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Choose a date.')],
  reminders: [body('task_ids').optional().isArray({ min: 1, max: 200 }), body('task_ids.*').isInt().toInt(), body('message').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 })],
  subtask: [body('title').isString().trim().isLength({ min: 1, max: 200 }).withMessage('Enter a subtask.')],
  subtaskUpdate: [body('title').optional().isString().trim().isLength({ min: 1, max: 200 }), body('is_done').optional().isBoolean().toBoolean()],
  dependency: [body('depends_on_task_id').isInt().withMessage('Choose a task.').toInt()],
  comment: [body('body').isString().trim().isLength({ min: 1, max: 3000 }).withMessage('Write a comment.')],
  time: [body('hours').isFloat({ gt: 0, max: 24 }).withMessage('Enter hours between 0 and 24.').toFloat(),
    body('log_date').isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.'),
    body('note').optional(optional).isString().trim().isLength({ max: 255 })],
};

/** Loads req.task, checks project access, and notes whether the user works on the task. */
async function load(req, res, next) {
  const task = await Task.findByPk(req.params.taskId);
  if (!task) throw new AppError(404, 'Task not found.');
  const access = await requireProject(req.user, task.project_id, 'member');
  req.task = task;
  req.project = access.project;
  req.level = access.level;
  req.isLead = atLeast(access.level, 'lead');
  req.isWorker = (await tasks.assigneeIds(task.task_id)).includes(req.user.user_id);
  next();
}
const leadOnly = (req, res, next) => {
  if (!req.isLead) throw new AppError(403, 'Only a team leader or manager can do this.');
  next();
};
const workerOrLead = (req, res, next) => {
  if (!req.isLead && !req.isWorker) throw new AppError(403, 'Only people assigned to this task can do this.');
  next();
};

async function checkTask(data, projectId, current = {}) {
  const start = data.start_date === undefined ? current.start_date : data.start_date;
  const due = data.due_date === undefined ? current.due_date : data.due_date;
  if (start && due && due < start) throw new AppError(422, 'The due date must be after the start date.', { due_date: 'Must be after the start date.' });
  if (data.milestone_id) {
    const milestone = await Milestone.findByPk(data.milestone_id);
    if (milestone?.project_id !== projectId) throw new AppError(422, 'Choose a milestone from this project.');
  }
  if (data.sprint_id) {
    const sprint = await Sprint.findByPk(data.sprint_id);
    if (sprint?.project_id !== projectId || sprint.status === 'Completed') throw new AppError(422, 'Choose an open sprint from this project.');
  }
  if (data.label_ids?.length && await Label.count({ where: { project_id: projectId, label_id: data.label_ids } }) !== new Set(data.label_ids).size) {
    throw new AppError(422, 'Choose labels from this project.');
  }
}

async function setLabels(taskId, labelIds, transaction) {
  await TaskLabel.destroy({ where: { task_id: taskId }, transaction });
  await TaskLabel.bulkCreate([...new Set(labelIds)].map((label_id) => ({ task_id: taskId, label_id })), { transaction });
}

async function list(req, res) {
  const ids = await visibleProjectIds(req.user, 'member');
  if (!ids.length) return res.json([]);
  const where = ['t.project_id IN (:ids)'];
  if (req.query.scope !== 'all') where.push('EXISTS (SELECT 1 FROM task_assignments a WHERE a.task_id = t.task_id AND a.user_id = :user)');
  if (req.query.status === 'open') where.push("t.status <> 'Completed'");
  return res.json(await tasks.findTasks(where.join(' AND '), { ids, user: req.user.user_id }));
}

/** Tasks waiting for a decision from this user. */
async function reviews(req, res) {
  const ids = await visibleProjectIds(req.user, 'lead');
  res.json(ids.length ? await tasks.findTasks("t.project_id IN (:ids) AND t.status = 'In Review'", { ids }) : []);
}

async function create(req, res) {
  const { assignee_ids = [], project_id, label_ids, send_email = true, ...input } = req.data;
  const data = { ...input, label_ids };
  const { level, project } = await requireProject(req.user, project_id, 'member');
  if (['Completed', 'Cancelled'].includes(project.status)) throw new AppError(409, `This project is ${project.status.toLowerCase()}, so tasks cannot be added.`);
  if (!atLeast(level, 'lead') && assignee_ids.some((id) => id !== req.user.user_id)) {
    throw new AppError(403, 'You can create tasks for yourself. A team leader or manager assigns tasks to others.');
  }
  await checkTask(data, project_id);
  let added;
  const task = await sequelize.transaction(async (transaction) => {
    const created = await Task.create({ ...input, project_id, created_by: req.user.user_id, board_position: 9999 }, { transaction });
    added = await tasks.setAssignees(created, assignee_ids, transaction);
    if (label_ids) await setLabels(created.task_id, label_ids, transaction);
    return created;
  });
  await tasks.tellAssigned(task, added, req.user, { email: send_email });
  await log(req, 'task.created', task.task_title, project_id);
  tasks.changed(task);
  await tasks.publish('task.created', task, req.user);
  res.status(201).json(await tasks.findTask(task.task_id));
}

async function get(req, res) {
  const id = req.task.task_id;
  const [task, subtasks, dependencies, comments, timeLogs, attachments, history, commits, fields, labels, sprints, watching] = await Promise.all([
    tasks.findTask(id),
    Subtask.findAll({ where: { task_id: id } }),
    query(`SELECT d.dependency_id, t.task_id, t.task_title, t.status FROM task_dependencies d JOIN tasks t ON t.task_id = d.depends_on_task_id
      WHERE d.task_id = :id`, { id }),
    query('SELECT c.*, u.full_name FROM comments c JOIN users u ON u.user_id = c.user_id WHERE task_id = :id ORDER BY comment_id', { id }),
    query(`SELECT l.*, u.full_name FROM time_logs l JOIN users u ON u.user_id = l.user_id WHERE task_id = :id ORDER BY log_date DESC, time_log_id DESC`, { id }),
    query(`SELECT a.attachment_id, a.original_name, a.size_bytes, a.created_at, a.uploaded_by, u.full_name
      FROM attachments a JOIN users u ON u.user_id = a.uploaded_by WHERE task_id = :id`, { id }),
    query('SELECT h.*, u.full_name FROM task_history h LEFT JOIN users u ON u.user_id = h.user_id WHERE task_id = :id ORDER BY history_id DESC LIMIT 50', { id }),
    Commit.findAll({ where: { task_id: id }, order: [['commit_id', 'DESC']], limit: 20 }),
    query(`SELECT f.field_id, f.name, f.field_type, f.options, v.value FROM custom_fields f LEFT JOIN custom_field_values v ON v.field_id = f.field_id AND v.task_id = :id
      WHERE f.project_id = :project ORDER BY f.field_id`, { id, project: req.task.project_id }),
    Label.findAll({ where: { project_id: req.task.project_id }, order: ['name'] }),
    Sprint.findAll({ where: { project_id: req.task.project_id, status: ['Planned', 'Active'] }, attributes: ['sprint_id', 'name'] }),
    TaskWatcher.count({ where: { task_id: id, user_id: req.user.user_id } }),
  ]);
  res.json({
    ...task, subtasks, dependencies, comments, time_logs: timeLogs, attachments, history, commits, project_labels: labels, sprints, watching: Boolean(watching),
    custom_fields: fields.map((f) => ({ ...f, options: typeof f.options === 'string' ? JSON.parse(f.options) : f.options })),
    can_edit: req.isLead, can_work: req.isLead || req.isWorker,
    people: (await projectPeople(task.project_id)).map(({ user_id, full_name }) => ({ user_id, full_name })),
    milestones: await Milestone.findAll({ where: { project_id: task.project_id }, attributes: ['milestone_id', 'title'] }),
  });
}

async function update(req, res) {
  const { assignee_ids, label_ids, send_email = true, ...data } = req.data;
  if (!req.isLead) {
    const allowed = Object.keys(data).every((key) => key === 'description') && assignee_ids === undefined && label_ids === undefined;
    if (!allowed) throw new AppError(403, 'You can change the description. A team leader or manager changes the rest.');
  }
  await checkTask({ ...data, label_ids }, req.task.project_id, req.task);
  const before = await tasks.findTask(req.task.task_id);
  let added = [];
  await sequelize.transaction(async (transaction) => {
    await req.task.update(data, { transaction });
    if (assignee_ids) added = await tasks.setAssignees(req.task, assignee_ids, transaction);
    if (label_ids) await setLabels(req.task.task_id, label_ids, transaction);
  });
  await tasks.tellAssigned(req.task, added, req.user, { email: send_email });
  await log(req, 'task.updated', req.task.task_title, req.task.project_id);
  tasks.changed(req.task);
  const after = await tasks.findTask(req.task.task_id);
  const names = (t) => ({
    title: t.task_title, description: t.description, priority: t.priority, 'start date': t.start_date, 'due date': t.due_date, 'estimated hours': t.estimated_hours,
    milestone: t.milestone_title, sprint: t.sprint_name, repeats: t.recurrence, 'assigned to': t.assignees.map((a) => a.full_name).sort().join(', '), labels: t.labels.map((l) => l.name).sort().join(', '),
  });
  await tasks.recordHistory(req.task, names(before), names(after), { userId: req.user.user_id });
  const left = before.assignees.map((a) => a.user_id).filter((id) => !after.assignees.some((a) => a.user_id === id));
  await notify(left, { type: 'task', title: 'You were taken off a task', body: after.task_title, link: `/projects/${after.project_id}` }, { except: req.user.user_id, email: send_email });
  await tasks.tellChanges(req.task, names(before), names(after), req.user, { skip: [...added, ...left], email: send_email });
  res.json(after);
}

/** Emails chosen project members about a task, with an optional message. */
async function emailTask(req, res) {
  const people = new Set((await projectPeople(req.task.project_id)).map((p) => p.user_id));
  if (req.data.user_ids.some((id) => !people.has(id))) throw new AppError(422, 'Only members of this project can be emailed.');
  const results = await emailPeople(req.data.user_ids, {
    type: 'activity', title: `About the task: ${req.task.task_title}`, body: req.data.message ? `${req.user.full_name} wrote:\n\n${req.data.message}` : `${req.user.full_name} asks you to look at this task.`,
    link: `/tasks?open=${req.task.task_id}`, details: await tasks.taskDetails(req.task.task_id),
  });
  await log(req, 'task.emailed', req.task.task_title, req.task.project_id);
  res.json({ results });
}

/** The person doing a late task tells the leaders why, and can suggest a new due date. It is saved as a comment. */
async function explainDelay(req, res) {
  if (req.task.status === 'Completed' || !req.task.due_date) throw new AppError(422, 'This task has no open deadline.');
  const { reason, new_due_date: date } = req.data;
  if (date && date < today()) throw new AppError(422, 'The new date cannot be in the past.', { new_due_date: 'Choose today or later.' });
  const comment = await Comment.create({ task_id: req.task.task_id, user_id: req.user.user_id, body: `Reason for the delay: ${reason}${date ? `\nSuggested new due date: ${date}` : ''}` });
  const project = await Project.findByPk(req.task.project_id);
  const leads = (await projectPeople(req.task.project_id)).filter((p) => p.project_role === 'Team Leader' || p.user_id === project.manager_id).map((p) => p.user_id);
  await notify([...new Set([...leads, ...await tasks.followers(req.task)])], {
    type: 'deadline', title: `${req.user.full_name} explained the delay of ${req.task.task_title}`,
    body: `${reason}${date ? `\n\nSuggested new due date: ${new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}. To accept it, open the task and choose Move dates.` : ''}`,
    link: `/tasks?open=${req.task.task_id}`, details: await tasks.taskDetails(req.task.task_id),
  }, { except: req.user.user_id });
  tasks.changed(req.task);
  res.status(201).json({ ...comment.toJSON(), full_name: req.user.full_name });
}
const sendReminders = async (req, res) => res.json(await deadlines.sendReminders(req.user, req.data));

async function remove(req, res) {
  const files = await Attachment.findAll({ where: { task_id: req.task.task_id } });
  const people = await tasks.followers(req.task);
  await req.task.destroy();
  await notify(people, { type: 'activity', title: `${req.task.task_title} was deleted`, body: `By ${req.user.full_name}`, link: `/projects/${req.task.project_id}`, details: [['Project', req.project.project_name]] }, { except: req.user.user_id });
  await Promise.all(files.map((f) => removeFile(f.stored_name)));
  await log(req, 'task.deleted', req.task.task_title, req.task.project_id);
  tasks.changed(req.task);
  res.status(204).end();
}

async function move(req, res) {
  const from = req.task.status;
  const next = await tasks.moveTask({ task: req.task, status: req.data.status, position: req.data.position, email: req.data.send_email, level: req.level, user: req.user });
  if (from !== req.data.status) await log(req, 'task.status', `${req.task.task_title}: ${req.data.status}`, req.task.project_id);
  res.json({ task: await tasks.findTask(req.task.task_id), next_task_id: next?.task_id || null });
}

async function review(req, res) {
  if (req.task.status !== 'In Review') throw new AppError(409, 'This task is not waiting for review.');
  const { approved, note } = req.data;
  if (approved) await tasks.moveTask({ task: req.task, status: 'Completed', level: req.level, user: req.user, reviewNote: note });
  else {
    if (!note) throw new AppError(422, 'Say what needs to change.', { note: 'Say what needs to change.' });
    await tasks.requestChanges(req.task, req.user, note);
  }
  await log(req, approved ? 'task.approved' : 'task.changes_requested', req.task.task_title, req.task.project_id);
  res.json(await tasks.findTask(req.task.task_id));
}

async function child(Model, req) {
  const item = await Model.findByPk(req.params.id);
  if (!item || item.task_id !== req.task.task_id) throw new AppError(404, 'Not found.');
  return item;
}
async function addSubtask(req, res) {
  const subtask = await Subtask.create({ ...req.data, task_id: req.task.task_id, is_done: false });
  tasks.changed(req.task);
  await tasks.tellActivity(req.task, req.user, `New subtask in ${req.task.task_title}`, subtask.title);
  res.status(201).json(subtask);
}
async function updateSubtask(req, res) {
  const subtask = await child(Subtask, req);
  const was = Boolean(subtask.is_done);
  await subtask.update(req.data);
  tasks.changed(req.task);
  if (Boolean(subtask.is_done) !== was) await tasks.tellActivity(req.task, req.user, `Subtask ${was ? 'reopened' : 'done'} in ${req.task.task_title}`, subtask.title);
  res.json(subtask);
}
async function removeSubtask(req, res) {
  await (await child(Subtask, req)).destroy();
  tasks.changed(req.task);
  res.status(204).end();
}
async function addDependency(req, res) {
  await tasks.addDependency(req.task, req.data.depends_on_task_id);
  tasks.changed(req.task);
  res.status(201).json(await tasks.findTask(req.task.task_id));
}
async function removeDependency(req, res) {
  await (await child(TaskDependency, req)).destroy();
  tasks.changed(req.task);
  res.status(204).end();
}

async function addComment(req, res) {
  const comment = await Comment.create({ task_id: req.task.task_id, user_id: req.user.user_id, body: req.data.body });
  const people = await projectPeople(req.task.project_id);
  const named = mentioned(comment.body, people);
  const link = `/tasks?open=${req.task.task_id}`;
  const from = { except: req.user.user_id };
  const details = await tasks.taskDetails(req.task.task_id);
  await notify(named, { type: 'mention', title: `${req.user.full_name} mentioned you`, body: comment.body, link, details }, { ...from });
  const others = (await tasks.followers(req.task)).filter((id) => !named.includes(id));
  await notify(others, { type: 'comment', title: `New comment on ${req.task.task_title}`, body: `${req.user.full_name} wrote:\n\n${comment.body}`, link, details }, from);
  tasks.changed(req.task);
  res.status(201).json({ ...comment.toJSON(), full_name: req.user.full_name });
}
async function removeComment(req, res) {
  const comment = await child(Comment, req);
  if (comment.user_id !== req.user.user_id && !req.isLead) throw new AppError(403, 'You can only delete your own comments.');
  await comment.destroy();
  res.status(204).end();
}

async function addTime(req, res) {
  if (req.data.log_date > today()) throw new AppError(422, 'You cannot log time for a future date.', { log_date: 'Choose today or earlier.' });
  await assertUnlocked(req.user.user_id, req.data.log_date);
  const entry = await TimeLog.create({ ...req.data, task_id: req.task.task_id, user_id: req.user.user_id });
  await tasks.refreshActualHours(req.task.task_id);
  res.status(201).json(entry);
}
async function removeTime(req, res) {
  const entry = await child(TimeLog, req);
  if (entry.user_id !== req.user.user_id && !req.isLead) throw new AppError(403, 'You can only delete your own time.');
  await assertUnlocked(entry.user_id, entry.log_date);
  if (entry.invoice_id) throw new AppError(409, 'This time is on an invoice.');
  await entry.destroy();
  await tasks.refreshActualHours(req.task.task_id);
  res.status(204).end();
}

const runningTimer = (userId) => TimeLog.findOne({ where: { user_id: userId, ended_at: null, started_at: { [require('sequelize').Op.ne]: null } } });
async function stop(entry) {
  const ended_at = new Date();
  const hours = Math.max(0.01, Number(((ended_at - entry.started_at) / 3600000).toFixed(2)));
  await entry.update({ ended_at, hours });
  await tasks.refreshActualHours(entry.task_id);
  return entry;
}
/** Only one timer runs per person, so starting one stops the other. */
async function startTimer(req, res) {
  const running = await runningTimer(req.user.user_id);
  if (running?.task_id === req.task.task_id) return res.json(running);
  if (running) await stop(running);
  await assertUnlocked(req.user.user_id, today());
  const entry = await TimeLog.create({ task_id: req.task.task_id, user_id: req.user.user_id, log_date: today(), hours: 0, started_at: new Date() });
  return res.status(201).json(entry);
}
async function stopTimer(req, res) {
  const running = await runningTimer(req.user.user_id);
  if (!running) throw new AppError(409, 'No timer is running.');
  res.json(await stop(running));
}
async function currentTimer(req, res) {
  const running = await runningTimer(req.user.user_id);
  if (!running) return res.json(null);
  const task = await Task.findByPk(running.task_id);
  return res.json({ task_id: task.task_id, task_title: task.task_title, started_at: running.started_at });
}

module.exports = {
  rules, load, leadOnly, workerOrLead, list, reviews, create, get, update, emailTask, explainDelay, sendReminders, remove, move, review, addSubtask, updateSubtask,
  removeSubtask, setLabels, addDependency, removeDependency, addComment, removeComment, addTime, removeTime, startTimer, stopTimer, currentTimer,
};
