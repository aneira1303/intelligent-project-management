/** Chat, discussion forum, announcements, meetings, shared documents and notifications. */
const path = require('path');
const { body } = require('express-validator');
const {
  query, Message, Discussion, DiscussionReply, Announcement, Meeting, MeetingParticipant, Attachment, Notification, sequelize,
} = require('../models');
const AppError = require('../utils/AppError');
const sockets = require('../sockets');
const { requireProject, visibleProjectIds, projectPeople, atLeast } = require('../services/accessService');
const { notify, mentioned, emailPeople } = require('../services/notificationService');
const meetingService = require('../services/meetingService');
const { log } = require('../services/activityService');
const { UPLOAD_DIR, removeFile } = require('../middleware/upload');
const taskService = require('../services/taskService');

const optional = { values: 'null' };
const message = (max = 3000) => body('body').isString().trim().isLength({ min: 1, max }).withMessage('Write a message.');
const title = () => body('title').isString().trim().isLength({ min: 2, max: 200 }).withMessage('Enter a title.');
const rules = {
  message: [message()],
  discussion: [title(), message(5000)],
  announcement: [title(), message(5000), body('project_id').optional(optional).isInt().toInt(), body('client_visible').optional().isBoolean().toBoolean()],
  meeting: [title(), body('project_id').isInt().withMessage('Choose a project.').toInt(),
    body('agenda').optional(optional).isString().trim().isLength({ max: 3000 }),
    body('start_time').isISO8601().withMessage('Choose a start time.'), body('end_time').isISO8601().withMessage('Choose an end time.'),
    body('location').optional(optional).isString().trim().isLength({ max: 255 }),
    body('participant_ids').isArray({ min: 1, max: 50 }).withMessage('Choose at least one person.'), body('participant_ids.*').isInt().toInt(),
    body('send_email').optional().isBoolean().toBoolean()],
  meetingEmail: [body('user_ids').isArray({ min: 1, max: 50 }).withMessage('Choose at least one person.'), body('user_ids.*').isInt().toInt(), body('message').optional(optional).isString().trim().isLength({ max: 2000 }),
    body('include_notes').optional().isBoolean().toBoolean()],
  notes: [body('notes').isString().trim().isLength({ max: 50000 })],
  visibility: [body('client_visible').isBoolean().toBoolean()],
};

// Chat --------------------------------------------------------------------
async function messages(req, res) {
  const before = Number(req.query.before) || 2147483647;
  const rows = await query(
    `SELECT m.*, u.full_name FROM messages m JOIN users u ON u.user_id = m.user_id
      WHERE m.project_id = :id AND m.message_id < :before ORDER BY m.message_id DESC LIMIT 50`,
    { id: req.project.project_id, before });
  res.json(rows.reverse());
}
async function sendMessage(req, res) {
  const { project } = req;
  const saved = await Message.create({ project_id: project.project_id, user_id: req.user.user_id, body: req.data.body });
  const payload = { ...saved.toJSON(), full_name: req.user.full_name };
  sockets.toProject(project.project_id, 'message:new', payload);
  await notify(mentioned(saved.body, await projectPeople(project.project_id)), {
    type: 'mention', title: `${req.user.full_name} mentioned you in ${project.project_name}`, body: saved.body,
    link: `/projects/${project.project_id}?tab=chat`,
  }, { except: req.user.user_id });
  res.status(201).json(payload);
}

// Discussion forum --------------------------------------------------------
const discussions = async (req, res) => res.json(await query(
  `SELECT d.*, u.full_name, (SELECT COUNT(*) FROM discussion_replies r WHERE r.discussion_id = d.discussion_id) AS reply_count
     FROM discussions d JOIN users u ON u.user_id = d.user_id WHERE d.project_id = :id ORDER BY d.discussion_id DESC`,
  { id: req.project.project_id }));
