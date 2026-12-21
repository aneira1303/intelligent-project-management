/**
 * Collects project data the user is allowed to see and sends it to the Python AI service.
 * The AI service has no database access, so it can only use what is passed to it here.
 */
const { body } = require('express-validator');
const { query, AiPrediction, Report, Project, Sprint, Subtask, WikiPage } = require('../models');
const AppError = require('../utils/AppError');
const { callAi } = require('../services/aiClient');
const { visibleProjectIds, projectPeople, teamScope } = require('../services/accessService');
const metrics = require('../services/metricsService');
const { findTasks } = require('../services/taskService');
const { log } = require('../services/activityService');
const { today, daysBetween, addDays, toDay } = require('../utils/dates');

const optional = { values: 'null' };
const rules = {
  chat: [body('messages').isArray({ min: 1, max: 20 }), body('messages.*.role').isIn(['user', 'assistant']),
    body('messages.*.content').isString().isLength({ min: 1, max: 4000 })],
  parse: [body('text').isString().trim().isLength({ min: 5, max: 1000 }).withMessage('Describe the task in a sentence.'),
    body('project_id').optional(optional).isInt().toInt()],
  task: [body('task_title').optional().isString().isLength({ max: 200 }), body('required_skills').optional(optional).isString().isLength({ max: 500 }),
    body('priority').optional().isIn(['Low', 'Medium', 'High', 'Critical']), body('estimated_hours').optional().isFloat({ min: 0, max: 10000 }).toFloat(),
    body('assignee_ids').optional().isArray(), body('assignee_ids.*').isInt().toInt(), body('start_date').optional(optional).isDate()],
  whatIf: [body('add_people').isInt({ min: -20, max: 20 }).withMessage('Enter -20 to 20.').toInt(), body('remove_tasks').isInt({ min: 0, max: 1000 }).withMessage('Enter 0 or more.').toInt(), body('new_end_date').optional(optional).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.')],
  question: [body('question').isString().trim().isLength({ min: 3, max: 500 }).withMessage('Ask a question.')],
  notes: [body('notes').optional().isString().trim().isLength({ max: 50000 })],
};

/** The figures the risk and delay models need for one project. */
async function projectFeatures(stats) {
  const now = today();
  const members = await query('SELECT user_id FROM project_members WHERE project_id = :id', { id: stats.project_id });
  const load = await metrics.workload(members.map((m) => m.user_id));
  const start = stats.start_date || now;
  const end = stats.end_date || addDays(now, 30);
  const length = Math.max(1, daysBetween(start, end));
  const open = stats.total_tasks - stats.completed_tasks;
  return {
    project_id: stats.project_id, project_name: stats.project_name, end_date: end, today: now,
    total_tasks: stats.total_tasks, pending_tasks: open, remaining_hours: stats.remaining_hours,
    avg_task_days: stats.avg_task_days ?? 5, team_size: Math.max(1, stats.team_size),
    availability: stats.team_size ? stats.available_share : 1,
    previous_delay_days: await metrics.previousDelay(stats.manager_id), days_left: daysBetween(now, end),
    elapsed_share: Math.min(1.5, Math.max(0, daysBetween(start, now) / length)), progress: stats.progress / 100,
    overdue_share: open ? stats.overdue_tasks / open : 0, blocked_share: open ? stats.blocked_tasks / open : 0,
    unassigned_share: open ? stats.unassigned_tasks / open : 0, budget_used: stats.budget > 0 ? stats.spent / stats.budget : 0,
    overloaded_share: load.length ? load.filter((p) => p.load_percent > 100).length / load.length : 0, high_risks: stats.high_risks,
  };
}

/** The figures the task delay model and the priority ranking need for each open task. */
async function taskFeatures(tasks) {
  const ids = [...new Set(tasks.flatMap((t) => t.assignees.map((a) => a.user_id)))];
  const [load, past, blocks] = await Promise.all([
    metrics.workload(ids), metrics.performance(ids),
    tasks.length ? query(`SELECT depends_on_task_id AS task_id, COUNT(*) AS count FROM task_dependencies JOIN tasks t ON t.task_id = task_dependencies.task_id
      WHERE t.status <> 'Completed' AND depends_on_task_id IN (:ids) GROUP BY depends_on_task_id`, { ids: tasks.map((t) => t.task_id) }) : []]);
  const loads = new Map(load.map((p) => [p.user_id, p.load_percent / 100]));
  const late = new Map(past.map((p) => [p.user_id, p.on_time_rate === null ? 0.3 : 1 - p.on_time_rate]));
  const unlocks = new Map(blocks.map((b) => [b.task_id, Number(b.count)]));
  const worst = (map, task, empty) => (task.assignees.length ? Math.max(...task.assignees.map((a) => map.get(a.user_id) ?? empty)) : empty);
  return tasks.map((t) => ({
    task_id: t.task_id, task_title: t.task_title, project_id: t.project_id, project_name: t.project_name, status: t.status,
    priority: t.priority, estimated_hours: t.estimated_hours, remaining_hours: Math.max(t.estimated_hours - t.actual_hours, t.estimated_hours * 0.1),
    days_until_due: t.due_date ? daysBetween(today(), t.due_date) : 30, has_due_date: Boolean(t.due_date),
    open_dependencies: Number(t.open_dependencies), unlocks: unlocks.get(t.task_id) || 0,
    assignee_load: worst(loads, t, 0), assignee_late_rate: worst(late, t, 0.3), is_unassigned: !t.assignees.length,
    assignees: t.assignees.map((a) => a.full_name),
  }));
}

const openTasks = (projectId) => findTasks("t.project_id = :projectId AND t.status <> 'Completed'", { projectId });

/** Deadline, risk, task delay and recommendations for one project. Saves the result. */
async function analyse(project) {
  const [stats] = await metrics.projectStats([project.project_id]);
  if (!stats.total_tasks) throw new AppError(409, 'Add tasks to this project first. The analysis needs them.');
  const tasks = await openTasks(project.project_id);
  const result = await callAi('/analyse/project', { project: await projectFeatures(stats), tasks: await taskFeatures(tasks) });
  await AiPrediction.create({
    project_id: project.project_id, prediction_type: 'project_analysis', prediction_value: result,
    confidence_score: Math.round(result.risk.probabilities[result.risk.level] * 100),
  });
  return { ...result, generated_at: new Date() };
}

async function runAnalysis(req, res) {
  const result = await analyse(req.project);
  await log(req, 'ai.analysis', req.project.project_name, req.project.project_id);
  res.json(result);
}

const latestFor = async (projectId) => {
  const row = await AiPrediction.findOne({ where: { project_id: projectId, prediction_type: 'project_analysis' }, order: [['prediction_id', 'DESC']] });
  return row && { ...row.prediction_value, generated_at: row.generated_at };
};
const latestAnalysis = async (req, res) => res.json(await latestFor(req.project.project_id));

/** Analyses every active project the user leads or manages. Used by the AI analytics page. */
async function portfolio(req, res) {
  const stats = (await metrics.projectStats(await visibleProjectIds(req.user, 'lead'))).filter((s) => s.status === 'Active' && s.total_tasks);
  const results = [];
  for (const item of stats) {
    const saved = await latestFor(item.project_id);
    const fresh = saved && toDay(saved.generated_at) === today() && req.method === 'GET';
    results.push({
      project_id: item.project_id, project_name: item.project_name, progress: item.progress, end_date: item.end_date,
      analysis: fresh ? saved : await analyse(item),
    });
  }
  res.json(results);
}

async function teamWorkload(req, res) {
  const people = await metrics.workload(await teamScope(req.user));
  const past = new Map((await metrics.performance(people.map((p) => p.user_id))).map((p) => [p.user_id, p]));
  res.json(await callAi('/predict/workload', {
    people: people.map((p) => ({
      user_id: p.user_id, full_name: p.full_name, job_title: p.job_title, weekly_capacity_hours: p.weekly_capacity_hours, availability_status: p.availability_status,
      estimate_ratio: past.get(p.user_id)?.estimate_ratio ?? 1, tasks: p.tasks.map((t) => ({ hours: t.hours, days_until_due: t.days_until_due })),
    })),
  }));
}

async function productivity(req, res) {
  const people = (await metrics.performance(await teamScope(req.user))).filter((p) => p.completed_tasks > 0);
  res.json(await callAi('/analyse/productivity', { people }));
}

async function candidates(projectId) {
  const people = (await projectPeople(projectId)).filter((p) => p.project_role !== 'Manager');
  const ids = people.map((p) => p.user_id);
  const load = new Map((await metrics.workload(ids)).map((p) => [p.user_id, p]));
  const past = new Map((await metrics.performance(ids)).map((p) => [p.user_id, p]));
  return people.map((p) => ({
    user_id: p.user_id, full_name: p.full_name, job_title: p.job_title, skills: p.skills || '', experience_years: p.experience_years,
    availability_status: p.availability_status, load_percent: load.get(p.user_id)?.load_percent ?? 0, capacity_hours: load.get(p.user_id)?.capacity_hours ?? 80,
    hours_due: load.get(p.user_id)?.hours_due ?? 0, on_time_rate: past.get(p.user_id)?.on_time_rate ?? null, estimate_ratio: past.get(p.user_id)?.estimate_ratio ?? null,
  }));
}

async function recommendAssignees(req, res) {
  res.json(await callAi('/recommend/assignees', { task: { required_skills: '', task_title: '', estimated_hours: 0, ...clean(req.data) }, people: await candidates(req.project.project_id) }));
}
async function recommendDeadline(req, res) {
  const people = await candidates(req.project.project_id);
  const chosen = people.filter((p) => (req.data.assignee_ids || []).includes(p.user_id));
  res.json(await callAi('/recommend/deadline', {
    start_date: req.data.start_date || today(), estimated_hours: req.data.estimated_hours || 0, priority: req.data.priority || 'Medium',
    project_end_date: req.project.end_date, people: chosen,
  }));
}
const clean = (data) => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null && v !== undefined));

