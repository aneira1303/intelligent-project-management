const { Router } = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const env = require('../config/env');
const { authenticate, can, internalOnly, project } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { readTicket } = require('../services/tokenService');
const { receiveFile } = require('../middleware/upload');
const auth = require('../controllers/authController');
const users = require('../controllers/userController');
const projects = require('../controllers/projectController');
const tasks = require('../controllers/taskController');
const team = require('../controllers/collaborationController');
const dashboard = require('../controllers/dashboardController');
const reports = require('../controllers/reportController');
const ai = require('../controllers/aiController');
const account = require('../controllers/accountController');
const plan = require('../controllers/planningController');
const work = require('../controllers/workController');
const time = require('../controllers/timeController');
const knowledge = require('../controllers/knowledgeController');

const api = Router();
const limit = (minutes, max, message, key) => rateLimit({
  windowMs: minutes * 60000, limit: env.isTest ? 100000 : max, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: message },
  ...(key ? { keyGenerator: key } : {}),
});

// Ids in the URL must be whole numbers.
const checkId = (req, res, next, value) => (/^\d{1,10}$/.test(value) ? next() : res.status(404).json({ error: 'Not found.' }));
['projectId', 'taskId', 'userId', 'id', 'version'].forEach((name) => api.param(name, checkId));

// Log in and registration --------------------------------------------------
// Behind a proxy many people can share one address, so attempts are counted for each address and email together.
const loginLimit = limit(15, 20, 'Too many attempts. Wait 15 minutes, then try again.', (req) =>
  `${ipKeyGenerator(req.ip)}:${req.user?.user_id || String(req.body?.email || '').toLowerCase().slice(0, 150)}`);
api.post('/auth/register', loginLimit, validate(auth.rules.register), auth.register);
api.post('/auth/login', loginLimit, validate(auth.rules.login), auth.login);
api.post('/auth/forgot-password', loginLimit, validate(auth.rules.forgot), auth.forgotPassword);
api.post('/auth/reset-password', loginLimit, validate(auth.rules.reset), auth.resetPassword);
// Counted for each account, whatever the address, because the password is already known here.
const codeLimit = limit(15, 10, 'Too many attempts. Wait 15 minutes, then try again.', (req) => `code-${readTicket(req.body?.ticket)?.sub || ipKeyGenerator(req.ip)}`);
api.post('/auth/two-factor', codeLimit, validate(auth.rules.twoFactor), auth.twoFactor);
api.post('/auth/verify-email', loginLimit, validate(auth.rules.token), auth.verifyEmail);
api.post('/auth/accept-invite', loginLimit, validate(auth.rules.invite), auth.acceptInvite);
api.post('/auth/refresh', auth.refresh);
api.post('/auth/logout', auth.logout);

// Called by other programs, with their own keys
api.get('/calendar/:file', knowledge.calendarFeed);
api.post('/hooks/github/:projectId', work.githubPush);

// Everything below needs a signed-in user ----------------------------------
api.use(authenticate);
api.get('/auth/me', auth.me);
api.post('/auth/change-password', loginLimit, validate(auth.rules.change), auth.changePassword);

api.get('/dashboard', dashboard.get);
api.get('/workspace', dashboard.workspace);
api.get('/plan', internalOnly, dashboard.plan);
api.get('/team', can('ai.insights'), dashboard.team);
api.get('/activity', can('activity.view'), dashboard.activity);
api.get('/notifications', team.notifications);
api.post('/notifications/read', team.readNotifications);
api.post('/notifications/:id/read', team.readNotifications);

// Users and roles
api.get('/users', internalOnly, users.list);
api.put('/users/me', validate(users.rules.profile), users.updateMe);
api.patch('/users/me/availability', internalOnly, validate(users.rules.availability), users.setAvailability);
api.post('/users', can('users.manage'), validate(users.rules.create), users.create);
api.post('/users/invite', can('users.manage'), validate(users.rules.invite), users.invite);
api.post('/users/:id/send-reset', can('users.manage'), users.sendReset);
api.put('/users/:id', can('users.manage'), validate(users.rules.update), users.update);
api.get('/roles', can('users.manage'), users.roles);
api.put('/roles/:id/permissions', can('roles.manage'), validate(users.rules.permissions), users.setPermissions);

