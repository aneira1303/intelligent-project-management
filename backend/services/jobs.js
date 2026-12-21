/** Scheduled work: meeting reminders, deadline reminders and clean-up. */
const cron = require('node-cron');
const env = require('../config/env');
const { query, Meeting } = require('../models');
const { notify } = require('./notificationService');
const meetingService = require('./meetingService');
const { remindDeadlines } = require('./deadlineService');
const { ReportSchedule, LeaveRequest, User, Task } = require('../models');
const mail = require('./mailService');
const reports = require('./reportService');
const { loadUser } = require('./tokenService');
const { runForOverdue } = require('./eventService');
const { today, addDays } = require('../utils/dates');

const REMINDER_MINUTES = 30;

async function remindMeetings() {
  const due = await query(
    `SELECT m.meeting_id, m.title, m.start_time, m.location, p.project_name FROM meetings m JOIN projects p ON p.project_id = m.project_id
      WHERE NOT m.reminder_sent AND m.start_time BETWEEN UTC_TIMESTAMP() AND UTC_TIMESTAMP() + INTERVAL :minutes MINUTE`, { minutes: REMINDER_MINUTES });
  for (const meeting of due) {
    // Marked first, so two servers running at once cannot both send it.
    const [claimed] = await Meeting.update({ reminder_sent: true }, { where: { meeting_id: meeting.meeting_id, reminder_sent: false } });
    if (!claimed) continue;
    const full = await meetingService.find(meeting.meeting_id);
    const time = new Date(meeting.start_time).toLocaleTimeString('en-IN', { timeZone: env.timezone, hour: '2-digit', minute: '2-digit' });
    await notify(full.participants.map((p) => p.user_id), { ...meetingService.content(full), attachment: null, title: `Meeting at ${time}: ${meeting.title}`, body: full.agenda ? `Agenda:\n${full.agenda}` : [meeting.project_name, meeting.location].filter(Boolean).join(', ') });
  }
  return due.length;
}

/** One morning email with everything that needs attention, for people who asked for it. */
async function sendDigests() {
  const now = today();
  const people = await User.findAll({ where: { daily_digest: true, is_active: true, email_verified: true } });
  let sent = 0;
  for (const user of people) {
    const tasks = await query(`SELECT t.task_title, t.due_date, p.project_name FROM tasks t JOIN task_assignments a ON a.task_id = t.task_id JOIN projects p ON p.project_id = t.project_id
      WHERE a.user_id = :id AND p.status = 'Active' AND t.status IN ('Pending','In Progress') AND t.due_date <= :soon ORDER BY t.due_date`, { id: user.user_id, soon: addDays(now, 2) });
    const [unread] = await query('SELECT COUNT(*) AS count FROM notifications WHERE user_id = :id AND NOT is_read', { id: user.user_id });
    const lines = (title, list) => (list.length ? `${title}\n${list.map((t) => `- ${t.task_title} (${t.project_name}), due ${t.due_date}`).join('\n')}` : null);
    const body = [lines('Overdue', tasks.filter((t) => t.due_date < now)), lines('Due today', tasks.filter((t) => t.due_date === now)), lines('Due in the next two days', tasks.filter((t) => t.due_date > now)),
      Number(unread.count) ? `Unread notifications: ${unread.count}` : null].filter(Boolean).join('\n\n');
    if (body) { await mail.sendMail({ user, category: 'digest', subject: 'Your day in IPM Platform', body, link: '/tasks', linkLabel: 'Open my tasks', footer: 'You can switch this off on your Profile page.' }); sent += 1; }
  }
  return sent;
}

/** Emails the reports that people scheduled. Weekly ones go out on Monday, monthly ones on the 1st. */
async function sendScheduledReports(now = today()) {
  const isDue = { Daily: true, Weekly: new Date(`${now}T00:00:00Z`).getUTCDay() === 1, Monthly: now.endsWith('-01') };
  let sent = 0;
  for (const schedule of await ReportSchedule.findAll()) {
    if (!isDue[schedule.frequency] || schedule.last_sent_on === now) continue;
    await schedule.update({ last_sent_on: now });
    // Permissions are checked again, because a role can change after the report was scheduled.
    const user = await loadUser(schedule.user_id);
    if (!user || !user.email_verified || !user.permissions.has('reports.view')) continue;
    const from = { Daily: addDays(now, -1), Weekly: addDays(now, -7), Monthly: addDays(now, -31) }[schedule.frequency];
    try {
      const report = await reports.build(user, schedule.report_type, { projectId: schedule.project_id, from, to: now });
      await mail.sendMail({ user, category: 'report', subject: `${schedule.frequency} report: ${report.title}`, body: 'Your report is attached as a PDF.', link: '/reports', linkLabel: 'Open reports',
        attachment: { name: `${schedule.report_type}-report-${now}.pdf`, data: await reports.toPdf(report) }, footer: 'You can stop this on the Reports page.' });
      sent += 1;
    } catch (error) { console.error(`Scheduled report ${schedule.schedule_id}: ${error.message}`); }
  }
  return sent;
}

/** Sets "On Leave" when approved leave starts, and "Available" on the day after it ends. */
async function updateLeaveStatus() {
  const now = today();
  const rows = await LeaveRequest.findAll({ where: { status: 'Approved' } });
  const away = new Set(rows.filter((l) => l.start_date <= now && l.end_date >= now).map((l) => l.user_id));
  const back = rows.filter((l) => l.end_date === addDays(now, -1) && !away.has(l.user_id)).map((l) => l.user_id);
  if (away.size) await User.update({ availability_status: 'On Leave' }, { where: { user_id: [...away] } });
  if (back.length) await User.update({ availability_status: 'Available' }, { where: { user_id: back, availability_status: 'On Leave' } });
}

/** Runs "task is overdue" automations once, on the first day after the due date. */
async function automateOverdue() {
  const rows = await query(`SELECT t.task_id FROM tasks t JOIN projects p ON p.project_id = t.project_id WHERE p.status = 'Active' AND t.status <> 'Completed' AND t.due_date = :yesterday`, { yesterday: addDays(today(), -1) });
  for (const { task_id } of rows) await runForOverdue(await Task.findByPk(task_id));
  return rows.length;
}

const safely = (job) => () => Promise.resolve(job()).catch((error) => console.error('Scheduled job failed:', error.message));
function startJobs() {
  const daily = (time, job) => cron.schedule(time, safely(job), { timezone: env.timezone });
  cron.schedule('* * * * *', safely(remindMeetings));
  cron.schedule('* * * * *', safely(mail.processQueue));
  daily('5 0 * * *', updateLeaveStatus);
  daily('30 8 * * *', sendDigests);
  daily('0 8 * * *', () => sendScheduledReports());
  daily('10 9 * * *', automateOverdue);
  safely(mail.processQueue)(); // Messages that waited while the server was off.
  // Every hour, so reminders still go out when the server starts after 9:00. Each one is sent once a day.
  const deadlines = safely(() => remindDeadlines({ wait: true }));
  cron.schedule('5 * * * *', deadlines);
  setTimeout(deadlines, 20000).unref();
}

module.exports = { startJobs, remindMeetings, remindDeadlines, sendDigests, sendScheduledReports, updateLeaveStatus, automateOverdue };
