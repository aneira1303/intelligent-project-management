/**
 * Sequelize models. database/schema.sql is the source of truth for the tables;
 * the models describe the columns the application reads and writes.
 */
const { DataTypes: T } = require('sequelize');
const { sequelize, query } = require('../config/database');

const id = { type: T.INTEGER, autoIncrement: true, primaryKey: true };
const int = T.INTEGER;
const str = T.STRING;
const text = T.TEXT;
const money = T.DECIMAL(12, 2);
const hours = T.DECIMAL(8, 2);
const bool = T.BOOLEAN;
const date = T.DATE;
const day = T.DATEONLY;
const created_at = { type: T.DATE, defaultValue: T.NOW };

// Sequelize edits the column objects it is given, so each model gets its own copies.
const copy = (column) => (Object.getPrototypeOf(column) === Object.prototype ? { ...column } : column);
const model = (name, table, columns) => sequelize.define(
  name, Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, copy(column)])), { tableName: table });

const Role = model('Role', 'roles', { role_id: id, role_name: str, description: str });
const Permission = model('Permission', 'permissions', { permission_id: id, permission_key: str, description: str });
const RolePermission = model('RolePermission', 'role_permissions', {
  role_id: { type: int, primaryKey: true }, permission_id: { type: int, primaryKey: true },
});
const User = model('User', 'users', {
  user_id: id, full_name: str, email: str, password_hash: str, role_id: int, job_title: str, phone: str,
  skills: text, experience_years: T.DECIMAL(4, 1), weekly_capacity_hours: T.DECIMAL(5, 2),
  availability_status: str, portrait: str, email_notifications: bool, is_active: bool, token_version: int,
  reset_token_hash: str, reset_token_expires: date, last_login_at: date, email_verified: bool, email_preferences: T.JSON, daily_digest: bool, totp_secret: str, totp_enabled: bool,
  totp_last_step: T.BIGINT, reset_code_hash: str, reset_attempts: int, reset_sent_at: date, calendar_token_hash: str, created_at,
});
const Project = model('Project', 'projects', {
  project_id: id, project_name: str, description: text, objectives: text, category: str, start_date: day,
  end_date: day, budget: money, priority: str, status: str, approval_status: str, approval_note: str,
  approved_by: int, approved_at: date, completed_at: date, manager_id: int, client_id: int, wip_limits: T.JSON, color: str,
  billing_rate: T.DECIMAL(10, 2), github_secret: str, created_at,
});
const ProjectMember = model('ProjectMember', 'project_members', {
  member_id: id, project_id: int, user_id: int, project_role: str, joined_at: created_at,
});
const Milestone = model('Milestone', 'milestones', {
  milestone_id: id, project_id: int, title: str, description: text, due_date: day, status: str,
  completed_at: date, created_at,
});
const Task = model('Task', 'tasks', {
  task_id: id, project_id: int, milestone_id: int, task_title: str, description: text, required_skills: str,
  priority: str, status: str, start_date: day, due_date: day, estimated_hours: hours, actual_hours: hours,
  board_position: int, review_status: str, review_note: str, reviewed_by: int, recurrence: str,
  recurrence_end: day, recurrence_source_id: int, created_by: int, completed_at: date, sprint_id: int, created_at,
});
const Subtask = model('Subtask', 'subtasks', { subtask_id: id, task_id: int, title: str, is_done: bool, created_at });
const TaskAssignment = model('TaskAssignment', 'task_assignments', {
  assignment_id: id, task_id: int, user_id: int, assigned_at: created_at,
});
const TaskDependency = model('TaskDependency', 'task_dependencies', {
  dependency_id: id, task_id: int, depends_on_task_id: int, created_at,
});
const Comment = model('Comment', 'comments', { comment_id: id, task_id: int, user_id: int, body: text, created_at });
const Attachment = model('Attachment', 'attachments', {
  attachment_id: id, project_id: int, task_id: int, uploaded_by: int, original_name: str, stored_name: str,
  mime_type: str, size_bytes: int, client_visible: bool, created_at,
});
const Notification = model('Notification', 'notifications', {
  notification_id: id, user_id: int, type: str, title: str, body: str, link: str,
  is_read: { type: bool, defaultValue: false }, created_at,
});
const TimeLog = model('TimeLog', 'time_logs', {
  time_log_id: id, task_id: int, user_id: int, log_date: day, hours: T.DECIMAL(6, 2), note: str,
  started_at: date, ended_at: date, invoice_id: int, created_at,
});
const Meeting = model('Meeting', 'meetings', {
  meeting_id: id, project_id: int, organizer_id: int, title: str, agenda: text, start_time: date,
  end_time: date, location: str, notes: text, summary: T.JSON, reminder_sent: bool, created_at,
});
const MeetingParticipant = model('MeetingParticipant', 'meeting_participants', {
  meeting_id: { type: int, primaryKey: true }, user_id: { type: int, primaryKey: true },
});
const Message = model('Message', 'messages', { message_id: id, project_id: int, user_id: int, body: text, created_at });
const Discussion = model('Discussion', 'discussions', {
  discussion_id: id, project_id: int, user_id: int, title: str, body: text, created_at,
});
const DiscussionReply = model('DiscussionReply', 'discussion_replies', {
  reply_id: id, discussion_id: int, user_id: int, body: text, created_at,
});
const Announcement = model('Announcement', 'announcements', {
  announcement_id: id, project_id: int, user_id: int, title: str, body: text, client_visible: bool, created_at,
});
const ProjectBudget = model('ProjectBudget', 'project_budgets', {
  budget_id: id, project_id: int, category: str, allocated_amount: money, spent_amount: money, note: str, created_at,
});
const ProjectRisk = model('ProjectRisk', 'project_risks', {
  risk_id: id, project_id: int, title: str, description: text, level: str, mitigation: text, source: str,
  status: str, created_by: int, created_at,
});
const ProjectFeedback = model('ProjectFeedback', 'project_feedback', {
  feedback_id: id, project_id: int, user_id: int, rating: int, message: text, created_at,
});
const AiPrediction = model('AiPrediction', 'ai_predictions', {
  prediction_id: id, project_id: int, prediction_type: str, prediction_value: T.JSON,
  confidence_score: T.DECIMAL(5, 2), generated_at: created_at,
});
const ActivityLog = model('ActivityLog', 'activity_logs', {
  activity_id: id, user_id: int, project_id: int, action: str, details: str, ip_address: str, created_at,
});
const Report = model('Report', 'reports', {
  report_id: id, project_id: int, generated_by: int, report_type: str, title: str, content: T.JSON, created_at,
});