// Projects
const p = '/projects/:projectId';
api.get('/projects', projects.list);
api.post('/projects', can('projects.create'), validate(projects.rules.create), projects.create);
api.get(p, project('client'), projects.get);
api.put(p, project('manage'), validate(projects.rules.update), projects.update);
api.delete(p, project('manage'), projects.remove);
api.patch(`${p}/status`, project('manage'), validate(projects.rules.status), projects.setStatus);
api.post(`${p}/submit`, project('manage'), projects.submit);
api.post(`${p}/decision`, can('projects.approve'), project('member'), validate(projects.rules.decision), projects.decide);
api.post(`${p}/members`, project('manage'), validate(projects.rules.member), projects.setMember);
api.delete(`${p}/members/:userId`, project('manage'), projects.removeMember);
api.get(`${p}/tasks`, project('member'), projects.tasks);
api.get(`${p}/activity`, project('lead'), projects.activity);
api.post(`${p}/milestones`, project('lead'), validate(projects.rules.milestone), projects.createMilestone);
api.put(`${p}/milestones/:id`, project('lead'), validate(projects.rules.milestone), projects.updateMilestone);
api.patch(`${p}/milestones/:id/status`, project('lead'), validate(projects.rules.milestoneStatus), projects.setMilestoneStatus);
api.delete(`${p}/milestones/:id`, project('lead'), projects.removeMilestone);
api.get(`${p}/budget`, can('budget.view'), project('member'), projects.budgetList);
api.post(`${p}/budget`, can('budget.view'), project('manage'), validate(projects.rules.budget), projects.createBudget);
api.put(`${p}/budget/:id`, can('budget.view'), project('manage'), validate(projects.rules.budget), projects.updateBudget);
api.delete(`${p}/budget/:id`, can('budget.view'), project('manage'), projects.removeBudget);
api.get(`${p}/risks`, project('member'), projects.riskList);
api.post(`${p}/risks`, project('lead'), validate(projects.rules.risk), projects.createRisk);
api.put(`${p}/risks/:id`, project('lead'), validate(projects.rules.risk), projects.updateRisk);
api.delete(`${p}/risks/:id`, project('lead'), projects.removeRisk);
api.get(`${p}/feedback`, project('client'), projects.feedbackList);
api.post(`${p}/feedback`, project('client'), validate(projects.rules.feedback), projects.createFeedback);
api.get(`${p}/messages`, project('member'), team.messages);
api.post(`${p}/messages`, project('member'), validate(team.rules.message), team.sendMessage);
api.get(`${p}/discussions`, project('member'), team.discussions);
api.post(`${p}/discussions`, project('member'), validate(team.rules.discussion), team.createDiscussion);
api.get(`${p}/discussions/:id/replies`, project('member'), team.replies);
api.post(`${p}/discussions/:id/replies`, project('member'), validate(team.rules.message), team.reply);
api.delete(`${p}/discussions/:id`, project('member'), team.removeDiscussion);
api.get(`${p}/documents`, project('client'), team.documents);
api.post(`${p}/documents`, project('member'), receiveFile, team.saveFile);

// Files
api.get('/files/:id', team.loadFile, team.downloadFile);
api.patch('/files/:id', team.loadFile, validate(team.rules.visibility), team.setFileVisibility);
api.delete('/files/:id', team.loadFile, team.deleteFile);

