/** Labels, custom fields, bulk changes, CSV, watching, board limits, automations, webhooks and GitHub commits. */
const crypto = require('crypto');
const { body } = require('express-validator');
const { sequelize, Task, Project, Label, CustomField, CustomFieldValue, TaskWatcher, TaskLabel, Automation, Webhook, Commit } = require('../models');
const AppError = require('../utils/AppError');
const taskService = require('../services/taskService');
const events = require('../services/eventService');
const { requireProject, projectPeople } = require('../services/accessService');
const { log } = require('../services/activityService');
const { notify } = require('../services/notificationService');
const { encrypt, decrypt, randomToken, sameText } = require('../utils/security');
const { parseCsv, toCsv } = require('../utils/csv');

const optional = { values: 'null' };
const name = (max) => body('name').isString().trim().isLength({ min: 1, max }).withMessage('Enter a name.');
const rules = {
  label: [name(40), body('color').matches(/^#[0-9a-f]{6}$/i).withMessage('Choose a color.')],
  field: [name(60), body('field_type').isIn(['Text', 'Number', 'Date', 'Choice']), body('options').optional(optional).isArray({ max: 30 }), body('options.*').isString().trim().isLength({ min: 1, max: 60 })],
  fieldValue: [body('value').optional(optional).custom((v) => ['string', 'number'].includes(typeof v) && String(v).length <= 500).withMessage('This value is too long.')],
  wip: [body('limits').isObject(), ...taskService.STATUSES.slice(0, 3).map((s) => body(`limits["${s}"]`).optional(optional).isInt({ min: 0, max: 999 }).withMessage('Enter a number from 0 to 999.').toInt())],
  bulk: [body('task_ids').isArray({ min: 1, max: 100 }).withMessage('Choose 1 to 100 tasks.'), body('task_ids.*').isInt().toInt(),
    body('action').isIn(['status', 'priority', 'assign', 'label', 'due_date', 'delete']), body('value').optional(optional)],
  csv: [body('csv').isString().isLength({ min: 5, max: 190000 }).withMessage('The file is empty or too large.'), body('confirm').isBoolean().toBoolean()],
  automation: [name(120), body('trigger_event').isIn(Object.keys(events.EVENTS)), body('condition_priority').optional(optional).isIn(taskService.PRIORITIES),
    body('action').isIn(['set_priority', 'add_label', 'assign', 'comment', 'notify_manager']), body('action_value').isString().trim().isLength({ min: 1, max: 500 }).withMessage('Choose or enter a value.')],
  active: [body('is_active').isBoolean().toBoolean()],
  webhook: [name(100), body('url').isString().trim().isLength({ max: 500 }), body('format').isIn(['Slack', 'Teams', 'Discord', 'JSON']), body('events').isArray({ min: 1 }).withMessage('Choose at least one event.'), body('events.*').isIn(Object.keys(events.EVENTS))],
};
const own = (req) => ({ project_id: req.project.project_id });
async function child(Model, req) {
  const item = await Model.findByPk(req.params.id);
  if (!item || item.project_id !== req.project.project_id) throw new AppError(404, 'Not found.');
  return item;
}
const remove = (Model) => async (req, res) => { await (await child(Model, req)).destroy(); res.status(204).end(); };

/** Everything the project's Settings tab needs. Webhook addresses are shown only in part. */
async function settings(req, res) {
  const [labels, fields, automations, hooks] = await Promise.all([Label, CustomField, Automation, Webhook].map((M) => M.findAll({ where: own(req) })));
  res.json({
    labels, fields, automations, wip_limits: req.project.wip_limits || {}, events: events.EVENTS, github_ready: Boolean(req.project.github_secret),
    webhooks: hooks.map(({ webhook_id, name: title, format, events: list, is_active, last_result, last_sent_at, url }) => ({ webhook_id, name: title, format, events: list, is_active, last_result, last_sent_at, host: new URL(decrypt(url)).host })),
  });
}
const createLabel = async (req, res) => res.status(201).json(await Label.create({ ...req.data, ...own(req) }));
async function createField(req, res) {
  const options = [...new Set(req.data.options || [])];
  if (req.data.field_type === 'Choice' && options.length < 2) throw new AppError(422, 'Enter at least two choices.', { options: 'Enter at least two choices.' });
  res.status(201).json(await CustomField.create({ ...req.data, options: req.data.field_type === 'Choice' ? options : null, ...own(req) }));
}
async function setFieldValue(req, res) {
  const field = await CustomField.findByPk(req.params.id);
  if (!field || field.project_id !== req.task.project_id) throw new AppError(404, 'Field not found.');
  const where = { task_id: req.task.task_id, field_id: field.field_id };
  const value = String(req.data.value ?? '').trim();
  const before = (await CustomFieldValue.findOne({ where }))?.value;
  if (!value) await CustomFieldValue.destroy({ where });
  else {
    const ok = { Text: true, Number: Number.isFinite(Number(value)), Date: /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)), Choice: field.options?.includes(value) }[field.field_type];
    if (!ok) throw new AppError(422, { Number: 'Enter a number.', Date: 'Enter a date.', Choice: 'Choose one of the options.' }[field.field_type]);
    await CustomFieldValue.upsert({ ...where, value });
  }
  await taskService.recordHistory(req.task, { [field.name.slice(0, 40)]: before }, { [field.name.slice(0, 40)]: value }, { userId: req.user.user_id });
  taskService.changed(req.task);
  res.status(204).end();
}
async function setWip(req, res) {
  const limits = Object.fromEntries(Object.entries(req.data.limits).filter(([status, n]) => taskService.STATUSES.includes(status) && n > 0));
  await req.project.update({ wip_limits: limits });
  res.json(limits);
}
async function watch(req, res) {
  const where = { task_id: req.task.task_id, user_id: req.user.user_id };
  if (req.method === 'DELETE') await TaskWatcher.destroy({ where }); else await TaskWatcher.findOrCreate({ where });
  res.status(204).end();
}

