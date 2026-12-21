# Database design

Database: `intelligent_project_management`, MySQL 8. The full definition is in `database/schema.sql`.

Tables 1 to 21 come from Chapter 5 of the project document. Tables 28 to 52 belong to version 2 and are defined in `database/upgrade-2.sql`. Tables 22 to 27 were added, because role permissions, meeting guests, discussions, announcements and client feedback had no table.

| No. | Table | Holds | Columns |
|---|---|---|---|
| 1 | `users` | People and their login | user_id, full_name, email, password_hash, role_id, job_title, phone, skills, experience_years, weekly_capacity_hours, availability_status, email_notifications, is_active, token_version, reset_token_hash, reset_token_expires, last_login_at, created_at, portrait, email_verified, email_preferences, daily_digest, totp_secret, totp_enabled, totp_last_step, reset_code_hash, reset_attempts, reset_sent_at, calendar_token_hash |
| 2 | `roles` | Roles | role_id, role_name, description |
| 3 | `permissions` | Things a role can be allowed to do | permission_id, permission_key, description |
| 4 | `projects` | Projects | project_id, project_name, description, objectives, category, start_date, end_date, budget, priority, status, approval_status, approval_note, approved_by, approved_at, completed_at, manager_id, client_id, created_at, color, wip_limits, billing_rate, github_secret |
| 5 | `project_members` | Who is in a project, and as what | member_id, project_id, user_id, project_role, joined_at |
| 6 | `tasks` | Tasks | task_id, project_id, milestone_id, task_title, description, required_skills, priority, status, start_date, due_date, estimated_hours, actual_hours, board_position, review_status, review_note, reviewed_by, recurrence, recurrence_end, recurrence_source_id, created_by, completed_at, created_at, sprint_id |
| 7 | `subtasks` | Checklist items of a task | subtask_id, task_id, title, is_done, created_at |
| 8 | `task_assignments` | Who works on a task | assignment_id, task_id, user_id, assigned_at |
| 9 | `task_dependencies` | Which task waits for which | dependency_id, task_id, depends_on_task_id, created_at |
| 10 | `milestones` | Milestones | milestone_id, project_id, title, description, due_date, status, completed_at, created_at |
| 11 | `comments` | Comments on tasks | comment_id, task_id, user_id, body, created_at |
| 12 | `attachments` | Task files and shared documents | attachment_id, project_id, task_id, uploaded_by, original_name, stored_name, mime_type, size_bytes, client_visible, created_at |
| 13 | `notifications` | Notifications for each person | notification_id, user_id, type, title, body, link, is_read, created_at |
| 14 | `time_logs` | Logged hours and timers | time_log_id, task_id, user_id, log_date, hours, note, started_at, ended_at, created_at, invoice_id |
| 15 | `meetings` | Meetings, notes and summaries | meeting_id, project_id, organizer_id, title, agenda, start_time, end_time, location, notes, summary, reminder_sent, created_at |
| 16 | `messages` | Project chat | message_id, project_id, user_id, body, created_at |
| 17 | `project_budgets` | Budget categories | budget_id, project_id, category, allocated_amount, spent_amount, note, created_at |
| 18 | `project_risks` | Risk list | risk_id, project_id, title, description, level, mitigation, source, status, created_by, created_at |
| 19 | `ai_predictions` | Saved AI results | prediction_id, project_id, prediction_type, prediction_value, confidence_score, generated_at |
| 20 | `activity_logs` | Audit log | activity_id, user_id, project_id, action, details, ip_address, created_at |
| 21 | `reports` | Saved AI status reports | report_id, project_id, generated_by, report_type, title, content, created_at |
| 22 | `role_permissions` | Permissions of each role | role_id, permission_id |
| 23 | `meeting_participants` | Who is invited | meeting_id, user_id |
| 24 | `discussions` | Forum topics | discussion_id, project_id, user_id, title, body, created_at |
| 25 | `discussion_replies` | Forum replies | reply_id, discussion_id, user_id, body, created_at |
| 26 | `announcements` | Announcements and client updates | announcement_id, project_id, user_id, title, body, client_visible, created_at |
| 27 | `project_feedback` | Feedback from clients | feedback_id, project_id, user_id, rating, message, created_at |
| 28 | `user_sessions` | Logged-in devices | session_id, user_id, user_agent, ip_address, created_at, last_seen_at, revoked_at |
| 29 | `user_tokens` | Confirmation links, invitations and recovery codes, as hashes | token_id, user_id, purpose, token_hash, expires_at |
| 30 | `api_tokens` | Personal API tokens, as hashes | api_token_id, user_id, name, token_hash, read_only, expires_at, last_used_at, created_at |
| 31 | `email_queue` | Emails waiting, sent or failed | email_id, user_id, to_email, category, subject, text_body, html_body, attachment_name, attachment_data, status, attempts, last_error, next_attempt_at, expires_at, sent_at, created_at |
| 32 | `sprints` | Sprints | sprint_id, project_id, name, goal, start_date, end_date, status, committed_hours, completed_hours, completed_at |
| 33 | `labels` | Labels of a project | label_id, project_id, name, color |
| 34 | `task_labels` | Labels on a task | task_id, label_id |
| 35 | `task_watchers` | Who watches a task | task_id, user_id |
| 36 | `custom_fields` | Extra fields of a project | field_id, project_id, name, field_type, options |
| 37 | `custom_field_values` | Their values on tasks | task_id, field_id, value |
| 38 | `task_history` | Every change to a task | history_id, task_id, user_id, source, field, old_value, new_value, created_at |
| 39 | `commits` | Linked GitHub commits | commit_id, task_id, sha, message, author, url, committed_at |
| 40 | `project_baselines` | Saved plans | baseline_id, project_id, name, snapshot, created_by, created_at |
| 41 | `project_templates` | Templates | template_id, name, content, created_by, created_at |
| 42 | `goals` | Goals | goal_id, title, description, owner_id, due_date, created_at |
| 43 | `key_results` | Key results of a goal | key_result_id, goal_id, title, project_id, unit, start_value, target_value, current_value |
| 44 | `change_requests` | Requests to change date or budget | change_id, project_id, title, reason, new_end_date, budget_change, status, requested_by, decided_by, decision_note, decided_at, created_at |
| 45 | `timesheets` | Submitted weeks | timesheet_id, user_id, week_start, status, total_hours, decided_by, decision_note, submitted_at |
| 46 | `leave_requests` | Leave | leave_id, user_id, start_date, end_date, note, status, decided_by, decision_note, created_at |
| 47 | `invoices` | Client invoices | invoice_id, project_id, invoice_number, from_date, to_date, due_date, items, subtotal, tax_percent, total, status, created_by, created_at |
| 48 | `wiki_pages` | Latest version of each wiki page | page_id, project_id, title, body, version, updated_by, updated_at |
| 49 | `wiki_versions` | All versions | page_id, version, title, body, updated_by, updated_at |
| 50 | `automations` | Automation rules | automation_id, project_id, name, trigger_event, condition_priority, action, action_value, is_active, run_count, last_run_at |
| 51 | `webhooks` | Connections to Slack, Teams and others | webhook_id, project_id, name, url, format, secret, events, is_active, last_result, last_sent_at |
| 52 | `report_schedules` | Reports sent by email | schedule_id, user_id, report_type, project_id, frequency, last_sent_on |