// Tasks
const t = '/tasks/:taskId';
api.get('/tasks', tasks.list);
api.get('/reviews', tasks.reviews);
api.get('/timer', tasks.currentTimer);
api.post('/timer/stop', tasks.stopTimer);
api.post('/tasks', validate(tasks.rules.create), tasks.create);
api.get(t, tasks.load, tasks.get);
api.put(t, tasks.load, tasks.workerOrLead, validate(tasks.rules.update), tasks.update);
const emailLimit = limit(10, 20, 'Too many emails. Try again in a few minutes.', (req) => `email-${req.user.user_id}`);
api.post(`${t}/email`, tasks.load, tasks.workerOrLead, validate(tasks.rules.email), emailLimit, tasks.emailTask);
api.post(`${t}/delay`, tasks.load, tasks.workerOrLead, validate(tasks.rules.delay), tasks.explainDelay);
api.post('/reminders/overdue', internalOnly, validate(tasks.rules.reminders), emailLimit, tasks.sendReminders);
api.delete(t, tasks.load, tasks.leadOnly, tasks.remove);
api.post(`${t}/move`, tasks.load, tasks.workerOrLead, validate(tasks.rules.move), tasks.move);
api.post(`${t}/review`, tasks.load, tasks.leadOnly, validate(tasks.rules.review), tasks.review);
api.post(`${t}/subtasks`, tasks.load, tasks.workerOrLead, validate(tasks.rules.subtask), tasks.addSubtask);
api.patch(`${t}/subtasks/:id`, tasks.load, tasks.workerOrLead, validate(tasks.rules.subtaskUpdate), tasks.updateSubtask);
api.delete(`${t}/subtasks/:id`, tasks.load, tasks.workerOrLead, tasks.removeSubtask);
api.post(`${t}/dependencies`, tasks.load, tasks.leadOnly, validate(tasks.rules.dependency), tasks.addDependency);
api.delete(`${t}/dependencies/:id`, tasks.load, tasks.leadOnly, tasks.removeDependency);
api.post(`${t}/comments`, tasks.load, validate(tasks.rules.comment), tasks.addComment);
api.delete(`${t}/comments/:id`, tasks.load, tasks.removeComment);
api.post(`${t}/attachments`, tasks.load, receiveFile, team.saveFile);
api.post(`${t}/time`, tasks.load, tasks.workerOrLead, validate(tasks.rules.time), tasks.addTime);
api.delete(`${t}/time/:id`, tasks.load, tasks.removeTime);
api.post(`${t}/timer`, tasks.load, tasks.workerOrLead, tasks.startTimer);

// Announcements and meetings
api.get('/announcements', team.announcements);
api.post('/announcements', internalOnly, validate(team.rules.announcement), team.createAnnouncement);
api.delete('/announcements/:id', internalOnly, team.removeAnnouncement);
api.get('/meetings', internalOnly, team.meetings);
api.post('/meetings', internalOnly, validate(team.rules.meeting), team.createMeeting);
api.put('/meetings/:id', team.loadMeeting, team.meetingEditor, validate(team.rules.meeting), team.updateMeeting);
api.put('/meetings/:id/notes', team.loadMeeting, validate(team.rules.notes), team.saveNotes);
api.post('/meetings/:id/email', team.loadMeeting, validate(team.rules.meetingEmail), emailLimit, team.emailMeeting);
api.delete('/meetings/:id', team.loadMeeting, team.meetingEditor, team.removeMeeting);

// Reports
api.get('/reports/saved', can('reports.view'), reports.saved);
api.get('/reports/saved/:id/pdf', can('reports.view'), reports.savedPdf);
api.delete('/reports/saved/:id', can('reports.view'), reports.remove);
api.get('/reports/:type', can('reports.view'), reports.get);

// Version 2: account ---------------------------------------------------------
const userLimit = limit(15, 20, 'Too many attempts. Wait 15 minutes, then try again.', (req) => `account-${req.user.user_id}`);
api.post('/account/resend-verification', limit(60, 5, 'Too many emails. Try again in an hour.', (req) => `verify-${req.user.user_id}`), auth.resendVerification);
api.get('/account/sessions', account.sessions);
api.delete('/account/sessions/:sessionId', account.endSession);
api.post('/account/two-factor/setup', userLimit, validate(account.rules.password), account.setupTwoFactor);
api.post('/account/two-factor/enable', userLimit, validate(account.rules.code), account.enableTwoFactor);
api.post('/account/two-factor/disable', userLimit, validate(account.rules.disable), account.disableTwoFactor);
api.get('/account/tokens', internalOnly, account.listTokens);
api.post('/account/tokens', internalOnly, validate(account.rules.token), account.createToken);
api.delete('/account/tokens/:id', account.removeToken);
api.get('/account/emails', account.emailSettings);
api.put('/account/emails', validate(account.rules.preferences), account.saveEmailSettings);
api.post('/account/calendar', internalOnly, account.calendarLink);
api.delete('/account/calendar', account.removeCalendarLink);
api.get('/emails', can('emails.manage'), account.emailLog);
api.post('/emails/test', can('emails.manage'), userLimit, validate(account.rules.testMail), account.testMail);
api.post('/emails/:id/retry', can('emails.manage'), account.retryMail);
api.get('/report-schedules', can('reports.view'), account.schedules);
api.post('/report-schedules', can('reports.view'), validate(account.rules.schedule), account.createSchedule);
api.delete('/report-schedules/:id', account.removeSchedule);

