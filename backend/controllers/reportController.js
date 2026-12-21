const { Op } = require('sequelize');
const { Report, User } = require('../models');
const AppError = require('../utils/AppError');
const reports = require('../services/reportService');
const { visibleProjectIds } = require('../services/accessService');
const { log } = require('../services/activityService');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function get(req, res) {
  const { project_id, from, to, format = 'json' } = req.query;
  if ([from, to].some((d) => d && !DATE.test(d))) throw new AppError(422, 'Enter valid dates.');
  const report = await reports.build(req.user, req.params.type, { projectId: project_id ? Number(project_id) : null, from, to });
  if (format === 'json') return res.json(report);
  const isPdf = format === 'pdf';
  const file = isPdf ? await reports.toPdf(report) : await reports.toExcel(report);
  await log(req, 'report.exported', `${report.title} (${isPdf ? 'PDF' : 'Excel'})`);
  return res.type(isPdf ? 'application/pdf' : EXCEL).attachment(`${report.type}-report-${report.created_on}.${isPdf ? 'pdf' : 'xlsx'}`).send(file);
}

async function saved(req, res) {
  const ids = await visibleProjectIds(req.user, 'lead');
  const rows = await Report.findAll({ where: { project_id: { [Op.in]: ids } }, order: [['report_id', 'DESC']], limit: 50, raw: true });
  const names = new Map((await User.findAll({ where: { user_id: rows.map((r) => r.generated_by) }, raw: true })).map((u) => [u.user_id, u.full_name]));
  res.json(rows.map((r) => ({ ...r, generated_by_name: names.get(r.generated_by) || null })));
}

async function findSaved(req) {
  const report = await Report.findByPk(req.params.id);
  if (!report || !(await visibleProjectIds(req.user, 'lead')).includes(report.project_id)) throw new AppError(404, 'Report not found.');
  return report;
}
async function savedPdf(req, res) {
  const report = await findSaved(req);
  res.type('application/pdf').attachment(`report-${report.report_id}.pdf`).send(await reports.narrativePdf(report.title, report.content));
}
async function remove(req, res) {
  await (await findSaved(req)).destroy();
  res.status(204).end();
}

module.exports = { get, saved, savedPdf, remove };
