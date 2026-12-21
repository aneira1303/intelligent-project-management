/** Weekly timesheets, leave and client invoices. */
const { body } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, query, Timesheet, LeaveRequest, Invoice, TimeLog, User } = require('../models');
const AppError = require('../utils/AppError');
const { weekStart, approversOf, teamToApprove } = require('../services/timeService');
const { notify } = require('../services/notificationService');
const { log } = require('../services/activityService');
const { invoicePdf } = require('../services/reportService');
const { today, addDays } = require('../utils/dates');

const optional = { values: 'null' };
const day = (field) => body(field).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Enter a valid date.');
const decision = [body('approved').isBoolean().toBoolean(), body('note').optional(optional).isString().trim().isLength({ max: 500 })];
const rules = {
  decision, week: [day('week_start')], leave: [day('start_date'), day('end_date'), body('note').optional(optional).isString().trim().isLength({ max: 300 })],
  invoice: [day('from_date'), day('to_date'), day('due_date'), body('rate').isFloat({ gt: 0, max: 10000000 }).withMessage('Enter an hourly rate above 0.').toFloat(), body('tax_percent').isFloat({ min: 0, max: 100 }).withMessage('Enter 0 to 100.').toFloat()],
  invoiceStatus: [body('status').isIn(['Sent', 'Paid'])],
};
const askReason = ({ approved, note }) => { if (!approved && !note) throw new AppError(422, 'Give a reason.', { note: 'Give a reason.' }); };

// Timesheets --------------------------------------------------------------------------
const logsOf = (userId, start) => query(
  `SELECT l.time_log_id, l.log_date, l.hours, l.note, t.task_id, t.task_title, p.project_name FROM time_logs l JOIN tasks t ON t.task_id = l.task_id JOIN projects p ON p.project_id = t.project_id
    WHERE l.user_id = :userId AND l.log_date BETWEEN :start AND :end AND (l.started_at IS NULL OR l.ended_at IS NOT NULL) ORDER BY l.log_date, l.time_log_id`, { userId, start, end: addDays(start, 6) });
async function myWeek(req, res) {
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(req.query.week || '') && !Number.isNaN(Date.parse(req.query.week)) ? req.query.week : today();
  const start = weekStart(asked);
  res.json({ week_start: start, logs: await logsOf(req.user.user_id, start), sheet: await Timesheet.findOne({ where: { user_id: req.user.user_id, week_start: start } }) });
}
async function submitWeek(req, res) {
  const start = weekStart(req.data.week_start);
  if (start > today()) throw new AppError(422, 'This week has not started yet.');
  const total = (await logsOf(req.user.user_id, start)).reduce((s, l) => s + l.hours, 0);
  if (!total) throw new AppError(409, 'Log some time in this week first.');
  const values = { status: 'Submitted', total_hours: total, submitted_at: new Date(), decided_by: null, decision_note: null };
  const [sheet, isNew] = await Timesheet.findOrCreate({ where: { user_id: req.user.user_id, week_start: start }, defaults: values });
  if (!isNew) {
    if (sheet.status !== 'Returned') throw new AppError(409, 'This week is already submitted.');
    await sheet.update(values);
  }
  await notify(await approversOf(req.user.user_id), { type: 'time', title: 'Timesheet to approve', body: `${req.user.full_name}, week of ${start}, ${Math.round(total * 100) / 100} hours`, link: '/time?tab=approve' });
  res.status(201).json(sheet);
}
async function waiting(req, res) {
  const team = await teamToApprove(req.user);
  if (!team.length) return res.json({ timesheets: [], leave: [] });
  const [timesheets, leave] = await Promise.all([
    query(`SELECT s.*, u.full_name FROM timesheets s JOIN users u ON u.user_id = s.user_id WHERE s.status = 'Submitted' AND s.user_id IN (:team) ORDER BY s.submitted_at`, { team }),
    query(`SELECT l.*, u.full_name FROM leave_requests l JOIN users u ON u.user_id = l.user_id WHERE l.status = 'Pending' AND l.user_id IN (:team) ORDER BY l.start_date`, { team })]);
  // Deadlines that fall inside the leave help the decision.
  for (const l of leave) {
    l.tasks_due = (await query(`SELECT t.task_title, t.due_date FROM tasks t JOIN task_assignments a ON a.task_id = t.task_id WHERE a.user_id = :id AND t.status <> 'Completed' AND t.due_date BETWEEN :from AND :to`, { id: l.user_id, from: l.start_date, to: l.end_date }));
  }
  for (const s of timesheets) s.logs = await logsOf(s.user_id, s.week_start);
  return res.json({ timesheets, leave });
}
async function claim(Model, key, req, from, values) {
  const item = await Model.findByPk(req.params.id);
  if (!item || !(await teamToApprove(req.user)).includes(item.user_id)) throw new AppError(404, 'Not found.');
  const [done] = await Model.update({ ...values, decided_by: req.user.user_id, decision_note: req.data.note || null }, { where: { [key]: item[key], status: from } });
  if (!done) throw new AppError(409, 'This was already decided.');
  return item;
}
async function decideTimesheet(req, res) {
  askReason(req.data);
  const status = req.data.approved ? 'Approved' : 'Returned';
  const sheet = await claim(Timesheet, 'timesheet_id', req, 'Submitted', { status });
  await notify([sheet.user_id], { type: 'time', title: `Timesheet ${status.toLowerCase()}`, body: `Week of ${sheet.week_start}${req.data.note ? `: ${req.data.note}` : ''}`, link: `/time?week=${sheet.week_start}` });
  res.json({ status });
}