async function findDiscussion(req) {
  const item = await Discussion.findByPk(req.params.id);
  if (!item || item.project_id !== req.project.project_id) throw new AppError(404, 'Discussion not found.');
  return item;
}
async function createDiscussion(req, res) {
  const { project } = req;
  const item = await Discussion.create({ ...req.data, project_id: project.project_id, user_id: req.user.user_id });
  await notify(mentioned(item.body, await projectPeople(project.project_id)), {
    type: 'mention', title: `${req.user.full_name} mentioned you`, body: item.title, link: `/projects/${project.project_id}?tab=discussions`,
  }, { except: req.user.user_id });
  res.status(201).json(item);
}
async function replies(req, res) {
  const item = await findDiscussion(req);
  res.json(await query(`SELECT r.*, u.full_name FROM discussion_replies r JOIN users u ON u.user_id = r.user_id
    WHERE r.discussion_id = :id ORDER BY r.reply_id`, { id: item.discussion_id }));
}
async function reply(req, res) {
  const item = await findDiscussion(req);
  const saved = await DiscussionReply.create({ discussion_id: item.discussion_id, user_id: req.user.user_id, body: req.data.body });
  const link = `/projects/${req.project.project_id}?tab=discussions`;
  const named = mentioned(saved.body, await projectPeople(req.project.project_id));
  await notify(named, { type: 'mention', title: `${req.user.full_name} mentioned you`, body: saved.body, link }, { except: req.user.user_id });
  if (!named.includes(item.user_id)) {
    await notify([item.user_id], { type: 'comment', title: `New reply: ${item.title}`, body: saved.body, link }, { except: req.user.user_id });
  }
  res.status(201).json({ ...saved.toJSON(), full_name: req.user.full_name });
}
async function removeDiscussion(req, res) {
  const item = await findDiscussion(req);
  if (item.user_id !== req.user.user_id && !atLeast(req.level, 'lead')) throw new AppError(403, 'You can only delete your own discussions.');
  await item.destroy();
  res.status(204).end();
}

// Announcements -----------------------------------------------------------
async function announcements(req, res) {
  const ids = await visibleProjectIds(req.user);
  const where = req.user.isClient
    ? 'a.client_visible AND a.project_id IN (:ids)'
    : '(a.project_id IS NULL OR a.project_id IN (:ids))';
  res.json(await query(
    `SELECT a.*, u.full_name, p.project_name FROM announcements a JOIN users u ON u.user_id = a.user_id LEFT JOIN projects p ON p.project_id = a.project_id
      WHERE ${where} ORDER BY a.announcement_id DESC LIMIT 100`, { ids: ids.length ? ids : [0] }));
}
async function createAnnouncement(req, res) {
  const { project_id = null, client_visible = false, ...data } = req.data;
  let people;
  let clientId = null;
  if (project_id) {
    const { project } = await requireProject(req.user, project_id, 'lead');
    people = (await projectPeople(project_id)).map((p) => p.user_id);
    if (client_visible) clientId = project.client_id;
  } else {
    if (!req.user.permissions.has('announcements.org')) throw new AppError(403, 'Choose one of your projects for this announcement.');
    people = (await query(`SELECT user_id FROM users JOIN roles ON roles.role_id = users.role_id WHERE is_active AND role_name <> 'Client'`)).map((u) => u.user_id);
  }
  const saved = await Announcement.create({ ...data, project_id, client_visible: Boolean(project_id && client_visible), user_id: req.user.user_id });
  await notify([...people, clientId], { type: 'announcement', title: data.title, body: data.body, link: '/announcements' }, { except: req.user.user_id });
  await log(req, 'announcement.posted', data.title, project_id);
  res.status(201).json(saved);
}
async function removeAnnouncement(req, res) {
  const item = await Announcement.findByPk(req.params.id);
  if (!item || (item.user_id !== req.user.user_id && !req.user.permissions.has('announcements.org'))) throw new AppError(404, 'Announcement not found.');
  await item.destroy();
  res.status(204).end();
}