/** Applies one change to many tasks. Each task follows the same rules as a single change, and failures are reported. */
async function bulk(req, res) {
  const { task_ids, action, value } = req.data;
  const { user } = req;
  const result = { done: 0, failed: [] };
  for (const id of [...new Set(task_ids)]) {
    const task = await Task.findByPk(id);
    try {
      if (!task) throw new AppError(404, 'Task not found.');
      const { level } = await requireProject(user, task.project_id, 'lead');
      const before = await taskService.findTask(id);
      if (action === 'status') {
        if (!taskService.STATUSES.includes(value)) throw new AppError(422, 'Choose a status.');
        await taskService.moveTask({ task, status: value, level, user });
      } else if (action === 'delete') {
        const people = await taskService.followers(task);
        await task.destroy();
        await notify(people, { type: 'activity', title: `${task.task_title} was deleted`, body: `By ${user.full_name}`, link: `/projects/${task.project_id}` }, { except: user.user_id });
      }
      else if (action === 'priority') {
        if (!taskService.PRIORITIES.includes(value)) throw new AppError(422, 'Choose a priority.');
        await task.update({ priority: value });
        await taskService.recordHistory(task, { priority: before.priority }, { priority: value }, { userId: user.user_id });
        await taskService.tellChanges(task, { priority: before.priority }, { priority: value }, user);
      } else if (action === 'due_date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || Number.isNaN(Date.parse(value))) throw new AppError(422, 'Enter a valid date.');
        if (task.start_date && value < task.start_date) throw new AppError(422, 'The due date is before the start date.');
        await task.update({ due_date: value });
        await taskService.recordHistory(task, { 'due date': before.due_date }, { 'due date': value }, { userId: user.user_id });
        await taskService.tellChanges(task, { 'due date': before.due_date }, { 'due date': value }, user);
      } else if (action === 'assign') {
        let added;
        await sequelize.transaction(async (transaction) => { added = await taskService.setAssignees(task, [...before.assignees.map((a) => a.user_id), Number(value)], transaction); });
        await taskService.tellAssigned(task, added, user);
        const names = (t) => t.assignees.map((a) => a.full_name).sort().join(', ');
        const people = [{ 'assigned to': names(before) }, { 'assigned to': names(await taskService.findTask(id)) }];
        await taskService.recordHistory(task, ...people, { userId: user.user_id });
        await taskService.tellChanges(task, ...people, user, { skip: added });
      } else if (action === 'label') {
        const label = await Label.findOne({ where: { label_id: Number(value) || 0, project_id: task.project_id } });
        if (!label) throw new AppError(422, 'This label belongs to another project.');
        await TaskLabel.findOrCreate({ where: { task_id: id, label_id: label.label_id } });
      }
      taskService.changed(task);
      result.done += 1;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      result.failed.push({ task: task?.task_title || `T-${id}`, reason: error.message });
    }
  }
  await log(req, 'task.bulk', `${action} for ${result.done} tasks`);
  res.json(result);
}