// Leave -----------------------------------------------------------------------------------
const myLeave = async (req, res) => res.json(await LeaveRequest.findAll({ where: { user_id: req.user.user_id }, order: [['start_date', 'DESC']] }));
async function requestLeave(req, res) {
  const { start_date, end_date } = req.data;
  if (end_date < start_date) throw new AppError(422, 'The last day must not be before the first day.', { end_date: 'Must not be before the first day.' });
  if (end_date < today()) throw new AppError(422, 'Choose days from today on.', { start_date: 'Choose today or later.' });
  const overlap = await LeaveRequest.findOne({ where: { user_id: req.user.user_id, status: ['Pending', 'Approved'], start_date: { [Op.lte]: end_date }, end_date: { [Op.gte]: start_date } } });
  if (overlap) throw new AppError(409, 'You already asked for leave on some of these days.');
  const saved = await LeaveRequest.create({ ...req.data, user_id: req.user.user_id });
  await notify(await approversOf(req.user.user_id), { type: 'time', title: 'Leave to approve', body: `${req.user.full_name}, ${start_date} to ${end_date}`, link: '/time?tab=approve' });
  res.status(201).json(saved);
}
async function cancelLeave(req, res) {
  const [done] = await LeaveRequest.update({ status: 'Cancelled' }, { where: { leave_id: req.params.id, user_id: req.user.user_id, status: ['Pending', 'Approved'], end_date: { [Op.gte]: today() } } });
  if (!done) throw new AppError(409, 'This leave cannot be cancelled.');
  res.status(204).end();
}
async function decideLeave(req, res) {
  askReason(req.data);
  const status = req.data.approved ? 'Approved' : 'Rejected';
  const leave = await claim(LeaveRequest, 'leave_id', req, 'Pending', { status });
  const now = today();
  if (req.data.approved && leave.start_date <= now && leave.end_date >= now) await User.update({ availability_status: 'On Leave' }, { where: { user_id: leave.user_id } });
  await notify([leave.user_id], { type: 'time', title: `Leave ${status.toLowerCase()}`, body: `${leave.start_date} to ${leave.end_date}${req.data.note ? `: ${req.data.note}` : ''}`, link: '/time?tab=leave' });
  res.json({ status });
}

