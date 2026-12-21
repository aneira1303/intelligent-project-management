/** Builds report tables and turns them into PDF or Excel files. */
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const { query } = require('../models');
const AppError = require('../utils/AppError');
const { visibleProjectIds, teamScope } = require('./accessService');
const metrics = require('./metricsService');
const { findTasks } = require('./taskService');
const { today } = require('../utils/dates');

const column = (key, label, width = 16, type = 'text') => ({ key, label, width, type });
const percent = (value) => (value === null || value === undefined ? null : `${Math.round(value * 100)}%`);

const builders = {
  async performance({ projects }) {
    const rows = await metrics.projectStats(projects);
    const active = rows.filter((r) => r.status === 'Active');
    return {
      title: 'Project performance',
      summary: [['Projects', rows.length], ['Active', active.length], ['Overdue tasks', rows.reduce((s, r) => s + r.overdue_tasks, 0)]],
      columns: [column('project_name', 'Project', 30), column('manager_name', 'Manager', 18), column('status', 'Status', 12),
        column('progress', 'Progress %', 11, 'number'), column('total_tasks', 'Tasks', 9, 'number'), column('completed_tasks', 'Completed', 11, 'number'),
        column('overdue_tasks', 'Overdue', 10, 'number'), column('end_date', 'End date', 12)],
      rows,
    };
  },
  async tasks({ projects, from, to }) {
    const rows = projects.length ? await findTasks(
      "t.project_id IN (:projects) AND (t.status <> 'Completed' OR DATE(t.completed_at) BETWEEN :from AND :to)", { projects, from, to }) : [];
    const done = rows.filter((r) => r.status === 'Completed');
    return {
      title: 'Task completion',
      summary: [['Completed in this period', done.length], ['Still open', rows.length - done.length], ['Overdue', rows.filter((r) => r.is_overdue).length]],
      columns: [column('task_title', 'Task', 30), column('project_name', 'Project', 22), column('people', 'Assigned to', 20), column('status', 'Status', 12),
        column('due_date', 'Due', 11), column('estimated_hours', 'Est. h', 8, 'number'), column('actual_hours', 'Actual h', 9, 'number')],
      rows: rows.map((r) => ({ ...r, people: r.assignees.map((a) => a.full_name).join(', ') || 'Nobody' })),
    };
  },
  async budget({ projects }) {
    const lines = projects.length ? await query(
      `SELECT p.project_name, p.budget, b.category, b.allocated_amount, b.spent_amount, b.allocated_amount - b.spent_amount AS remaining
         FROM project_budgets b JOIN projects p ON p.project_id = b.project_id WHERE b.project_id IN (:projects) ORDER BY p.project_name, b.category`, { projects }) : [];
    const stats = await metrics.projectStats(projects);
    const sum = (list, key) => list.reduce((s, r) => s + Number(r[key]), 0);
    return {
      title: 'Budget utilization',
      summary: [['Total budget', sum(stats, 'budget')], ['Spent', sum(stats, 'spent')], ['Categories over plan', lines.filter((l) => l.remaining < 0).length]],
      columns: [column('project_name', 'Project', 28), column('category', 'Category', 18), column('allocated_amount', 'Allocated', 14, 'number'),
        column('spent_amount', 'Spent', 14, 'number'), column('remaining', 'Remaining', 14, 'number'), column('used', 'Used', 9)],
      rows: lines.map((l) => ({ ...l, used: l.allocated_amount ? percent(l.spent_amount / l.allocated_amount) : null })),
    };
  },
  async workload({ people }) {
    const rows = await metrics.workload(people);
    return {
      title: 'Employee workload',
      note: `Hours of open work due in the next ${metrics.WORKLOAD_DAYS} days, compared with available hours.`,
      summary: [['People', rows.length], ['Over capacity', rows.filter((r) => r.load_percent > 100).length], ['Under half capacity', rows.filter((r) => r.load_percent < 50).length]],
      columns: [column('full_name', 'Name', 22), column('job_title', 'Role', 20), column('availability_status', 'Availability', 13), column('open_tasks', 'Open tasks', 11, 'number'),
        column('overdue_tasks', 'Overdue', 10, 'number'), column('hours_due', 'Hours due', 11, 'number'), column('capacity_hours', 'Capacity h', 11, 'number'), column('load_percent', 'Load %', 9, 'number')],
      rows,
    };
  },
  async productivity({ people, from, to }) {
    const rows = await metrics.performance(people, { from, to });
    return {
      title: 'Employee productivity',
      note: 'Figures depend on how work was estimated and assigned. Read them with that in mind.',
      summary: [['People', rows.length], ['Tasks completed', rows.reduce((s, r) => s + r.completed_tasks, 0)], ['Hours logged', metrics.round(rows.reduce((s, r) => s + r.logged_hours, 0))]],
      columns: [column('full_name', 'Name', 22), column('job_title', 'Role', 20), column('completed_tasks', 'Completed', 11, 'number'), column('on_time', 'On time', 10),
        column('estimate_ratio', 'Actual / estimate', 16, 'number'), column('avg_days_late', 'Avg. days late', 14, 'number'), column('logged_hours', 'Hours', 10, 'number')],
      rows: rows.map((r) => ({ ...r, on_time: percent(r.on_time_rate) })),
    };
  },
  async risks({ projects }) {
    const rows = projects.length ? await query(
      `SELECT p.project_name, r.title, r.level, r.status, r.source, r.mitigation FROM project_risks r JOIN projects p ON p.project_id = r.project_id
        WHERE r.project_id IN (:projects) ORDER BY FIELD(r.status,'Open','Mitigated','Closed'), FIELD(r.level,'High','Medium','Low')`, { projects }) : [];
    const open = rows.filter((r) => r.status === 'Open');
    return {
      title: 'Project risks',
      summary: [['Open risks', open.length], ['High', open.filter((r) => r.level === 'High').length], ['Closed or mitigated', rows.length - open.length]],
      columns: [column('project_name', 'Project', 24), column('title', 'Risk', 32), column('level', 'Level', 9), column('status', 'Status', 11), column('source', 'Source', 9), column('mitigation', 'Mitigation', 32)],
      rows,
    };
  },
};

