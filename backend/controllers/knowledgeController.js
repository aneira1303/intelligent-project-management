/** Project wiki, search across everything, the calendar and its subscription link. */
const { body } = require('express-validator');
const { sequelize, query, WikiPage, WikiVersion, User } = require('../models');
const AppError = require('../utils/AppError');
const ics = require('../utils/ics');
const env = require('../config/env');
const { visibleProjectIds, atLeast } = require('../services/accessService');
const { loadUser } = require('../services/tokenService');
const { sha256 } = require('../utils/security');
const { log } = require('../services/activityService');
const { today, addDays } = require('../utils/dates');

const rules = {
  page: [body('title').isString().trim().isLength({ min: 2, max: 200 }).withMessage('Enter a title.'), body('body').isString().isLength({ min: 1, max: 100000 }).withMessage('Write something first.'), body('version').optional().isInt().toInt()],
};

// Wiki -----------------------------------------------------------------------------
const pages = async (req, res) => res.json(await query(
  `SELECT w.page_id, w.title, w.version, w.updated_at, u.full_name FROM wiki_pages w LEFT JOIN users u ON u.user_id = w.updated_by WHERE w.project_id = :id ORDER BY w.title`, { id: req.project.project_id }));
async function findPage(req) {
  const page = await WikiPage.findByPk(req.params.id);
  if (!page || page.project_id !== req.project.project_id) throw new AppError(404, 'Page not found.');
  return page;
}
async function getPage(req, res) {
  const page = await findPage(req);
  res.json({ ...page.toJSON(), versions: await query(
    `SELECT v.version, v.title, v.updated_at, u.full_name FROM wiki_versions v LEFT JOIN users u ON u.user_id = v.updated_by WHERE v.page_id = :id ORDER BY v.version DESC LIMIT 50`, { id: page.page_id }) });
}
const getVersion = async (req, res) => {
  const page = await findPage(req);
  const version = await WikiVersion.findOne({ where: { page_id: page.page_id, version: req.params.version } });
  if (!version) throw new AppError(404, 'Version not found.');
  res.json(version);
};
async function savePage(req, res) {
  const { version, title, body: text } = req.data;
  const stamp = { title, body: text, updated_by: req.user.user_id, updated_at: new Date() };
  const saved = await sequelize.transaction(async (transaction) => {
    let page;
    if (!req.params.id) page = await WikiPage.create({ ...stamp, version: 1, project_id: req.project.project_id }, { transaction });
    else {
      page = await findPage(req);
      // The version must match, so two people who edit at once cannot silently overwrite each other.
      const [done] = await WikiPage.update({ ...stamp, version: version + 1 }, { where: { page_id: page.page_id, version: version || 0 }, transaction });
      if (!done) throw new AppError(409, 'Someone else changed this page while you were writing. Copy your text, reload the page and add it again.');
      page.version = version + 1;
    }
    await WikiVersion.create({ page_id: page.page_id, version: page.version, ...stamp }, { transaction });
    return page;
  });
  await log(req, 'wiki.saved', title, req.project.project_id);
  res.status(req.params.id ? 200 : 201).json({ page_id: saved.page_id, version: saved.version });
}
async function removePage(req, res) {
  if (!atLeast(req.level, 'lead')) throw new AppError(403, 'Only a team leader or manager can delete a page.');
  await (await findPage(req)).destroy();
  res.status(204).end();
}

// Search ------------------------------------------------------------------------------
async function search(req, res) {
  const term = String(req.query.q || '').trim().slice(0, 100);
  if (term.length < 2) return res.json([]);
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const ids = await visibleProjectIds(req.user);
  const projects = ids.length ? ids : [0];
  const found = await query(`SELECT project_id AS id, project_name AS title, status AS note FROM projects WHERE project_id IN (:projects) AND project_name LIKE :like LIMIT 6`, { projects, like });
  const results = found.map((r) => ({ ...r, kind: 'Project', link: `/projects/${r.id}` }));
  if (req.user.isClient) return res.json(results);
  const number = term.match(/^T-?(\d{1,9})$/i)?.[1] || 0;
  const [tasks, wiki, people, talks] = await Promise.all([
    query(`SELECT t.task_id AS id, t.task_title AS title, CONCAT('T-', t.task_id, ', ', p.project_name, ', ', t.status) AS note FROM tasks t JOIN projects p ON p.project_id = t.project_id
      WHERE t.project_id IN (:projects) AND (t.task_id = :number OR t.task_title LIKE :like OR t.description LIKE :like) ORDER BY t.task_id = :number DESC, t.task_title LIKE :like DESC, t.task_id DESC LIMIT 10`, { projects, like, number }),
    query(`SELECT w.page_id AS id, w.project_id, w.title, p.project_name AS note FROM wiki_pages w JOIN projects p ON p.project_id = w.project_id WHERE w.project_id IN (:projects) AND (w.title LIKE :like OR w.body LIKE :like) LIMIT 6`, { projects, like }),
    query(`SELECT u.user_id AS id, u.full_name AS title, COALESCE(u.job_title, r.role_name) AS note FROM users u JOIN roles r ON r.role_id = u.role_id WHERE u.is_active AND r.role_name <> 'Client' AND (u.full_name LIKE :like OR u.skills LIKE :like) LIMIT 6`, { like }),
    query(`SELECT d.discussion_id AS id, d.project_id, d.title, p.project_name AS note FROM discussions d JOIN projects p ON p.project_id = d.project_id WHERE d.project_id IN (:projects) AND (d.title LIKE :like OR d.body LIKE :like) LIMIT 5`, { projects, like })]);
  return res.json([...results, ...tasks.map((r) => ({ ...r, kind: 'Task', link: `/tasks?open=${r.id}` })), ...wiki.map((r) => ({ ...r, kind: 'Wiki', link: `/projects/${r.project_id}?tab=wiki&page=${r.id}` })),
    ...talks.map((r) => ({ ...r, kind: 'Discussion', link: `/projects/${r.project_id}?tab=discussions` })), ...people.map((r) => ({ ...r, kind: 'Person', link: null }))]);
}