// Invoices ----------------------------------------------------------------------------------
async function invoices(req, res) {
  const where = { project_id: req.project.project_id, ...(req.level === 'client' ? { status: ['Sent', 'Paid'] } : {}) };
  const list = await Invoice.findAll({ where, order: [['invoice_id', 'DESC']], attributes: { exclude: ['created_by'] } });
  res.json({ rate: req.level === 'client' ? undefined : req.project.billing_rate, invoices: list });
}
const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
async function createInvoice(req, res) {
  const { from_date, to_date, due_date, rate, tax_percent } = req.data;
  if (to_date < from_date) throw new AppError(422, 'The last day must not be before the first day.', { to_date: 'Must not be before the first day.' });
  const { project_id } = req.project;
  const invoice = await sequelize.transaction(async (transaction) => {
    // Locked while the invoice is made, so the same hours can never be billed twice.
    const logs = await sequelize.query(
      `SELECT l.time_log_id, l.hours, t.task_title FROM time_logs l JOIN tasks t ON t.task_id = l.task_id WHERE t.project_id = :project_id AND l.invoice_id IS NULL AND l.hours > 0
         AND l.log_date BETWEEN :from_date AND :to_date AND (l.started_at IS NULL OR l.ended_at IS NOT NULL) ORDER BY t.task_id FOR UPDATE`,
      { replacements: { project_id, from_date, to_date }, type: sequelize.QueryTypes.SELECT, transaction });
    if (!logs.length) throw new AppError(409, 'There is no time to bill in this period. Hours on earlier invoices are left out.');
    const hours = new Map();
    logs.forEach((l) => hours.set(l.task_title, (hours.get(l.task_title) || 0) + Number(l.hours)));
    const items = [...hours].map(([title, h]) => ({ title, hours: cents(h), rate, amount: cents(h * rate) }));
    const subtotal = cents(items.reduce((s, i) => s + i.amount, 0));
    const made = await Invoice.create({ project_id, invoice_number: `TEMP-${Date.now()}-${req.user.user_id}`, from_date, to_date, due_date, items, subtotal, tax_percent, total: cents(subtotal * (1 + tax_percent / 100)), created_by: req.user.user_id }, { transaction });
    await made.update({ invoice_number: `INV-${today().slice(0, 4)}-${String(made.invoice_id).padStart(4, '0')}` }, { transaction });
    await TimeLog.update({ invoice_id: made.invoice_id }, { where: { time_log_id: logs.map((l) => l.time_log_id) }, transaction });
    await req.project.update({ billing_rate: rate }, { transaction });
    return made;
  });
  await log(req, 'invoice.created', invoice.invoice_number, project_id);
  res.status(201).json(invoice);
}
async function findInvoice(req) {
  const invoice = await Invoice.findByPk(req.params.id);
  if (!invoice || invoice.project_id !== req.project.project_id || (req.level === 'client' && invoice.status === 'Draft')) throw new AppError(404, 'Invoice not found.');
  return invoice;
}
async function setInvoiceStatus(req, res) {
  const invoice = await findInvoice(req);
  const { status } = req.data;
  if ((status === 'Sent' && invoice.status !== 'Draft') || (status === 'Paid' && invoice.status !== 'Sent')) throw new AppError(409, `This invoice is ${invoice.status.toLowerCase()}.`);
  await invoice.update({ status });
  if (status === 'Sent') await notify([req.project.client_id], { type: 'project', title: `Invoice ${invoice.invoice_number}`, body: `${req.project.project_name}, due ${invoice.due_date}`, link: `/projects/${req.project.project_id}?tab=invoices` });
  await log(req, 'invoice.status', `${invoice.invoice_number}: ${status}`, req.project.project_id);
  res.json(invoice);
}
async function removeInvoice(req, res) {
  const invoice = await findInvoice(req);
  if (invoice.status !== 'Draft') throw new AppError(409, 'Only a draft can be deleted.');
  await invoice.destroy(); // Its hours can be billed again.
  res.status(204).end();
}
async function downloadInvoice(req, res) {
  const invoice = await findInvoice(req);
  const client = req.project.client_id ? await User.findByPk(req.project.client_id) : null;
  res.type('application/pdf').attachment(`${invoice.invoice_number}.pdf`).send(await invoicePdf(invoice, req.project, client));
}

module.exports = {
  rules, myWeek, submitWeek, waiting, decideTimesheet, myLeave, requestLeave, cancelLeave, decideLeave, invoices, createInvoice, setInvoiceStatus, removeInvoice, downloadInvoice,
};