async function optimise(req, res) {
  const load = await metrics.workload((await candidates(req.project.project_id)).map((p) => p.user_id));
  const open = await findTasks("t.project_id = :id AND t.status = 'Pending'", { id: req.project.project_id });
  res.json(await callAi('/recommend/resources', {
    people: await candidates(req.project.project_id),
    tasks: open.map((t) => ({
      task_id: t.task_id, task_title: t.task_title, required_skills: t.required_skills || '', estimated_hours: t.estimated_hours,
      days_until_due: t.due_date ? daysBetween(today(), t.due_date) : 30, assignee_ids: t.assignees.map((a) => a.user_id),
    })).filter((t) => !t.assignee_ids.length || t.assignee_ids.some((id) => load.find((p) => p.user_id === id)?.load_percent > 100)),
  }));
}

async function priorities(req, res) {
  const ids = await visibleProjectIds(req.user, 'member');
  const tasks = ids.length ? await findTasks(
    `t.project_id IN (:ids) AND p.status = 'Active' AND t.status IN ('Pending','In Progress')
      AND EXISTS (SELECT 1 FROM task_assignments a WHERE a.task_id = t.task_id AND a.user_id = :user)`, { ids, user: req.user.user_id }) : [];
  res.json(tasks.length ? await callAi('/recommend/priorities', { tasks: await taskFeatures(tasks) }) : []);
}