// CSV -------------------------------------------------------------------------------
const COLUMNS = ['Title', 'Description', 'Priority', 'Assigned to', 'Start date', 'Due date', 'Estimated hours', 'Skills', 'Labels'];
async function exportCsv(req, res) {
  const tasks = await taskService.findTasks('t.project_id = :id', { id: req.project.project_id }, 't.task_id');
  const rows = tasks.map((t) => [t.task_title, t.description, t.priority, t.assignees.map((a) => a.full_name).join('; '), t.start_date, t.due_date, t.estimated_hours, t.required_skills, t.labels.map((l) => l.name).join('; '), t.status, t.actual_hours]);
  res.type('text/csv').attachment(`tasks-project-${req.project.project_id}.csv`).send(toCsv([[...COLUMNS, 'Status', 'Actual hours'], ...rows]));
}
async function importCsv(req, res) {
  const [header, ...lines] = parseCsv(req.data.csv);
  const at = (column) => header.findIndex((h) => h.toLowerCase() === column.toLowerCase());
  if (!header || at('Title') < 0) throw new AppError(422, `The first row must hold column names, with at least "Title". Known names: ${COLUMNS.join(', ')}.`);
  if (lines.length > 300) throw new AppError(422, 'Import at most 300 tasks at a time.');
  const people = new Map((await projectPeople(req.project.project_id)).flatMap((p) => [[p.full_name.toLowerCase(), p], [p.email.toLowerCase(), p]]));
  const labels = new Map((await Label.findAll({ where: own(req) })).map((l) => [l.name.toLowerCase(), l]));
  const list = (value) => value.split(/[;|]/).map((v) => v.trim()).filter(Boolean);
  const rows = lines.map((line, i) => {
    const get = (column) => (at(column) < 0 ? '' : line[at(column)] || '');
    const problems = [];
    const date = (column) => { const v = get(column); if (!v) return null; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))) return v; problems.push(`${column} must look like 2026-12-31`); return null; };
    const priority = get('Priority') ? taskService.PRIORITIES.find((p) => p.toLowerCase() === get('Priority').toLowerCase()) : 'Medium';
    if (!priority) problems.push('Unknown priority');
    const hours = Number(get('Estimated hours') || 0);
    if (!(hours >= 0 && hours <= 10000)) problems.push('Estimated hours must be a number');
    const title = get('Title');
    if (title.length < 2 || title.length > 200) problems.push('Title needs 2 to 200 characters');
    const find = (column, map, what) => list(get(column)).map((v) => { const found = map.get(v.toLowerCase()); if (!found) problems.push(`${what}: ${v}`); return found; }).filter(Boolean);
    const start_date = date('Start date');
    const due_date = date('Due date');
    if (start_date && due_date && due_date < start_date) problems.push('Due date is before the start date');
    return { line: i + 2, problems, people: find('Assigned to', people, 'Not in this project'), labels: find('Labels', labels, 'Unknown label'),
      data: { task_title: title, description: get('Description').slice(0, 5000) || null, priority, start_date, due_date, estimated_hours: hours || 0, required_skills: get('Skills').slice(0, 500) || null } };
  });
  const bad = rows.filter((r) => r.problems.length);
  if (!req.data.confirm) {
    return res.json({ total: rows.length, problems: bad.map((r) => ({ line: r.line, text: r.problems.join('. ') })), preview: rows.slice(0, 8).map((r) => ({ ...r.data, people: r.people.map((p) => p.full_name).join(', ') })) });
  }
  if (bad.length || !rows.length) throw new AppError(422, 'Fix the problems in the file first.');
  const created = [];
  await sequelize.transaction(async (transaction) => {
    for (const [i, r] of rows.entries()) {
      const task = await Task.create({ ...r.data, ...own(req), created_by: req.user.user_id, board_position: 5000 + i }, { transaction });
      const added = await taskService.setAssignees(task, r.people.map((p) => p.user_id), transaction);
      await TaskLabel.bulkCreate(r.labels.map((l) => ({ task_id: task.task_id, label_id: l.label_id })), { transaction });
      created.push({ task, added });
    }
  });
  for (const { task, added } of created) await taskService.tellAssigned(task, added, req.user);
  await log(req, 'task.imported', `${created.length} tasks`, req.project.project_id);
  taskService.changed(created[0].task);
  return res.status(201).json({ created: created.length });
}