/** Builds one report, limited to projects and people the user may see. */
async function build(user, type, { projectId, from, to }) {
  if (!builders[type]) throw new AppError(404, 'This report does not exist.');
  if (type === 'budget' && !user.permissions.has('budget.view')) throw new AppError(403, 'You do not have permission to see budgets.');
  let projects = await visibleProjectIds(user, 'lead');
  let people = await teamScope(user);
  if (projectId) {
    if (!projects.includes(projectId)) throw new AppError(404, 'Project not found.');
    projects = [projectId];
    const members = new Set((await query('SELECT user_id FROM project_members WHERE project_id = :projectId', { projectId })).map((m) => m.user_id));
    people = people.filter((id) => members.has(id));
  }
  const period = { from: from || '2000-01-01', to: to || today() };
  const report = await builders[type]({ projects, people, ...period });
  report.rows = report.rows.map((row) => Object.fromEntries(report.columns.map((c) => [c.key, row[c.key] ?? null])));
  return { type, created_on: today(), from: from || null, to: to || null, ...report };
}

const show = (value, type) => {
  if (value === null || value === undefined) return '-';
  return type === 'number' ? Number(value).toLocaleString('en-IN') : String(value);
};

const pdfBuffer = (doc, draw) => new Promise((resolve, reject) => {
  const parts = [];
  doc.on('data', (part) => parts.push(part)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
  draw();
  doc.end();
});

function toPdf(report) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40, info: { Title: report.title } });
  return pdfBuffer(doc, () => {
    const left = 40;
    const width = doc.page.width - 80;
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#14302b').text(report.title);
    doc.font('Helvetica').fontSize(9).fillColor('#55645f').text(`Created on ${report.created_on}${report.note ? `. ${report.note}` : ''}`);
    doc.moveDown(0.6).fontSize(10).fillColor('#14302b').text(report.summary.map(([label, value]) => `${label}: ${show(value, 'number')}`).join('     '));
    doc.moveDown(0.8);
    const total = report.columns.reduce((s, c) => s + c.width, 0);
    const widths = report.columns.map((c) => (c.width / total) * width);
    const drawRow = (cells, { header = false } = {}) => {
      doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const height = Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: widths[i] - 8 }))) + 8;
      if (doc.y + height > doc.page.height - 45) {
        doc.addPage();
        if (!header) drawRow(report.columns.map((c) => c.label), { header: true });
        doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      }
      const top = doc.y;
      if (header) doc.rect(left, top, width, height).fill('#e4ece9');
      let x = left;
      cells.forEach((cell, i) => {
        doc.fillColor('#14302b').text(cell, x + 4, top + 4, { width: widths[i] - 8, align: report.columns[i].type === 'number' ? 'right' : 'left' });
        x += widths[i];
      });
      doc.moveTo(left, top + height).lineTo(left + width, top + height).lineWidth(0.5).stroke('#cfdad6');
      doc.x = left;
      doc.y = top + height;
    };
    drawRow(report.columns.map((c) => c.label), { header: true });
    report.rows.forEach((row) => drawRow(report.columns.map((c) => show(row[c.key], c.type))));
    if (!report.rows.length) doc.moveDown().text('There is nothing to show for this selection.');
  });
}