/** Project facts for the language model, without fields the user may not see. */
async function projectFacts(user, project) {
  const [stats] = await metrics.projectStats([project.project_id]);
  const tasks = await findTasks('t.project_id = :id', { id: project.project_id });
  const milestones = await query('SELECT title, due_date, status FROM milestones WHERE project_id = :id ORDER BY due_date', { id: project.project_id });
  const risks = await query("SELECT title, level, mitigation FROM project_risks WHERE project_id = :id AND status = 'Open'", { id: project.project_id });
  const brief = (t) => ({ title: t.task_title, status: t.status, priority: t.priority, due: t.due_date, assigned_to: t.assignees.map((a) => a.full_name).join(', ') || 'nobody' });
  const recent = addDays(today(), -14);
  return {
    today: today(), name: project.project_name, description: project.description, status: stats.status, manager: stats.manager_name,
    start_date: stats.start_date, end_date: stats.end_date, progress_percent: stats.progress, total_tasks: stats.total_tasks,
    completed_tasks: stats.completed_tasks, remaining_hours: stats.remaining_hours,
    ...(user.permissions.has('budget.view') ? { budget: Number(stats.budget), spent: Number(stats.spent), budget_used_percent: stats.budget_used } : {}),
    overdue: tasks.filter((t) => t.is_overdue).map(brief), blocked: tasks.filter((t) => t.open_dependencies > 0 && t.status !== 'Completed').map(brief),
    next_tasks: tasks.filter((t) => t.status !== 'Completed' && !t.is_overdue).slice(0, 8).map(brief),
    completed_recently: tasks.filter((t) => t.completed_at && toDay(t.completed_at) >= recent).map((t) => t.task_title),
    milestones, open_risks: risks,
  };
}