// Meetings ----------------------------------------------------------------
async function loadMeeting(req, res, next) {
  const meeting = await Meeting.findByPk(req.params.id);
  if (!meeting) throw new AppError(404, 'Meeting not found.');
  const { level } = await requireProject(req.user, meeting.project_id, 'member');
  req.meeting = meeting;
  req.canEditMeeting = meeting.organizer_id === req.user.user_id || atLeast(level, 'lead');
  next();
}
const meetingEditor = (req, res, next) => {
  if (!req.canEditMeeting) throw new AppError(403, 'Only the organizer or a team leader can change this meeting.');
  next();
};
async function meetings(req, res) {
  const ids = await visibleProjectIds(req.user, 'member');
  res.json(ids.length ? await meetingService.rows('m.project_id IN (:ids)', { ids }) : []);
}
async function saveMeeting(req, data, meeting) {
  const { participant_ids, send_email = true, ...values } = data;
  if (new Date(values.end_time) <= new Date(values.start_time)) throw new AppError(422, 'The end time must be after the start time.', { end_time: 'Must be after the start time.' });
  await requireProject(req.user, values.project_id, 'member');
  const people = new Set((await projectPeople(values.project_id)).map((p) => p.user_id));
  if (participant_ids.some((id) => !people.has(id))) throw new AppError(422, 'Only members of this project can be invited.');
  const ids = [...new Set([...participant_ids, req.user.user_id].filter((id) => people.has(id)))];
  const before = meeting && await meetingService.find(meeting.meeting_id);
  const saved = await sequelize.transaction(async (transaction) => {
    const item = meeting
      ? await meeting.update({ ...values, reminder_sent: false }, { transaction })
      : await Meeting.create({ ...values, organizer_id: req.user.user_id }, { transaction });
    await MeetingParticipant.destroy({ where: { meeting_id: item.meeting_id }, transaction });
    await MeetingParticipant.bulkCreate(ids.map((user_id) => ({ meeting_id: item.meeting_id, user_id })), { transaction });
    return item;
  });
  const after = await meetingService.find(saved.meeting_id);
  await meetingService.announce(after, before, req.user, send_email);
  return after;
}
/** Emails people about a meeting: the details, an optional message, and the notes if the sender wants. */
async function emailMeeting(req, res) {
  const meeting = await meetingService.find(req.meeting.meeting_id);
  const invited = new Set(meeting.participants.map((p) => p.user_id));
  if (!req.canEditMeeting && !invited.has(req.user.user_id)) throw new AppError(403, 'Only people invited to this meeting can do this.');
  if (req.data.user_ids.some((id) => !invited.has(id))) throw new AppError(422, 'Only people invited to this meeting can be emailed.');
  const notes = req.data.include_notes ? meetingService.minutes(meeting) : '';
  const results = await emailPeople(req.data.user_ids, {
    ...meetingService.content(meeting), title: `${notes ? 'Notes from' : 'About the meeting'}: ${meeting.title}`,
    body: [req.data.message && `${req.user.full_name} wrote:\n\n${req.data.message}`, notes, !req.data.message && !notes && (meeting.agenda ? `Agenda:\n${meeting.agenda}` : `${req.user.full_name} reminds you of this meeting.`)].filter(Boolean).join('\n\n'),
  });
  await log(req, 'meeting.emailed', meeting.title, meeting.project_id);
  res.json({ results });
}
const createMeeting = async (req, res) => res.status(201).json(await saveMeeting(req, req.data));
const updateMeeting = async (req, res) =>
  res.json(await saveMeeting(req, { ...req.data, project_id: req.meeting.project_id }, req.meeting));