// Version 2: planning
api.get('/templates', can('projects.create'), plan.templates);
api.post('/templates/:id/projects', can('projects.create'), validate(plan.rules.fromTemplate), plan.useTemplate);
api.delete('/templates/:id', can('projects.create'), plan.removeTemplate);
api.post(`${p}/template`, can('projects.create'), project('manage'), validate(plan.rules.template), plan.saveTemplate);
api.get(`${p}/sprints`, project('member'), plan.sprints);
api.post(`${p}/sprints`, project('lead'), validate(plan.rules.sprint), plan.saveSprint);
api.put(`${p}/sprints/:id`, project('lead'), validate(plan.rules.sprint), plan.saveSprint);
api.delete(`${p}/sprints/:id`, project('lead'), plan.removeSprint);
api.post(`${p}/sprints/:id/tasks`, project('lead'), validate(plan.rules.assign), plan.assignTasks);
api.post(`${p}/sprints/:id/start`, project('lead'), plan.startSprint);
api.post(`${p}/sprints/:id/complete`, project('lead'), validate(plan.rules.complete), plan.completeSprint);
api.get(`${p}/schedule`, project('lead'), plan.schedule);
api.post(`${p}/baselines`, project('lead'), validate(plan.rules.baseline), plan.createBaseline);
api.delete(`${p}/baselines/:id`, project('lead'), plan.removeBaseline);
api.get(`${p}/changes`, project('member'), plan.changes);
api.post(`${p}/changes`, project('lead'), validate(plan.rules.change), plan.requestChange);
api.get('/changes', can('projects.approve'), plan.waitingChanges);
api.post('/changes/:id/decision', can('projects.approve'), validate(plan.rules.decision), plan.decideChange);
api.get('/goals', internalOnly, plan.goals);
api.post('/goals', can('goals.manage'), validate(plan.rules.goal), plan.createGoal);
api.put('/goals/:id', can('goals.manage'), validate(plan.rules.goal), plan.updateGoal);
api.delete('/goals/:id', can('goals.manage'), plan.removeGoal);
api.post('/goals/:id/key-results', can('goals.manage'), validate(plan.rules.keyResult), plan.createKeyResult);
api.put('/key-results/:id', can('goals.manage'), validate(plan.rules.keyResult), plan.updateKeyResult);
api.delete('/key-results/:id', can('goals.manage'), plan.removeKeyResult);

// Version 2: tasks and project settings
api.post('/tasks/bulk', internalOnly, validate(work.rules.bulk), work.bulk);
api.post(`${t}/shift`, tasks.load, tasks.leadOnly, validate(plan.rules.shift), plan.shift);
api.put(`${t}/fields/:id`, tasks.load, tasks.workerOrLead, validate(work.rules.fieldValue), work.setFieldValue);
api.post(`${t}/watch`, tasks.load, work.watch);
api.delete(`${t}/watch`, tasks.load, work.watch);
api.get(`${p}/settings`, project('lead'), work.settings);
api.put(`${p}/wip-limits`, project('lead'), validate(work.rules.wip), work.setWip);
api.post(`${p}/labels`, project('lead'), validate(work.rules.label), work.createLabel);
api.delete(`${p}/labels/:id`, project('lead'), work.removeLabel);
api.post(`${p}/fields`, project('lead'), validate(work.rules.field), work.createField);
api.delete(`${p}/fields/:id`, project('lead'), work.removeField);
api.get(`${p}/export.csv`, project('member'), work.exportCsv);
api.post(`${p}/import`, project('lead'), validate(work.rules.csv), work.importCsv);
api.post(`${p}/automations`, project('lead'), validate(work.rules.automation), work.createAutomation);
api.patch(`${p}/automations/:id`, project('lead'), validate(work.rules.active), work.toggleAutomation);
api.delete(`${p}/automations/:id`, project('lead'), work.removeAutomation);
api.post(`${p}/webhooks`, project('manage'), validate(work.rules.webhook), work.createWebhook);
api.post(`${p}/webhooks/:id/test`, project('manage'), work.testWebhook);
api.patch(`${p}/webhooks/:id`, project('manage'), validate(work.rules.active), work.toggleWebhook);
api.delete(`${p}/webhooks/:id`, project('manage'), work.removeWebhook);
api.post(`${p}/github`, project('manage'), work.githubSecret);