async function projectSummary(req, res) {
  const summary = await callAi('/llm/project-summary', { facts: await projectFacts(req.user, req.project) });
  await AiPrediction.create({ project_id: req.project.project_id, prediction_type: 'project_summary', prediction_value: summary });
  res.json(summary);
}

async function writeReport(req, res) {
  const facts = await projectFacts(req.user, req.project);
  const { budget, spent, budget_used_percent, ...shared } = facts; // Saved reports are read by people who may not see budgets.
  const content = await callAi('/llm/report', { facts: shared });
  const report = await Report.create({
    project_id: req.project.project_id, generated_by: req.user.user_id, report_type: 'ai_status_report',
    title: `${req.project.project_name}: status report`, content: { ...content, created_on: today() },
  });
  await log(req, 'report.written', report.title, req.project.project_id);
  res.status(201).json(report);
}

async function meetingSummary(req, res) {
  const notes = req.data.notes ?? req.meeting.notes;
  if (!notes || notes.length < 40) throw new AppError(422, 'Add the meeting notes or transcript first. A few sentences are enough.');
  const people = (await projectPeople(req.meeting.project_id)).map((p) => p.full_name);
  const summary = await callAi('/llm/meeting-summary', { title: req.meeting.title, notes, people, today: today() });
  await req.meeting.update({ notes, summary });
  res.json(summary);
}

/** Turns a sentence into a task draft. Nothing is saved until the user confirms the form. */
async function parseTask(req, res) {
  const ids = await visibleProjectIds(req.user, 'member');
  const projects = ids.length ? await Project.findAll({ where: { project_id: ids, status: ['Active', 'Pending'] }, attributes: ['project_id', 'project_name'], raw: true }) : [];
  if (!projects.length) throw new AppError(409, 'You are not in an open project yet.');
  const chosen = req.data.project_id ? projects.find((p) => p.project_id === req.data.project_id) : null;
  if (req.data.project_id && !chosen) throw new AppError(404, 'Project not found.');
  const scope = chosen ? [chosen] : projects;
  const people = new Map();
  for (const p of scope) (await projectPeople(p.project_id)).forEach((person) => people.set(`${p.project_id}:${person.user_id}`, { ...person, project_id: p.project_id }));
  const names = [...new Set([...people.values()].map((p) => p.full_name))];
  const draft = await callAi('/llm/parse-task', { text: req.data.text, people: names, projects: scope.map((p) => p.project_name), today: today() });

  const warnings = [...(draft.warnings || [])];
  const project = chosen || projects.find((p) => p.project_name === draft.project_name) || (projects.length === 1 ? projects[0] : null);
  const named = [...people.values()].filter((p) => p.full_name === draft.assignee_name);
  const assignee = project ? named.find((p) => p.project_id === project.project_id) : named[0];
  if (named.length && !assignee) warnings.push(`${draft.assignee_name} is not a member of ${project.project_name}.`);
  if (draft.due_date && draft.due_date < today()) warnings.push('The deadline is in the past.');
  res.json({
    task_title: draft.task_title, description: draft.description || '', priority: draft.priority, due_date: draft.due_date,
    estimated_hours: draft.estimated_hours, project_id: project?.project_id || null,
    assignee: assignee ? { user_id: assignee.user_id, full_name: assignee.full_name } : null, warnings, source: draft.source,
  });
}