// Automations and webhooks ---------------------------------------------------------------
async function createAutomation(req, res) {
  const { action, action_value } = req.data;
  if (action === 'set_priority' && !taskService.PRIORITIES.includes(action_value)) throw new AppError(422, 'Choose a priority.');
  if (action === 'add_label' && !await Label.findOne({ where: { ...own(req), label_id: Number(action_value) || 0 } })) throw new AppError(422, 'Choose a label.');
  if (action === 'assign' && !(await projectPeople(req.project.project_id)).some((p) => p.user_id === Number(action_value))) throw new AppError(422, 'Choose a person from this project.');
  const saved = await Automation.create({ ...req.data, ...own(req) });
  await log(req, 'automation.created', saved.name, req.project.project_id);
  res.status(201).json(saved);
}
const toggle = (Model) => async (req, res) => { await (await child(Model, req)).update(req.data); res.status(204).end(); };
async function createWebhook(req, res) {
  const problem = events.badUrl(req.data.url);
  if (problem) throw new AppError(422, problem, { url: problem });
  const secret = randomToken();
  const saved = await Webhook.create({ ...req.data, url: encrypt(req.data.url), secret: encrypt(secret), ...own(req) });
  await log(req, 'webhook.created', saved.name, req.project.project_id);
  res.status(201).json({ webhook_id: saved.webhook_id, secret });
}
async function testWebhook(req, res) {
  const hook = await child(Webhook, req);
  const text = `Test message from ${req.project.project_name}`;
  res.json({ result: await events.callWebhook(hook, text, { event: 'test', text }) });
}

// GitHub ---------------------------------------------------------------------------------
async function githubSecret(req, res) {
  const secret = randomToken();
  await req.project.update({ github_secret: encrypt(secret) });
  res.json({ secret, path: `/api/hooks/github/${req.project.project_id}` });
}
/** Receives pushes from GitHub. Commits that mention T-12 are linked to task 12. "Fixes T-12" also sends it for review. */
async function githubPush(req, res) {
  const project = await Project.findByPk(req.params.projectId);
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const expected = project?.github_secret && `sha256=${crypto.createHmac('sha256', decrypt(project.github_secret)).update(raw).digest('hex')}`;
  if (!expected || !sameText(expected, req.get('x-hub-signature-256') || '')) throw new AppError(401, 'The signature is not correct.');
  if (req.get('x-github-event') !== 'push') return res.json({ linked: 0 });
  let push;
  try { push = JSON.parse(raw); } catch { throw new AppError(400, 'Set the content type to application/json in GitHub.'); }
  let linked = 0;
  for (const commit of (push.commits || []).slice(0, 100)) {
    const message = String(commit.message || '');
    if (!/^[0-9a-f]{40}$/.test(commit.id || '')) continue;
    for (const match of new Set([...message.matchAll(/\bT-(\d{1,9})\b/gi)].map((m) => Number(m[1])))) {
      const task = await Task.findOne({ where: { task_id: match, project_id: project.project_id } });
      if (!task) continue;
      const url = /^https:\/\/github\.com\//.test(commit.url || '') ? commit.url.slice(0, 500) : null;
      const [, isNew] = await Commit.findOrCreate({ where: { task_id: task.task_id, sha: commit.id }, defaults: { message: message.split('\n')[0].slice(0, 300), author: String(commit.author?.name || '').slice(0, 150), url, committed_at: new Date(commit.timestamp || Date.now()) } });
      if (!isNew) continue;
      linked += 1;
      if (new RegExp(`\\b(fix(es|ed)?|close[sd]?|resolve[sd]?)\\s+T-${match}\\b`, 'i').test(message) && ['Pending', 'In Progress'].includes(task.status)) {
        await taskService.moveTask({ task, status: 'In Review', level: 'lead', user: { user_id: null, full_name: 'GitHub' }, source: 'GitHub' })
          .catch((error) => { if (!(error instanceof AppError)) throw error; }); // Blocked, or the column is full: the commit is still linked.
      }
      taskService.changed(task);
    }
  }
  return res.json({ linked });
}

module.exports = {
  rules, settings, createLabel, createField, setFieldValue, setWip, watch, bulk, exportCsv, importCsv, createAutomation, createWebhook, testWebhook, githubSecret, githubPush,
  removeLabel: remove(Label), removeField: remove(CustomField), removeAutomation: remove(Automation), removeWebhook: remove(Webhook), toggleAutomation: toggle(Automation), toggleWebhook: toggle(Webhook),
};