// Version 2: time, money and knowledge
api.get('/timesheets/week', internalOnly, time.myWeek);
api.post('/timesheets', internalOnly, validate(time.rules.week), time.submitWeek);
api.post('/timesheets/:id/decision', internalOnly, validate(time.rules.decision), time.decideTimesheet);
api.get('/time-approvals', internalOnly, time.waiting);
api.get('/leave', internalOnly, time.myLeave);
api.post('/leave', internalOnly, validate(time.rules.leave), time.requestLeave);
api.delete('/leave/:id', internalOnly, time.cancelLeave);
api.post('/leave/:id/decision', internalOnly, validate(time.rules.decision), time.decideLeave);
const money = (req, res, next) => (req.user.isClient ? next() : can('budget.view')(req, res, next));
api.get(`${p}/invoices`, money, project('client'), time.invoices);
api.post(`${p}/invoices`, can('budget.view'), project('manage'), validate(time.rules.invoice), time.createInvoice);
api.patch(`${p}/invoices/:id`, can('budget.view'), project('manage'), validate(time.rules.invoiceStatus), time.setInvoiceStatus);
api.delete(`${p}/invoices/:id`, can('budget.view'), project('manage'), time.removeInvoice);
api.get(`${p}/invoices/:id/pdf`, money, project('client'), time.downloadInvoice);
api.get(`${p}/wiki`, project('member'), knowledge.pages);
api.post(`${p}/wiki`, project('member'), validate(knowledge.rules.page), knowledge.savePage);
api.get(`${p}/wiki/:id`, project('member'), knowledge.getPage);
api.get(`${p}/wiki/:id/versions/:version`, project('member'), knowledge.getVersion);
api.put(`${p}/wiki/:id`, project('member'), validate(knowledge.rules.page), knowledge.savePage);
api.delete(`${p}/wiki/:id`, project('member'), knowledge.removePage);
api.get('/search', knowledge.search);
api.get('/calendar', internalOnly, knowledge.calendar);

// AI. Language model calls cost money, so each person has an hourly limit.
const llm = [can('ai.use'), limit(60, 60, 'You have reached the hourly limit for AI requests. Try again later.', (req) => `user-${req.user.user_id}`)];
const insight = can('ai.insights');
api.get('/ai/status', ai.status);
api.get('/ai/models', insight, ai.models);
api.get('/ai/portfolio', insight, ai.portfolio);
api.post('/ai/portfolio', insight, ai.portfolio);
api.get('/ai/workload', insight, ai.teamWorkload);
api.get('/ai/productivity', insight, ai.productivity);
api.get('/ai/priorities', can('ai.use'), ai.priorities);
api.get('/ai/projects/:projectId/analysis', insight, project('lead'), ai.latestAnalysis);
api.post('/ai/projects/:projectId/analysis', insight, project('lead'), ai.runAnalysis);
api.post('/ai/projects/:projectId/assignees', insight, project('lead'), validate(ai.rules.task), ai.recommendAssignees);
api.post('/ai/projects/:projectId/deadline', insight, project('lead'), validate(ai.rules.task), ai.recommendDeadline);
api.get('/ai/projects/:projectId/resources', insight, project('lead'), ai.optimise);
api.post('/ai/projects/:projectId/summary', ...llm, project('member'), ai.projectSummary);
api.post('/ai/projects/:projectId/report', ...llm, can('reports.view'), project('lead'), ai.writeReport);
api.post('/ai/meetings/:id/summary', ...llm, team.loadMeeting, validate(ai.rules.notes), ai.meetingSummary);
api.post('/ai/parse-task', ...llm, internalOnly, validate(ai.rules.parse), ai.parseTask);
api.post('/ai/projects/:projectId/sprints/:id/plan', insight, project('lead'), ai.planSprint);
api.post('/ai/projects/:projectId/what-if', insight, project('lead'), validate(ai.rules.whatIf), ai.whatIf);
api.post('/ai/projects/:projectId/ask', ...llm, project('member'), validate(ai.rules.question), ai.askWiki);
api.post('/ai/tasks/:taskId/breakdown', ...llm, tasks.load, tasks.workerOrLead, ai.breakdown);
api.post('/ai/chat', ...llm, internalOnly, validate(ai.rules.chat), ai.chat);

module.exports = api;