async function saveNotes(req, res) {
  await req.meeting.update({ notes: req.data.notes });
  res.json({ notes: req.data.notes });
}
async function removeMeeting(req, res) {
  const meeting = await meetingService.find(req.meeting.meeting_id);
  await req.meeting.destroy();
  if (req.meeting.start_time > new Date()) {
    await notify(meeting.participants.map((p) => p.user_id), { type: 'meeting', title: `Meeting cancelled: ${meeting.title}`, body: `By ${req.user.full_name}`, link: '/meetings', details: meetingService.facts(meeting) }, { except: req.user.user_id });
  }
  res.status(204).end();
}

// Files -------------------------------------------------------------------
const documents = async (req, res) => res.json(await query(
  `SELECT a.attachment_id, a.original_name, a.size_bytes, a.client_visible, a.created_at, a.uploaded_by, a.task_id,
          u.full_name, t.task_title
     FROM attachments a JOIN users u ON u.user_id = a.uploaded_by LEFT JOIN tasks t ON t.task_id = a.task_id
    WHERE a.project_id = :id ${req.level === 'client' ? 'AND a.client_visible' : ''} ORDER BY a.attachment_id DESC`,
  { id: req.project.project_id }));
async function saveFile(req, res) {
  const { file } = req;
  const item = await Attachment.create({
    project_id: req.project.project_id, task_id: req.task?.task_id || null, uploaded_by: req.user.user_id,
    original_name: file.originalname, stored_name: file.filename, mime_type: file.mimetype.slice(0, 150), size_bytes: file.size,
  });
  if (req.task) {
    taskService.changed(req.task);
    await taskService.tellActivity(req.task, req.user, `New file in ${req.task.task_title}`, file.originalname);
  }
  await log(req, 'file.uploaded', file.originalname, req.project.project_id);
  res.status(201).json({ attachment_id: item.attachment_id, original_name: item.original_name, size_bytes: item.size_bytes });
}
async function loadFile(req, res, next) {
  const file = await Attachment.findByPk(req.params.id);
  if (!file) throw new AppError(404, 'File not found.');
  const { level } = await requireProject(req.user, file.project_id, 'client');
  if (level === 'client' && !file.client_visible) throw new AppError(404, 'File not found.');
  req.attachment = file;
  req.level = level;
  next();
}
// Always sent as a download, so an uploaded file never runs inside the site.
function downloadFile(req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.download(path.join(UPLOAD_DIR, path.basename(req.attachment.stored_name)), req.attachment.original_name, { cacheControl: false }, (error) => {
    if (error && !res.headersSent) next(new AppError(404, 'The file is missing from the server.'));
  });
}
async function setFileVisibility(req, res) {
  if (!atLeast(req.level, 'lead')) throw new AppError(403, 'Only a team leader or manager can share files with the client.');
  await req.attachment.update(req.data);
  res.json(req.data);
}
async function deleteFile(req, res) {
  if (req.attachment.uploaded_by !== req.user.user_id && !atLeast(req.level, 'lead')) throw new AppError(403, 'You can only delete your own files.');
  await req.attachment.destroy();
  await removeFile(req.attachment.stored_name);
  res.status(204).end();
}

// Notifications -----------------------------------------------------------
async function notifications(req, res) {
  const where = { user_id: req.user.user_id };
  const [items, unread] = await Promise.all([
    Notification.findAll({ where, order: [['notification_id', 'DESC']], limit: 50 }),
    Notification.count({ where: { ...where, is_read: false } })]);
  res.json({ items, unread });
}
async function readNotifications(req, res) {
  const where = { user_id: req.user.user_id };
  if (req.params.id) where.notification_id = req.params.id;
  await Notification.update({ is_read: true }, { where });
  res.status(204).end();
}

module.exports = {
  rules, messages, sendMessage, discussions, createDiscussion, replies, reply, removeDiscussion, announcements, createAnnouncement,
  removeAnnouncement, loadMeeting, meetingEditor, meetings, createMeeting, updateMeeting, saveNotes, emailMeeting, removeMeeting, documents,
  saveFile, loadFile, downloadFile, setFileVisibility, deleteFile, notifications, readNotifications,
};
