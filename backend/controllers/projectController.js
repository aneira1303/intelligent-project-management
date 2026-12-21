const { body } = require('express-validator');
const {
  sequelize, query, Project, ProjectMember, Milestone, ProjectBudget, ProjectRisk, ProjectFeedback, User, Role, Task,
  TaskAssignment, Attachment,
} = require('../models');
const AppError = require('../utils/AppError');
const { visibleProjectIds, projectPeople } = require('../services/accessService');
const { projectStats, burndown } = require('../services/metricsService');
const { findTasks } = require('../services/taskService');
const { notify } = require('../services/notificationService');
const { log } = require('../services/activityService');
const { removeFile } = require('../middleware/upload');
const sockets = require('../sockets');

const PROJECT_STATUSES = ['Pending', 'Active', 'On Hold', 'Completed', 'Cancelled'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const { COLORS } = require('../utils/colors');
const optional = { values: 'null' };
const money = (field) => body(field).optional().isFloat({ min: 0, max: 9999999999 }).withMessage('Enter an amount of 0 or more.').toFloat();
const day = (field) => body(field).optional(optional).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.');

const fields = [
  body('description').optional(optional).isString().trim().isLength({ max: 5000 }),
  body('objectives').optional(optional).isString().trim().isLength({ max: 5000 }),
  body('category').optional().isString().trim().isLength({ min: 1, max: 60 }).withMessage('Enter a category.'),
  body('color').optional(optional).isIn(COLORS).withMessage('Choose a color.'),
  body('priority').optional().isIn(PRIORITIES), day('start_date'), day('end_date'), money('budget'),
  body('manager_id').optional().isInt().toInt(), body('client_id').optional(optional).isInt().toInt(),
];
const name = () => body('project_name').isString().trim().isLength({ min: 2, max: 200 }).withMessage('Enter a project name.');
const rules = {
  create: [name(), ...fields],
  update: [name().optional(), ...fields],
  status: [body('status').isIn(PROJECT_STATUSES).withMessage('Choose a status.')],
  decision: [body('approved').isBoolean().toBoolean(), body('note').optional(optional).isString().trim().isLength({ max: 500 })],
  member: [body('user_id').isInt().withMessage('Choose a person.').toInt(), body('project_role').optional().isIn(['Member', 'Team Leader'])],
  milestone: [body('title').isString().trim().isLength({ min: 2, max: 200 }).withMessage('Enter a title.'),
    body('description').optional(optional).isString().trim().isLength({ max: 2000 }), day('due_date')],
  milestoneStatus: [body('status').isIn(['Pending', 'Completed', 'Approved'])],
  budget: [body('category').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Enter a category.'),
    money('allocated_amount'), money('spent_amount'), body('note').optional(optional).isString().trim().isLength({ max: 255 })],
  risk: [body('title').isString().trim().isLength({ min: 2, max: 200 }).withMessage('Enter a title.'),
    body('description').optional(optional).isString().trim().isLength({ max: 2000 }),
    body('mitigation').optional(optional).isString().trim().isLength({ max: 2000 }),
    body('level').isIn(['Low', 'Medium', 'High']), body('source').optional().isIn(['Manual', 'AI']),
    body('status').optional().isIn(['Open', 'Mitigated', 'Closed'])],
  feedback: [body('message').isString().trim().isLength({ min: 2, max: 2000 }).withMessage('Write your feedback.'),
    body('rating').optional(optional).isInt({ min: 1, max: 5 }).toInt()],
};

/** Removes money figures for people who may not see them. */
const hideBudget = (user, stats) => {
  if (user.permissions.has('budget.view')) return stats;
  const { budget, spent, budget_used, ...rest } = stats;
  return rest;
};
/** Clients see overall progress, not internal risk and staffing figures. */
const forClient = ({ project_id, project_name, category, status, start_date, end_date, manager_name, progress, color }) =>
  ({ color, project_id, project_name, category, status, start_date, end_date, manager_name, progress });
const present = (user, stats) => (user.isClient ? forClient(stats) : hideBudget(user, stats));

async function checkPeople({ manager_id, client_id }) {
  if (manager_id) {
    const manager = await User.findOne({ where: { user_id: manager_id, is_active: true }, include: [{ model: Role, as: 'role' }] });
    if (!manager || !['Project Manager', 'Administrator'].includes(manager.role.role_name)) throw new AppError(422, 'The manager must have the Project Manager role.');
  }
  if (client_id) {
    const client = await User.findOne({ where: { user_id: client_id, is_active: true }, include: [{ model: Role, as: 'role' }] });
    if (client?.role.role_name !== 'Client') throw new AppError(422, 'Choose a user with the Client role.');
  }
}
function checkDates(start, end) {
  if (start && end && end < start) throw new AppError(422, 'The end date must be after the start date.', { end_date: 'Must be after the start date.' });
}

async function list(req, res) {
  const stats = await projectStats(await visibleProjectIds(req.user));
  res.json(stats.map((s) => present(req.user, s)));
}

async function create(req, res) {
  const data = { ...req.data };
  if (!req.user.permissions.has('projects.view_all') || !data.manager_id) data.manager_id = req.user.user_id;
  checkDates(data.start_date, data.end_date);
  await checkPeople(data);
  const project = await Project.create(data);
  await log(req, 'project.created', project.project_name, project.project_id);
  res.status(201).json({ project_id: project.project_id });
}

async function get(req, res) {
  const { project, level } = req;
  const [stats] = await projectStats([project.project_id]);
  const milestones = await Milestone.findAll({ where: { project_id: project.project_id }, order: ['due_date'] });
  if (level === 'client') {
    res.json({
      ...forClient(stats), description: project.description, objectives: project.objectives, level,
      milestones: milestones.filter((m) => m.status === 'Approved'),
    });
    return;
  }
  res.json({
    ...hideBudget(req.user, stats), description: project.description, objectives: project.objectives,
    approval_note: project.approval_note, client_id: project.client_id, wip_limits: project.wip_limits || {}, level, milestones,
    members: (await projectPeople(project.project_id)).map(({ email, ...person }) => person),
    burndown: await burndown(project),
  });
}

async function update(req, res) {
  const { project } = req;
  const data = { ...req.data };
  if (!req.user.permissions.has('projects.view_all')) delete data.manager_id;
  checkDates(data.start_date ?? project.start_date, data.end_date ?? project.end_date);
  await checkPeople(data);
  await project.update(data);
  await log(req, 'project.updated', project.project_name, project.project_id);
  res.json({ project_id: project.project_id });
}

async function remove(req, res) {
  const { project } = req;
  const files = await Attachment.findAll({ where: { project_id: project.project_id } });
  await project.destroy();
  await Promise.all(files.map((f) => removeFile(f.stored_name)));
  await log(req, 'project.deleted', project.project_name);
  res.status(204).end();
}

async function setStatus(req, res) {
  const { project } = req;
  const { status } = req.data;
  if (status !== 'Cancelled' && status !== 'Pending' && project.approval_status !== 'Approved') {
    throw new AppError(409, 'This project needs approval before it can start.');
  }
  if (status === 'Completed') {
    const open = await Task.count({ where: { project_id: project.project_id, status: ['Pending', 'In Progress', 'In Review'] } });
    if (open) throw new AppError(409, `Complete or delete the ${open} open task${open === 1 ? '' : 's'} first.`);
  }
  await project.update({ status, completed_at: status === 'Completed' ? new Date() : null });
  await log(req, 'project.status', `${project.project_name}: ${status}`, project.project_id);
  const people = (await projectPeople(project.project_id)).map((p) => p.user_id);
  await notify([...people, project.client_id], {
    type: 'project', title: `Project is now ${status}`, body: project.project_name, link: `/projects/${project.project_id}`,
  }, { except: req.user.user_id });
  res.json({ status });
}

async function submit(req, res) {
  const { project } = req;
  if (!['Draft', 'Rejected'].includes(project.approval_status)) throw new AppError(409, 'This project is already submitted or approved.');
  await project.update({ approval_status: 'Submitted', approval_note: null });
  const approvers = await query(`SELECT u.user_id FROM users u JOIN role_permissions rp ON rp.role_id = u.role_id JOIN permissions p ON p.permission_id = rp.permission_id
    WHERE p.permission_key = 'projects.approve' AND u.is_active`);
  await notify(approvers.map((a) => a.user_id), { type: 'approval', title: 'Project needs approval', body: project.project_name, link: '/approvals' },
    { except: req.user.user_id });
  await log(req, 'project.submitted', project.project_name, project.project_id);
  res.json({ approval_status: 'Submitted' });
}

async function decide(req, res) {
  const { project } = req;
  const { approved, note } = req.data;
  if (project.approval_status !== 'Submitted') throw new AppError(409, 'This project is not waiting for approval.');
  if (!approved && !note) throw new AppError(422, 'Give a reason when you reject a project.', { note: 'Give a reason.' });
  const approval_status = approved ? 'Approved' : 'Rejected';
  await project.update({ approval_status, approval_note: note || null, approved_by: req.user.user_id, approved_at: new Date() });
  await notify([project.manager_id], {
    type: 'approval', title: `Project ${approval_status.toLowerCase()}`, body: `${project.project_name}${note ? `: ${note}` : ''}`,
    link: `/projects/${project.project_id}`,
  }, { except: req.user.user_id });
  await log(req, `project.${approval_status.toLowerCase()}`, project.project_name, project.project_id);
  res.json({ approval_status });
}

async function setMember(req, res) {
  const { project } = req;
  const { user_id, project_role = 'Member' } = req.data;
  const user = await User.findOne({ where: { user_id, is_active: true }, include: [{ model: Role, as: 'role' }] });
  if (!user || user.role.role_name === 'Client') throw new AppError(422, 'Choose an active team member.');
  const [member, isNew] = await ProjectMember.findOrCreate({
    where: { project_id: project.project_id, user_id }, defaults: { project_role },
  });
  if (!isNew) await member.update({ project_role });
  else {
    await notify([user_id], { type: 'project', title: 'You were added to a project', body: project.project_name, link: `/projects/${project.project_id}` },
      { except: req.user.user_id });
  }
  await log(req, 'project.member_set', `${user.full_name} as ${project_role}`, project.project_id);
  res.status(isNew ? 201 : 200).json(member);
}

async function removeMember(req, res) {
  const { project_id } = req.project;
  const user_id = Number(req.params.userId);
  await sequelize.transaction(async (transaction) => {
    const open = await Task.findAll({ where: { project_id, status: ['Pending', 'In Progress', 'In Review'] }, attributes: ['task_id'], transaction });
    await TaskAssignment.destroy({ where: { user_id, task_id: open.map((t) => t.task_id) }, transaction });
    await ProjectMember.destroy({ where: { project_id, user_id }, transaction });
  });
  sockets.removeFromProject(user_id, project_id);
  await log(req, 'project.member_removed', `User ${user_id}`, project_id);
  res.status(204).end();
}

async function findChild(Model, req) {
  const item = await Model.findByPk(req.params.id);
  if (!item || item.project_id !== req.project.project_id) throw new AppError(404, 'Not found.');
  return item;
}

async function createMilestone(req, res) {
  res.status(201).json(await Milestone.create({ ...req.data, project_id: req.project.project_id }));
}
async function updateMilestone(req, res) {
  res.json(await (await findChild(Milestone, req)).update(req.data));
}
async function setMilestoneStatus(req, res) {
  const milestone = await findChild(Milestone, req);
  const { status } = req.data;
  if (status === 'Approved' && req.level !== 'manage') throw new AppError(403, 'Only the project manager can approve a milestone.');
  if (status === 'Approved' && milestone.status !== 'Completed') throw new AppError(409, 'Mark the milestone as completed first.');
  await milestone.update({ status, completed_at: status === 'Pending' ? null : milestone.completed_at || new Date() });
  if (status === 'Approved') {
    await notify([req.project.client_id], { type: 'project', title: 'Milestone approved', body: milestone.title, link: `/projects/${req.project.project_id}` });
  }
  await log(req, 'milestone.status', `${milestone.title}: ${status}`, req.project.project_id);
  res.json(milestone);
}
async function removeMilestone(req, res) {
  await (await findChild(Milestone, req)).destroy();
  res.status(204).end();
}

const budgetList = async (req, res) => res.json({
  budget: req.project.budget,
  lines: await ProjectBudget.findAll({ where: { project_id: req.project.project_id }, order: ['category'] }),
});
async function createBudget(req, res) {
  const line = await ProjectBudget.create({ ...req.data, project_id: req.project.project_id });
  await log(req, 'budget.added', line.category, req.project.project_id);
  res.status(201).json(line);
}
async function updateBudget(req, res) {
  const line = await (await findChild(ProjectBudget, req)).update(req.data);
  await log(req, 'budget.updated', line.category, req.project.project_id);
  res.json(line);
}
async function removeBudget(req, res) {
  await (await findChild(ProjectBudget, req)).destroy();
  res.status(204).end();
}

const riskList = async (req, res) => res.json(await ProjectRisk.findAll({
  where: { project_id: req.project.project_id },
  order: [sequelize.literal("FIELD(status,'Open','Mitigated','Closed'), FIELD(level,'High','Medium','Low')")],
}));
async function createRisk(req, res) {
  const risk = await ProjectRisk.create({ ...req.data, project_id: req.project.project_id, created_by: req.user.user_id });
  await log(req, 'risk.added', risk.title, req.project.project_id);
  res.status(201).json(await ProjectRisk.findByPk(risk.risk_id));
}
const updateRisk = async (req, res) => res.json(await (await findChild(ProjectRisk, req)).update(req.data));
async function removeRisk(req, res) {
  await (await findChild(ProjectRisk, req)).destroy();
  res.status(204).end();
}

const feedbackList = async (req, res) => res.json(await query(
  `SELECT f.*, u.full_name FROM project_feedback f JOIN users u ON u.user_id = f.user_id WHERE project_id = :id ORDER BY feedback_id DESC`,
  { id: req.project.project_id }));
async function createFeedback(req, res) {
  if (req.level !== 'client') throw new AppError(403, 'Only the client of this project can leave feedback.');
  const feedback = await ProjectFeedback.create({ ...req.data, project_id: req.project.project_id, user_id: req.user.user_id });
  await notify([req.project.manager_id], { type: 'project', title: 'New client feedback', body: feedback.message, link: `/projects/${req.project.project_id}?tab=updates` });
  res.status(201).json(feedback);
}

const tasks = async (req, res) => res.json(
  await findTasks('t.project_id = :id', { id: req.project.project_id }, 't.board_position, t.task_id'));
const activity = async (req, res) => res.json(await query(
  `SELECT a.activity_id, a.action, a.details, a.created_at, u.full_name FROM activity_logs a LEFT JOIN users u ON u.user_id = a.user_id
    WHERE a.project_id = :id ORDER BY a.activity_id DESC LIMIT 100`, { id: req.project.project_id }));

module.exports = {
  rules, present, list, create, get, update, remove, setStatus, submit, decide, setMember, removeMember, createMilestone, updateMilestone,
  setMilestoneStatus, removeMilestone, budgetList, createBudget, updateBudget, removeBudget, riskList, createRisk, updateRisk,
  removeRisk, feedbackList, createFeedback, tasks, activity,
};