## Relationships

```mermaid
erDiagram
  custom_fields ||--o{ custom_field_values : field_id
  discussions ||--o{ discussion_replies : discussion_id
  goals ||--o{ key_results : goal_id
  invoices ||--o{ time_logs : invoice_id
  labels ||--o{ task_labels : label_id
  meetings ||--o{ meeting_participants : meeting_id
  milestones ||--o{ tasks : milestone_id
  permissions ||--o{ role_permissions : permission_id
  projects ||--o{ activity_logs : project_id
  projects ||--o{ ai_predictions : project_id
  projects ||--o{ announcements : project_id
  projects ||--o{ attachments : project_id
  projects ||--o{ automations : project_id
  projects ||--o{ change_requests : project_id
  projects ||--o{ custom_fields : project_id
  projects ||--o{ discussions : project_id
  projects ||--o{ invoices : project_id
  projects ||--o{ key_results : project_id
  projects ||--o{ labels : project_id
  projects ||--o{ meetings : project_id
  projects ||--o{ messages : project_id
  projects ||--o{ milestones : project_id
  projects ||--o{ project_baselines : project_id
  projects ||--o{ project_budgets : project_id
  projects ||--o{ project_feedback : project_id
  projects ||--o{ project_members : project_id
  projects ||--o{ project_risks : project_id
  projects ||--o{ report_schedules : project_id
  projects ||--o{ reports : project_id
  projects ||--o{ sprints : project_id
  projects ||--o{ tasks : project_id
  projects ||--o{ webhooks : project_id
  projects ||--o{ wiki_pages : project_id
  roles ||--o{ role_permissions : role_id
  roles ||--o{ users : role_id
  sprints ||--o{ tasks : sprint_id
  tasks ||--o{ attachments : task_id
  tasks ||--o{ comments : task_id
  tasks ||--o{ commits : task_id
  tasks ||--o{ custom_field_values : task_id
  tasks ||--o{ subtasks : task_id
  tasks ||--o{ task_assignments : task_id
  tasks ||--o{ task_dependencies : depends_on_task_id
  tasks ||--o{ task_dependencies : task_id
  tasks ||--o{ task_history : task_id
  tasks ||--o{ task_labels : task_id
  tasks ||--o{ task_watchers : task_id
  tasks ||--o{ tasks : recurrence_source_id
  tasks ||--o{ time_logs : task_id
  users ||--o{ activity_logs : user_id
  users ||--o{ announcements : user_id
  users ||--o{ api_tokens : user_id
  users ||--o{ attachments : uploaded_by
  users ||--o{ change_requests : decided_by
  users ||--o{ change_requests : requested_by
  users ||--o{ comments : user_id
  users ||--o{ discussion_replies : user_id
  users ||--o{ discussions : user_id
  users ||--o{ email_queue : user_id
  users ||--o{ goals : owner_id
  users ||--o{ invoices : created_by
  users ||--o{ leave_requests : decided_by
  users ||--o{ leave_requests : user_id
  users ||--o{ meeting_participants : user_id
  users ||--o{ meetings : organizer_id
  users ||--o{ messages : user_id
  users ||--o{ notifications : user_id
  users ||--o{ project_baselines : created_by
  users ||--o{ project_feedback : user_id
  users ||--o{ project_members : user_id
  users ||--o{ project_risks : created_by
  users ||--o{ project_templates : created_by
  users ||--o{ projects : approved_by
  users ||--o{ projects : client_id
  users ||--o{ projects : manager_id
  users ||--o{ report_schedules : user_id
  users ||--o{ reports : generated_by
  users ||--o{ task_assignments : user_id
  users ||--o{ task_history : user_id
  users ||--o{ task_watchers : user_id
  users ||--o{ tasks : created_by
  users ||--o{ tasks : reviewed_by
  users ||--o{ time_logs : user_id
  users ||--o{ timesheets : decided_by
  users ||--o{ timesheets : user_id
  users ||--o{ user_sessions : user_id
  users ||--o{ user_tokens : user_id
  users ||--o{ wiki_pages : updated_by
  users ||--o{ wiki_versions : updated_by
  wiki_pages ||--o{ wiki_versions : page_id
```

## Choices worth explaining

- **`tasks.actual_hours`** repeats the total of `time_logs`, so lists do not add it up each time. The backend updates both together.
- **Progress is not stored.** It is the share of completed tasks, so it cannot become wrong.
- **Loops between tasks** are found with a recursive query before a dependency is saved.
- **`tasks.recurrence_source_id` is unique**, so completing a recurring task twice cannot create two copies.
- **Times are stored in UTC** and shown in the time zone of the browser. "Today" follows `APP_TIMEZONE`.
- **Deleting a project** deletes its tasks, files and messages. The activity log keeps its lines.
- **Email text is deleted after sending**, because it can hold reset codes.
- **Logged hours point to their invoice**, so the same hours cannot be billed twice.
- **Wiki pages have a version number.** Saving works only with the latest one, so two people cannot overwrite each other.