/** Everything the assistant may talk about with this user. */
async function chatContext(user) {
  const ids = await visibleProjectIds(user, 'member');
  const stats = await metrics.projectStats(ids);
  const tasks = ids.length ? await findTasks("t.project_id IN (:ids) AND t.status <> 'Completed' AND p.status IN ('Active','Pending')", { ids }) : [];
  const risk = new Map();
  if (user.permissions.has('ai.insights')) {
    for (const s of stats.filter((p) => p.status === 'Active')) {
      const saved = await latestFor(s.project_id);
      if (saved) risk.set(s.project_id, { level: saved.risk.level, predicted_finish: saved.deadline.predicted_finish });
    }
  }
  const context = {
    today: today(), user: user.full_name, role: user.roleName,
    projects: stats.map((s) => ({
      name: s.project_name, status: s.status, manager: s.manager_name, start: s.start_date, end: s.end_date, progress_percent: s.progress,
      total_tasks: s.total_tasks, completed_tasks: s.completed_tasks, overdue_tasks: s.overdue_tasks, blocked_tasks: s.blocked_tasks, open_high_risks: s.high_risks,
      ...(user.permissions.has('budget.view') ? { budget_used_percent: s.budget_used } : {}), ...(risk.get(s.project_id) ? { ai_risk: risk.get(s.project_id) } : {}),
    })),
    open_tasks: tasks.slice(0, 120).map((t) => ({
      title: t.task_title, project: t.project_name, status: t.status, priority: t.priority, due: t.due_date, overdue: t.is_overdue,
      blocked: Number(t.open_dependencies) > 0, assigned_to: t.assignees.map((a) => a.full_name),
    })),
  };
  if (user.permissions.has('ai.insights')) {
    context.workload = (await metrics.workload(await teamScope(user))).map((p) => ({ name: p.full_name, open_tasks: p.open_tasks, overdue_tasks: p.overdue_tasks, load_percent: p.load_percent, availability: p.availability_status }));
  }
  return context;
}
const chat = async (req, res) => res.json(await callAi('/llm/chat', { messages: req.data.messages.map(({ role, content }) => ({ role, content })), context: await chatContext(req.user) }));

async function status(req, res) {
  try {
    res.json({ running: true, ...(await callAi('/health')) });
  } catch {
    res.json({ running: false });
  }
}
const models = async (req, res) => res.json(await callAi('/models'));

// Version 2 -------------------------------------------------------------------------
/** Suggests which backlog tasks fit into a sprint. */
async function planSprint(req, res) {
  const sprint = await Sprint.findByPk(req.params.id);
  if (!sprint || sprint.project_id !== req.project.project_id || sprint.status === 'Completed') throw new AppError(404, 'Sprint not found.');
  const backlog = await findTasks("t.project_id = :id AND t.status IN ('Pending','In Progress') AND (t.sprint_id IS NULL OR t.sprint_id = :sprint)", { id: req.project.project_id, sprint: sprint.sprint_id });
  const features = await taskFeatures(backlog);
  const weeks = Math.max(0.2, (daysBetween(sprint.start_date, sprint.end_date) + 1) / 7);
  const people = await metrics.workload((await candidates(req.project.project_id)).map((p) => p.user_id));
  // Leave is already taken out of capacity_hours, which covers two weeks.
  const members = people.map((p) => ({ user_id: p.user_id, full_name: p.full_name, hours: Math.round((p.capacity_hours / 2) * weeks * 0.8 * 10) / 10 }));
  res.json(await callAi('/recommend/sprint', { people: members, tasks: features.map((f, i) => ({ ...f, assignee_ids: backlog[i].assignees.map((a) => a.user_id), depends_on: backlog[i].depends_on })) }));
}
/** "What if" questions, answered by the deadline and risk models without changing the project. */
async function whatIf(req, res) {
  const [stats] = await metrics.projectStats([req.project.project_id]);
  if (stats.total_tasks === stats.completed_tasks) throw new AppError(409, 'This project has no open tasks.');
  res.json(await callAi('/analyse/what-if', { project: await projectFeatures(stats), add_people: req.data.add_people, remove_tasks: req.data.remove_tasks, new_end_date: req.data.new_end_date || null }));
}
/** Suggests subtasks. The user chooses which ones to add. */
const breakdown = async (req, res) => res.json(await callAi('/llm/breakdown', { title: req.task.task_title, description: req.task.description || '', skills: req.task.required_skills || '', existing: (await Subtask.findAll({ where: { task_id: req.task.task_id } })).map((s) => s.title) }));
/** Answers a question from the project's wiki, and says which pages the answer comes from. */
async function askWiki(req, res) {
  const pages = await WikiPage.findAll({ where: { project_id: req.project.project_id }, attributes: ['page_id', 'title', 'body'] });
  if (!pages.length) throw new AppError(409, 'Write a wiki page first.');
  res.json(await callAi('/llm/ask-documents', { question: req.data.question, pages: pages.map((p) => ({ page_id: p.page_id, title: p.title, body: p.body })) }));
}

module.exports = {
  planSprint, whatIf, breakdown, askWiki,
  rules, runAnalysis, latestAnalysis, portfolio, teamWorkload, productivity, recommendAssignees, recommendDeadline, optimise, priorities,
  projectSummary, writeReport, meetingSummary, parseTask, chat, status, models,
};