// Version 2 ---------------------------------------------------------------
const json = T.JSON;
const key = (type = int) => ({ type, primaryKey: true });
const UserSession = model('UserSession', 'user_sessions', { session_id: key(str), user_id: int, user_agent: str, ip_address: str, created_at, last_seen_at: date, revoked_at: date });
const UserToken = model('UserToken', 'user_tokens', { token_id: id, user_id: int, purpose: str, token_hash: str, expires_at: date });
const ApiToken = model('ApiToken', 'api_tokens', { api_token_id: id, user_id: int, name: str, token_hash: str, read_only: bool, expires_at: date, last_used_at: date, created_at });
const Email = model('Email', 'email_queue', {
  email_id: id, user_id: int, to_email: str, category: str, subject: str, text_body: text, html_body: text, attachment_name: str,
  attachment_data: T.BLOB('long'), status: str, attempts: int, last_error: str, next_attempt_at: date, expires_at: date, sent_at: date, created_at,
});
const Sprint = model('Sprint', 'sprints', { sprint_id: id, project_id: int, name: str, goal: str, start_date: day, end_date: day, status: str, committed_hours: hours, completed_hours: hours, completed_at: date });
const Label = model('Label', 'labels', { label_id: id, project_id: int, name: str, color: str });
const TaskLabel = model('TaskLabel', 'task_labels', { task_id: key(), label_id: key() });
const TaskWatcher = model('TaskWatcher', 'task_watchers', { task_id: key(), user_id: key() });
const CustomField = model('CustomField', 'custom_fields', { field_id: id, project_id: int, name: str, field_type: str, options: json });
const CustomFieldValue = model('CustomFieldValue', 'custom_field_values', { task_id: key(), field_id: key(), value: str });
const TaskHistory = model('TaskHistory', 'task_history', { history_id: id, task_id: int, user_id: int, source: str, field: str, old_value: str, new_value: str, created_at });
const Commit = model('Commit', 'commits', { commit_id: id, task_id: int, sha: str, message: str, author: str, url: str, committed_at: date });
const Baseline = model('Baseline', 'project_baselines', { baseline_id: id, project_id: int, name: str, snapshot: json, created_by: int, created_at });
const ProjectTemplate = model('ProjectTemplate', 'project_templates', { template_id: id, name: str, content: json, created_by: int, created_at });
const Goal = model('Goal', 'goals', { goal_id: id, title: str, description: str, owner_id: int, due_date: day, created_at });
const KeyResult = model('KeyResult', 'key_results', { key_result_id: id, goal_id: int, title: str, project_id: int, unit: str, start_value: T.DECIMAL(14, 2), target_value: T.DECIMAL(14, 2), current_value: T.DECIMAL(14, 2) });
const ChangeRequest = model('ChangeRequest', 'change_requests', { change_id: id, project_id: int, title: str, reason: text, new_end_date: day, budget_change: money, status: str, requested_by: int, decided_by: int, decision_note: str, decided_at: date, created_at });
const Timesheet = model('Timesheet', 'timesheets', { timesheet_id: id, user_id: int, week_start: day, status: str, total_hours: T.DECIMAL(7, 2), decided_by: int, decision_note: str, submitted_at: date });
const LeaveRequest = model('LeaveRequest', 'leave_requests', { leave_id: id, user_id: int, start_date: day, end_date: day, note: str, status: str, decided_by: int, decision_note: str, created_at });
const Invoice = model('Invoice', 'invoices', { invoice_id: id, project_id: int, invoice_number: str, from_date: day, to_date: day, due_date: day, items: json, subtotal: money, tax_percent: T.DECIMAL(5, 2), total: money, status: str, created_by: int, created_at });
const WikiPage = model('WikiPage', 'wiki_pages', { page_id: id, project_id: int, title: str, body: text, version: int, updated_by: int, updated_at: date });
const WikiVersion = model('WikiVersion', 'wiki_versions', { page_id: key(), version: key(), title: str, body: text, updated_by: int, updated_at: date });
const Automation = model('Automation', 'automations', { automation_id: id, project_id: int, name: str, trigger_event: str, condition_priority: str, action: str, action_value: str, is_active: bool, run_count: int, last_run_at: date });
const Webhook = model('Webhook', 'webhooks', { webhook_id: id, project_id: int, name: str, url: str, format: str, secret: str, events: json, is_active: bool, last_result: str, last_sent_at: date });
const ReportSchedule = model('ReportSchedule', 'report_schedules', { schedule_id: id, user_id: int, report_type: str, project_id: int, frequency: str, last_sent_on: day });

User.belongsTo(Role, { foreignKey: 'role_id', as: 'role' });

module.exports = {
  sequelize, query, Role, Permission, RolePermission, User, Project, ProjectMember, Milestone, Task, Subtask,
  TaskAssignment, TaskDependency, Comment, Attachment, Notification, TimeLog, Meeting, MeetingParticipant,
  Message, Discussion, DiscussionReply, Announcement, ProjectBudget, ProjectRisk, ProjectFeedback,
  AiPrediction, ActivityLog, Report, UserSession, UserToken, ApiToken, Email, Sprint, Label, TaskLabel, TaskWatcher, CustomField,
  CustomFieldValue, TaskHistory, Commit, Baseline, ProjectTemplate, Goal, KeyResult, ChangeRequest, Timesheet, LeaveRequest, Invoice,
  WikiPage, WikiVersion, Automation, Webhook, ReportSchedule,
};