async function toExcel(report) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(report.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = report.columns.map((c) => ({ header: c.label, key: c.key, width: c.width + 4, style: c.type === 'number' ? { numFmt: '#,##0.##' } : {} }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRows(report.rows);
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: report.columns.length } };
  const info = book.addWorksheet('Summary');
  info.columns = [{ width: 30 }, { width: 40 }];
  info.addRows([['Report', report.title], ['Created on', report.created_on], ...(report.note ? [['Note', report.note]] : []), ...report.summary]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** PDF for a written report made by the AI service: { title, sections: [{ heading, text }] }. */
function narrativePdf(title, content) {
  const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: title } });
  return pdfBuffer(doc, () => {
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#14302b').text(title);
    doc.font('Helvetica').fontSize(9).fillColor('#55645f').text(`Created on ${content.created_on}. Written ${content.source === 'groq' ? 'by an AI model' : 'from a template'} using project data. Check it before you share it.`);
    content.sections.forEach((section) => {
      doc.moveDown(1).font('Helvetica-Bold').fontSize(12).fillColor('#14302b').text(section.heading);
      doc.moveDown(0.3).font('Helvetica').fontSize(10.5).fillColor('#222').text(section.text, { lineGap: 2 });
    });
  });
}

const rupees = (n) => `Rs. ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function invoicePdf(invoice, project, client) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: invoice.invoice_number } });
  return pdfBuffer(doc, () => {
    doc.font('Helvetica-Bold').fontSize(22).fillColor('#14302b').text('Invoice');
    doc.font('Helvetica').fontSize(10.5).fillColor('#222').text(`Number: ${invoice.invoice_number}`).text(`Project: ${project.project_name}`);
    if (client) doc.text(`Client: ${client.full_name}`);
    doc.text(`Work from ${invoice.from_date} to ${invoice.to_date}`).text(`Due: ${invoice.due_date}`).moveDown(1.2);
    const x = [50, 320, 385, 465];
    const w = [262, 57, 72, 80];
    const row = (cells, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
      const height = doc.heightOfString(cells[0], { width: w[0] }) + 10;
      if (doc.y + height > doc.page.height - 60) doc.addPage();
      const top = doc.y;
      cells.forEach((c, i) => doc.text(c, x[i], top + 5, { width: w[i], align: i ? 'right' : 'left' }));
      doc.moveTo(50, top + height).lineTo(545, top + height).lineWidth(0.5).stroke('#cfdad6');
      doc.y = top + height;
    };
    row(['Task', 'Hours', 'Rate', 'Amount'], true);
    invoice.items.forEach((i) => row([i.title, String(i.hours), rupees(i.rate), rupees(i.amount)]));
    const line = (label, value, bold) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10.5); const top = doc.y + 8; doc.text(label, 320, top, { width: 125 }).text(value, 425, top, { width: 120, align: 'right' }); };
    line('Subtotal', rupees(invoice.subtotal));
    line(`Tax (${Number(invoice.tax_percent)}%)`, rupees(invoice.total - invoice.subtotal));
    line('Total', rupees(invoice.total), true);
  });
}

module.exports = { invoicePdf, build, toPdf, toExcel, narrativePdf };
