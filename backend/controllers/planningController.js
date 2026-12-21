/** Sprints, schedule analysis, baselines, templates, change requests and goals. */
const { body } = require('express-validator');
const {
  sequelize, query, Task, Project, Milestone, TaskDependency, Subtask, Sprint, Baseline, ProjectTemplate, ChangeRequest, Goal, KeyResult, User,
} = require('../models');
const AppError = require('../utils/AppError');
const planning = require('../services/planningService');
const metrics = require('../services/metricsService');
const taskService = require('../services/taskService');
const { visibleProjectIds } = require('../services/accessService');
const { notify } = require('../services/notificationService');
const { log } = require('../services/activityService');
const { today, addDays, daysBetween, toDay } = require('../utils/dates');

const optional = { values: 'null' };
const day = (field) => body(field).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.');
const text = (field, max, message) => body(field).isString().trim().isLength({ min: 2, max }).withMessage(message);
const rules = {
  sprint: [text('name', 120, 'Enter a name.'), body('goal').optional(optional).isString().trim().isLength({ max: 500 }), day('start_date'), day('end_date')],
  assign: [body('task_ids').isArray({ min: 1, max: 200 }).withMessage('Choose at least one task.'), body('task_ids.*').isInt().toInt()],
  complete: [body('move_to').optional(optional).isInt().toInt()],
  shift: [day('due_date'), body('apply').isBoolean().toBoolean()],
  baseline: [text('name', 120, 'Enter a name.')],
  template: [text('name', 150, 'Enter a name.')],
  fromTemplate: [text('project_name', 200, 'Enter a project name.'), day('start_date')],
  change: [text('title', 200, 'Enter a title.'), text('reason', 3000, 'Give a reason.'), body('new_end_date').optional(optional).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.'),
    body('budget_change').optional().isFloat({ min: -9999999999, max: 9999999999 }).withMessage('Enter an amount.').toFloat()],
  decision: [body('approved').isBoolean().toBoolean(), body('note').optional(optional).isString().trim().isLength({ max: 500 })],
  goal: [text('title', 200, 'Enter a goal.'), body('description').optional(optional).isString().trim().isLength({ max: 1000 }), body('due_date').optional(optional).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.')],
  keyResult: [text('title', 200, 'Enter a key result.'), body('project_id').optional(optional).isInt().toInt(), body('unit').optional(optional).isString().trim().isLength({ max: 20 }),
    ...['start_value', 'target_value', 'current_value'].map((f) => body(f).optional().isFloat({ min: -1e11, max: 1e11 }).withMessage('Enter a number.').toFloat())],
};
const now = () => new Date();
const projectTasks = (projectId) => taskService.findTasks('t.project_id = :projectId', { projectId });

async function child(Model, req) {
  const item = await Model.findByPk(req.params.id);
  if (!item || item.project_id !== req.project.project_id) throw new AppError(404, 'Not found.');
  return item;
}

// Sprints -------------------------------------------------------------------------
async function sprints(req, res) {
  const id = req.project.project_id;
  const [list, tasks] = await Promise.all([Sprint.findAll({ where: { project_id: id }, order: ['start_date', 'sprint_id'], raw: true }), projectTasks(id)]);
  const sum = (items) => metrics.round(items.reduce((s, t) => s + t.estimated_hours, 0));
  const finished = list.filter((s) => s.status === 'Completed').slice(-3);
  const active = list.find((s) => s.status === 'Active');
  const inActive = active ? tasks.filter((t) => t.sprint_id === active.sprint_id) : [];
  const days = active ? Array.from({ length: daysBetween(active.start_date, active.end_date) + 1 }, (_, i) => addDays(active.start_date, i)) : [];
  res.json({
    sprints: list.map((s) => { const own = tasks.filter((t) => t.sprint_id === s.sprint_id); return { ...s, task_count: own.length, hours: sum(own), done_hours: sum(own.filter((t) => t.status === 'Completed')) }; }),
    tasks: tasks.filter((t) => t.status !== 'Completed' || t.sprint_id === active?.sprint_id),
    velocity: finished.length ? metrics.round(finished.reduce((s, x) => s + x.completed_hours, 0) / finished.length) : null,
    burndown: days.map((d, i) => ({
      day: d, planned: metrics.round(sum(inActive) * (1 - i / Math.max(1, days.length - 1))),
      remaining: d > today() ? null : sum(inActive.filter((t) => !t.completed_at || toDay(t.completed_at) > d)),
    })),
  });
}
function checkRange({ start_date, end_date }) {
  if (end_date < start_date) throw new AppError(422, 'The end date must be after the start date.', { end_date: 'Must be after the start date.' });
}
async function saveSprint(req, res) {
  checkRange(req.data);
  if (!req.params.id) return res.status(201).json(await Sprint.create({ ...req.data, project_id: req.project.project_id }));
  const sprint = await child(Sprint, req);
  if (sprint.status === 'Completed') throw new AppError(409, 'A completed sprint cannot change.');
  return res.json(await sprint.update(req.data));
}
async function removeSprint(req, res) {
  const sprint = await child(Sprint, req);
  if (sprint.status !== 'Planned') throw new AppError(409, 'Only a planned sprint can be deleted.');
  await sprint.destroy();
  res.status(204).end();
}
/** Puts tasks into a sprint. Use id 0 to move them back to the backlog. */
async function assignTasks(req, res) {
  let sprint = null;
  if (Number(req.params.id)) {
    sprint = await child(Sprint, req);
    if (sprint.status === 'Completed') throw new AppError(409, 'A completed sprint cannot change.');
  }
  const tasks = await Task.findAll({ where: { task_id: req.data.task_ids, project_id: req.project.project_id } });
  for (const task of tasks.filter((t) => t.status !== 'Completed')) {
    const before = task.sprint_id && (await Sprint.findByPk(task.sprint_id))?.name;
    await task.update({ sprint_id: sprint?.sprint_id || null });
    await taskService.recordHistory(task, { sprint: before }, { sprint: sprint?.name }, { userId: req.user.user_id });
  }
  if (tasks.length) taskService.changed(tasks[0]);
  res.status(204).end();
}
async function startSprint(req, res) {
  const sprint = await child(Sprint, req);
  if (sprint.status !== 'Planned') throw new AppError(409, 'This sprint has already started.');
  if (await Sprint.count({ where: { project_id: sprint.project_id, status: 'Active' } })) throw new AppError(409, 'Complete the active sprint first.');
  const hours = await Task.sum('estimated_hours', { where: { sprint_id: sprint.sprint_id } });
  if (hours === null) throw new AppError(409, 'Add tasks to the sprint first.');
  await sprint.update({ status: 'Active', committed_hours: hours || 0 });
  const people = await query('SELECT DISTINCT a.user_id FROM task_assignments a JOIN tasks t ON t.task_id = a.task_id WHERE t.sprint_id = :id', { id: sprint.sprint_id });
  await notify(people.map((p) => p.user_id), { type: 'project', title: `${sprint.name} has started`, body: sprint.goal, link: `/projects/${sprint.project_id}?tab=sprints` }, { except: req.user.user_id });
  await log(req, 'sprint.started', sprint.name, sprint.project_id);
  res.json(sprint);
}
async function completeSprint(req, res) {
  const sprint = await child(Sprint, req);
  if (sprint.status !== 'Active') throw new AppError(409, 'Only an active sprint can be completed.');
  let target = null;
  if (req.data.move_to) {
    target = await Sprint.findByPk(req.data.move_to);
    if (target?.project_id !== sprint.project_id || target.status !== 'Planned') throw new AppError(422, 'Choose a planned sprint from this project.');
  }
  const where = { sprint_id: sprint.sprint_id };
  await sequelize.transaction(async (transaction) => {
    const done = await Task.sum('estimated_hours', { where: { ...where, status: 'Completed' }, transaction });
    const [moved] = await Task.update({ sprint_id: target?.sprint_id || null }, { where: { ...where, status: ['Pending', 'In Progress', 'In Review'] }, transaction });
    await sprint.update({ status: 'Completed', completed_hours: done || 0, completed_at: now() }, { transaction });
    res.locals.moved = moved;
  });
  await log(req, 'sprint.completed', sprint.name, sprint.project_id);
  res.json({ ...sprint.toJSON(), moved: res.locals.moved });
}

// Schedule analysis -----------------------------------------------------------------
async function schedule(req, res) {
  const { project } = req;
  const tasks = await projectTasks(project.project_id);
  const people = [...new Set(tasks.flatMap((t) => t.assignees.map((a) => a.user_id)))];
  const past = (await metrics.performance(people)).filter((p) => p.estimate_ratio);
  const done = past.reduce((s, p) => s + p.completed_tasks, 0);
  const ratio = done ? Math.min(2, Math.max(0.7, past.reduce((s, p) => s + p.estimate_ratio * p.completed_tasks, 0) / done)) : 1.1;
  const [stats] = await metrics.projectStats([project.project_id]);
  const baselines = await Baseline.findAll({ where: { project_id: project.project_id }, order: [['baseline_id', 'DESC']] });
  res.json({
    end_date: project.end_date, critical_path: planning.criticalPath(tasks, today()), forecast: planning.simulate(tasks, { today: today(), endDate: project.end_date, ratio }),
    estimate_ratio: metrics.round(ratio, 2),
    earned_value: req.user.permissions.has('budget.view') ? planning.earnedValue({ tasks, budget: Number(project.budget), spent: Number(stats.spent), today: today() }) : null,
    baselines: baselines.map((b) => ({ baseline_id: b.baseline_id, name: b.name, created_at: b.created_at, comparison: compare(b.snapshot, tasks, project) })),
  });
}
function compare(snapshot, tasks, project) {
  const old = new Map(snapshot.tasks.map((t) => [t.task_id, t]));
  const current = new Map(tasks.map((t) => [t.task_id, t]));
  return {
    end_date: { before: snapshot.end_date, now: project.end_date }, hours: { before: snapshot.tasks.reduce((s, t) => s + t.hours, 0), now: tasks.reduce((s, t) => s + t.estimated_hours, 0) },
    added: tasks.filter((t) => !old.has(t.task_id)).map((t) => t.task_title), removed: snapshot.tasks.filter((t) => !current.has(t.task_id)).map((t) => t.title),
    moved: tasks.filter((t) => old.get(t.task_id)?.due && t.due_date && old.get(t.task_id).due !== t.due_date)
      .map((t) => ({ task_title: t.task_title, before: old.get(t.task_id).due, now: t.due_date, days: daysBetween(old.get(t.task_id).due, t.due_date) })).sort((a, b) => b.days - a.days),
  };
}
async function createBaseline(req, res) {
  const tasks = await projectTasks(req.project.project_id);
  const snapshot = { end_date: req.project.end_date, tasks: tasks.map((t) => ({ task_id: t.task_id, title: t.task_title, start: t.start_date, due: t.due_date, hours: t.estimated_hours })) };
  const saved = await Baseline.create({ project_id: req.project.project_id, name: req.data.name, snapshot, created_by: req.user.user_id });
  res.status(201).json({ baseline_id: saved.baseline_id });
}
async function removeBaseline(req, res) {
  await (await child(Baseline, req)).destroy();
  res.status(204).end();
}
/** Shows, and on request saves, what happens to waiting tasks when one due date moves. */
async function shift(req, res) {
  const { task } = req;
  if (task.status === 'Completed') throw new AppError(409, 'This task is completed.');
  const all = await projectTasks(task.project_id);
  const changes = planning.shiftPlan(all, task.task_id, req.data.due_date);
  const last = [req.data.due_date, ...changes.map((c) => c.due_date)].sort().at(-1);
  const warning = req.project.end_date && last > req.project.end_date ? `Work would end on ${last}. The project ends on ${req.project.end_date}.` : null;
  if (!req.data.apply) return res.json({ changes, warning });
  await sequelize.transaction(async (transaction) => {
    const own = { due_date: req.data.due_date, ...(task.start_date && task.start_date > req.data.due_date ? { start_date: req.data.due_date } : {}) };
    await task.update(own, { transaction });
    for (const c of changes) await Task.update({ start_date: c.start_date, due_date: c.due_date }, { where: { task_id: c.task_id }, transaction });
  });
  await taskService.recordHistory(task, { 'due date': all.find((t) => t.task_id === task.task_id).due_date }, { 'due date': req.data.due_date }, { userId: req.user.user_id });
  await taskService.tellChanges(task, { 'due date': all.find((t) => t.task_id === task.task_id).due_date }, { 'due date': req.data.due_date }, req.user);
  for (const c of changes) {
    await taskService.recordHistory(c, { 'start date': c.old_start, 'due date': c.old_due }, { 'start date': c.start_date, 'due date': c.due_date }, { userId: req.user.user_id, source: 'Schedule' });
    await taskService.tellChanges(await Task.findByPk(c.task_id), { 'start date': c.old_start, 'due date': c.old_due }, { 'start date': c.start_date, 'due date': c.due_date }, req.user);
  }
  taskService.changed(task);
  return res.json({ changes, warning });
}

// Templates ---------------------------------------------------------------------------
const templates = async (req, res) => res.json((await ProjectTemplate.findAll({ order: ['name'] })).map((t) => ({
  template_id: t.template_id, name: t.name, task_count: t.content.tasks.length, milestone_count: t.content.milestones.length, days: t.content.days, created_by: t.created_by })));
async function saveTemplate(req, res) {
  const { project } = req;
  const [tasks, milestones] = await Promise.all([projectTasks(project.project_id), Milestone.findAll({ where: { project_id: project.project_id } })]);
  if (!tasks.length) throw new AppError(409, 'This project has no tasks to reuse.');
  const subtasks = await Subtask.findAll({ where: { task_id: tasks.map((t) => t.task_id) } });
  const start = project.start_date || tasks.map((t) => t.start_date).filter(Boolean).sort()[0] || today();
  const offset = (d) => (d ? daysBetween(start, d) : null);
  const place = new Map(tasks.map((t, i) => [t.task_id, i]));
  const stones = new Map(milestones.map((m, i) => [m.milestone_id, i]));
  // People, budgets and comments are left out, so a template never carries private details of the old project.
  const content = {
    description: project.description, objectives: project.objectives, category: project.category, priority: project.priority, days: offset(project.end_date) ?? 30,
    milestones: milestones.map((m) => ({ title: m.title, description: m.description, due: offset(m.due_date) })),
    tasks: tasks.map((t) => ({ title: t.task_title, description: t.description, skills: t.required_skills, priority: t.priority, hours: t.estimated_hours, start: offset(t.start_date), due: offset(t.due_date),
      milestone: stones.get(t.milestone_id) ?? null, after: t.depends_on.map((id) => place.get(id)), subtasks: subtasks.filter((s) => s.task_id === t.task_id).map((s) => s.title) })),
  };
  const saved = await ProjectTemplate.create({ name: req.data.name, content, created_by: req.user.user_id });
  res.status(201).json({ template_id: saved.template_id });
}
async function useTemplate(req, res) {
  const template = await ProjectTemplate.findByPk(req.params.id);
  if (!template) throw new AppError(404, 'Template not found.');
  const { content: c } = template;
  const { project_name, start_date } = req.data;
  const at = (offset) => (offset === null || offset === undefined ? null : addDays(start_date, offset));
  const project = await sequelize.transaction(async (transaction) => {
    const made = await Project.create({ project_name, start_date, end_date: at(Math.max(0, c.days)), description: c.description, objectives: c.objectives, category: c.category, priority: c.priority, manager_id: req.user.user_id }, { transaction });
    const milestones = [];
    for (const m of c.milestones) milestones.push(await Milestone.create({ project_id: made.project_id, title: m.title, description: m.description, due_date: at(m.due) }, { transaction }));
    const tasks = [];
    for (const [i, t] of c.tasks.entries()) {
      tasks.push(await Task.create({ project_id: made.project_id, milestone_id: t.milestone === null ? null : milestones[t.milestone].milestone_id, task_title: t.title, description: t.description, required_skills: t.skills,
        priority: t.priority, estimated_hours: t.hours, start_date: at(t.start), due_date: at(t.due), created_by: req.user.user_id, board_position: i }, { transaction }));
    }
    for (const [i, t] of c.tasks.entries()) {
      await TaskDependency.bulkCreate(t.after.map((a) => ({ task_id: tasks[i].task_id, depends_on_task_id: tasks[a].task_id })), { transaction });
      await Subtask.bulkCreate(t.subtasks.map((title) => ({ task_id: tasks[i].task_id, title, is_done: false })), { transaction });
    }
    return made;
  });
  await log(req, 'project.created', `${project_name}, from the template ${template.name}`, project.project_id);
  res.status(201).json({ project_id: project.project_id });
}
async function removeTemplate(req, res) {
  const template = await ProjectTemplate.findByPk(req.params.id);
  if (!template || (template.created_by !== req.user.user_id && !req.user.permissions.has('projects.view_all'))) throw new AppError(404, 'Template not found.');
  await template.destroy();
  res.status(204).end();
}

// Change requests ------------------------------------------------------------------------
const changeSql = `SELECT c.*, r.full_name AS requested_by_name, d.full_name AS decided_by_name, p.project_name, p.end_date FROM change_requests c JOIN projects p ON p.project_id = c.project_id
  LEFT JOIN users r ON r.user_id = c.requested_by LEFT JOIN users d ON d.user_id = c.decided_by`;
const hideMoney = (user) => (c) => (user.permissions.has('budget.view') ? c : { ...c, budget_change: null });
const changes = async (req, res) => res.json((await query(`${changeSql} WHERE c.project_id = :id ORDER BY c.change_id DESC`, { id: req.project.project_id })).map(hideMoney(req.user)));
const waitingChanges = async (req, res) => res.json(await query(`${changeSql} WHERE c.status = 'Pending' ORDER BY c.change_id`));
async function requestChange(req, res) {
  const { new_end_date = null, budget_change = 0 } = req.data;
  if (!new_end_date && !budget_change) throw new AppError(422, 'Enter a new end date or a budget change.', { new_end_date: 'Enter a date or a budget change.' });
  if (budget_change && !req.user.permissions.has('budget.view')) throw new AppError(403, 'You do not have permission to change budgets.');
  if (new_end_date && req.project.start_date && new_end_date < req.project.start_date) throw new AppError(422, 'The end date must be after the start date.', { new_end_date: 'Must be after the start date.' });
  if (Number(req.project.budget) + budget_change < 0) throw new AppError(422, 'The budget cannot go below zero.', { budget_change: 'Too low.' });
  const saved = await ChangeRequest.create({ ...req.data, project_id: req.project.project_id, requested_by: req.user.user_id });
  const approvers = await query(`SELECT u.user_id FROM users u JOIN role_permissions rp ON rp.role_id = u.role_id JOIN permissions p ON p.permission_id = rp.permission_id WHERE p.permission_key = 'projects.approve' AND u.is_active`);
  await notify(approvers.map((a) => a.user_id), { type: 'approval', title: 'Change request', body: `${req.project.project_name}: ${saved.title}`, link: '/approvals' }, { except: req.user.user_id });
  await log(req, 'change.requested', saved.title, req.project.project_id);
  res.status(201).json(saved);
}
async function decideChange(req, res) {
  const change = await ChangeRequest.findByPk(req.params.id);
  if (!change) throw new AppError(404, 'Change request not found.');
  const { approved, note } = req.data;
  if (!approved && !note) throw new AppError(422, 'Give a reason when you reject a change.', { note: 'Give a reason.' });
  const project = await Project.findByPk(change.project_id);
  const status = approved ? 'Approved' : 'Rejected';
  await sequelize.transaction(async (transaction) => {
    const [claimed] = await ChangeRequest.update({ status, decision_note: note || null, decided_by: req.user.user_id, decided_at: now() }, { where: { change_id: change.change_id, status: 'Pending' }, transaction });
    if (!claimed) throw new AppError(409, 'This request was already decided.');
    if (approved) await project.update({ ...(change.new_end_date ? { end_date: change.new_end_date } : {}), budget: Math.max(0, Number(project.budget) + Number(change.budget_change)) }, { transaction });
  });
  await notify([change.requested_by, project.manager_id], { type: 'approval', title: `Change request ${status.toLowerCase()}`, body: `${change.title}${note ? `: ${note}` : ''}`, link: `/projects/${project.project_id}?tab=changes` }, { except: req.user.user_id });
  await log(req, `change.${status.toLowerCase()}`, change.title, project.project_id);
  res.json({ status });
}

// Goals ------------------------------------------------------------------------------------
async function goals(req, res) {
  const [list, results, owners] = await Promise.all([Goal.findAll({ order: ['due_date', 'goal_id'], raw: true }), KeyResult.findAll({ order: ['key_result_id'], raw: true }), User.findAll({ attributes: ['user_id', 'full_name'], raw: true })]);
  const stats = new Map((await metrics.projectStats([...new Set(results.map((r) => r.project_id).filter(Boolean))])).map((s) => [s.project_id, s]));
  const visible = new Set(await visibleProjectIds(req.user));
  const names = new Map(owners.map((o) => [o.user_id, o.full_name]));
  res.json(list.map((goal) => {
    const key_results = results.filter((r) => r.goal_id === goal.goal_id).map((r) => {
      const span = r.target_value - r.start_value;
      const progress = r.project_id ? stats.get(r.project_id)?.progress ?? 0 : span ? Math.round(Math.min(1, Math.max(0, (r.current_value - r.start_value) / span)) * 100) : 0;
      return { ...r, progress, project_name: visible.has(r.project_id) ? stats.get(r.project_id)?.project_name : null, can_open: visible.has(r.project_id) };
    });
    return { ...goal, owner_name: names.get(goal.owner_id) || null, key_results, progress: key_results.length ? Math.round(key_results.reduce((s, r) => s + r.progress, 0) / key_results.length) : 0 };
  }));
}
async function findGoal(id) {
  const goal = await Goal.findByPk(id);
  if (!goal) throw new AppError(404, 'Goal not found.');
  return goal;
}
const createGoal = async (req, res) => res.status(201).json(await Goal.create({ ...req.data, owner_id: req.user.user_id }));
const updateGoal = async (req, res) => res.json(await (await findGoal(req.params.id)).update(req.data));
async function removeGoal(req, res) { await (await findGoal(req.params.id)).destroy(); res.status(204).end(); }
async function checkKeyResult(req) {
  if (req.data.project_id && !(await visibleProjectIds(req.user)).includes(req.data.project_id)) throw new AppError(404, 'Project not found.');
  if (!req.data.project_id && (req.data.start_value ?? 0) === (req.data.target_value ?? 100)) throw new AppError(422, 'The target must differ from the start.', { target_value: 'Must differ from the start.' });
}
async function createKeyResult(req, res) {
  const goal = await findGoal(req.params.id);
  await checkKeyResult(req);
  res.status(201).json(await KeyResult.create({ ...req.data, current_value: req.data.current_value ?? req.data.start_value ?? 0, goal_id: goal.goal_id }));
}
async function findKeyResult(id) {
  const item = await KeyResult.findByPk(id);
  if (!item) throw new AppError(404, 'Key result not found.');
  return item;
}
async function updateKeyResult(req, res) { const item = await findKeyResult(req.params.id); await checkKeyResult(req); res.json(await item.update(req.data)); }
async function removeKeyResult(req, res) { await (await findKeyResult(req.params.id)).destroy(); res.status(204).end(); }

module.exports = {
  rules, sprints, saveSprint, removeSprint, assignTasks, startSprint, completeSprint, schedule, createBaseline, removeBaseline, shift, templates, saveTemplate, useTemplate, removeTemplate,
  changes, waitingChanges, requestChange, decideChange, goals, createGoal, updateGoal, removeGoal, createKeyResult, updateKeyResult, removeKeyResult,
};