// Calendar --------------------------------------------------------------------------------
async function items(user, from, to, scope) {
  const ids = await visibleProjectIds(user, 'member');
  const projects = ids.length ? ids : [0];
  const me = { user: user.user_id };
  const mine = scope !== 'all';
  const [tasks, milestones, meetings, leave] = await Promise.all([
    query(`SELECT t.task_id, t.project_id, t.task_title, t.start_date, t.due_date, t.status, t.priority, p.project_name FROM tasks t JOIN projects p ON p.project_id = t.project_id WHERE t.project_id IN (:projects) AND t.due_date BETWEEN :from AND :to
      ${mine ? 'AND EXISTS (SELECT 1 FROM task_assignments a WHERE a.task_id = t.task_id AND a.user_id = :user)' : ''} ORDER BY t.due_date`, { projects, from, to, ...me }),
    query('SELECT m.milestone_id, m.project_id, m.title, m.due_date, p.project_name FROM milestones m JOIN projects p ON p.project_id = m.project_id WHERE m.project_id IN (:projects) AND m.due_date BETWEEN :from AND :to', { projects, from, to }),
    query(`SELECT m.meeting_id, m.title, m.start_time, m.end_time, m.location, p.project_name FROM meetings m JOIN projects p ON p.project_id = m.project_id WHERE m.project_id IN (:projects) AND m.start_time < :end AND m.end_time >= :from
      ${mine ? 'AND EXISTS (SELECT 1 FROM meeting_participants x WHERE x.meeting_id = m.meeting_id AND x.user_id = :user)' : ''} ORDER BY m.start_time`, { projects, from: `${addDays(from, -1)} 00:00:00`, end: `${addDays(to, 1)} 23:59:59`, ...me }),
    query(`SELECT DISTINCT l.leave_id, l.start_date, l.end_date, u.full_name FROM leave_requests l JOIN users u ON u.user_id = l.user_id WHERE l.status = 'Approved' AND l.start_date <= :to AND l.end_date >= :from
      AND (l.user_id = :user ${mine ? '' : 'OR l.user_id IN (SELECT pm.user_id FROM project_members pm WHERE pm.project_id IN (:projects))'})`, { projects, from, to, ...me })]);
  return { tasks, milestones, meetings, leave };
}
async function calendar(req, res) {
  const { from, to, scope } = req.query;
  if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d))) || to < from || to > addDays(from, 62)) throw new AppError(422, 'Choose a period of up to two months.');
  res.json(await items(req.user, from, to, scope));
}
async function calendarFeed(req, res) {
  const token = req.params.file.replace(/\.ics$/, '');
  const owner = /^[0-9a-f]{64}$/.test(token) ? await User.findOne({ where: { calendar_token_hash: sha256(token) } }) : null;
  const user = owner && await loadUser(owner.user_id);
  if (!user) throw new AppError(404, 'This calendar link is not valid.');
  const data = await items(user, addDays(today(), -30), addDays(today(), 365), 'mine');
  const date = (d) => d.replaceAll('-', '');
  const allDay = (id, title, from, to, about) => ics.event(id, [`DTSTART;VALUE=DATE:${date(from)}`, `DTEND;VALUE=DATE:${date(addDays(to, 1))}`, `SUMMARY:${ics.text(title)}`, `DESCRIPTION:${ics.text(about)}`]);
  const lines = [
    ...data.tasks.filter((t) => t.status !== 'Completed').flatMap((t) => allDay(`task-${t.task_id}`, `Due: ${t.task_title}`, t.due_date, t.due_date, `${t.project_name}\n${env.frontendUrls[0]}/tasks?open=${t.task_id}`)),
    ...data.milestones.flatMap((m) => allDay(`milestone-${m.milestone_id}`, `Milestone: ${m.title}`, m.due_date, m.due_date, m.project_name)),
    ...data.leave.flatMap((l) => allDay(`leave-${l.leave_id}`, 'Leave', l.start_date, l.end_date, 'Approved leave')),
    ...data.meetings.flatMap(ics.meetingEvent),
  ];
  res.type('text/calendar; charset=utf-8').send(ics.calendar(lines));
}

module.exports = { rules, pages, getPage, getVersion, savePage, removePage, search, calendar, calendarFeed };
