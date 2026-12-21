-- Version 2: tables and columns for features 63 to 102, the email queue and password reset codes.
-- Safe to run more than once, and keeps existing data. Run with `npm run db:upgrade` in backend/.
-- Keep one change per statement, because the upgrade script skips changes that are already there.
USE intelligent_project_management;

-- Looks: the color of a project and the portrait a person chose
ALTER TABLE projects ADD COLUMN color CHAR(7);
ALTER TABLE users ADD COLUMN portrait VARCHAR(4);
-- Portraits for the demo accounts
UPDATE users SET portrait = CASE email WHEN 'admin@example.com' THEN 'p5' WHEN 'arjun@example.com' THEN 'p2' WHEN 'kavita@example.com' THEN 'p1' WHEN 'priya@example.com' THEN 'p8' WHEN 'imran@example.com' THEN 'p6' WHEN 'rahul@example.com' THEN 'p4'
  WHEN 'sneha@example.com' THEN 'p3' WHEN 'vikram@example.com' THEN 'p9' WHEN 'ananya@example.com' THEN 'p7' WHEN 'farhan@example.com' THEN 'p10' WHEN 'divya@example.com' THEN 'p11' WHEN 'rohan@example.com' THEN 'p12' END
  WHERE portrait IS NULL AND email LIKE '%@example.com';

-- Accounts and security
ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN email_preferences JSON;
ALTER TABLE users ADD COLUMN daily_digest BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN totp_secret VARCHAR(255) COMMENT 'Encrypted';
ALTER TABLE users ADD COLUMN totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN totp_last_step BIGINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN reset_code_hash CHAR(64);
ALTER TABLE users ADD COLUMN reset_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN reset_sent_at DATETIME;
ALTER TABLE users ADD COLUMN calendar_token_hash CHAR(64);

CREATE TABLE user_sessions (
  session_id CHAR(36) PRIMARY KEY,
  user_id INT NOT NULL,
  user_agent VARCHAR(255),
  ip_address VARCHAR(45),
  created_at DATETIME NOT NULL,
  last_seen_at DATETIME NOT NULL,
  revoked_at DATETIME,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE user_tokens (
  token_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  purpose VARCHAR(20) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CHECK (purpose IN ('verify','invite','recovery'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE api_tokens (
  api_token_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  read_only BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at DATETIME NOT NULL,
  last_used_at DATETIME,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE email_queue (
  email_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT,
  to_email VARCHAR(150) NOT NULL,
  category VARCHAR(30) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  text_body MEDIUMTEXT COMMENT 'Removed after sending, because it can hold reset codes',
  html_body MEDIUMTEXT,
  attachment_name VARCHAR(150),
  attachment_data LONGBLOB,
  status VARCHAR(20) NOT NULL DEFAULT 'Queued',
  attempts INT NOT NULL DEFAULT 0,
  last_error VARCHAR(500),
  next_attempt_at DATETIME NOT NULL,
  expires_at DATETIME,
  sent_at DATETIME,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL,
  CHECK (status IN ('Queued','Sending','Sent','Printed','Failed','Expired')),
  INDEX idx_email_queue (status, next_attempt_at)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

-- Sprints and richer tasks
CREATE TABLE sprints (
  sprint_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  goal VARCHAR(500),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Planned',
  committed_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
  completed_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
  completed_at DATETIME,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  CHECK (status IN ('Planned','Active','Completed'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

ALTER TABLE tasks ADD COLUMN sprint_id INT;
ALTER TABLE tasks ADD CONSTRAINT fk_tasks_sprint FOREIGN KEY (sprint_id) REFERENCES sprints(sprint_id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN wip_limits JSON;
ALTER TABLE projects ADD COLUMN billing_rate DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN github_secret VARCHAR(255) COMMENT 'Encrypted';

CREATE TABLE labels (
  label_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(40) NOT NULL,
  color CHAR(7) NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  UNIQUE (project_id, name)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE task_labels (
  task_id INT NOT NULL,
  label_id INT NOT NULL,
  PRIMARY KEY (task_id, label_id),
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (label_id) REFERENCES labels(label_id) ON DELETE CASCADE
);

CREATE TABLE task_watchers (
  task_id INT NOT NULL,
  user_id INT NOT NULL,
  PRIMARY KEY (task_id, user_id),
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE custom_fields (
  field_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(60) NOT NULL,
  field_type VARCHAR(20) NOT NULL,
  options JSON,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  UNIQUE (project_id, name),
  CHECK (field_type IN ('Text','Number','Date','Choice'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE custom_field_values (
  task_id INT NOT NULL,
  field_id INT NOT NULL,
  value VARCHAR(500) NOT NULL,
  PRIMARY KEY (task_id, field_id),
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (field_id) REFERENCES custom_fields(field_id) ON DELETE CASCADE
);

CREATE TABLE task_history (
  history_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  user_id INT,
  source VARCHAR(20) NOT NULL DEFAULT 'Person',
  field VARCHAR(40) NOT NULL,
  old_value VARCHAR(500),
  new_value VARCHAR(500),
  created_at DATETIME NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE commits (
  commit_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  sha CHAR(40) NOT NULL,
  message VARCHAR(300) NOT NULL,
  author VARCHAR(150),
  url VARCHAR(500),
  committed_at DATETIME,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  UNIQUE (task_id, sha)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

-- Planning
CREATE TABLE project_baselines (
  baseline_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  snapshot JSON NOT NULL,
  created_by INT,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE project_templates (
  template_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL UNIQUE,
  content JSON NOT NULL,
  created_by INT,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE goals (
  goal_id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description VARCHAR(1000),
  owner_id INT,
  due_date DATE,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE key_results (
  key_result_id INT AUTO_INCREMENT PRIMARY KEY,
  goal_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  project_id INT COMMENT 'When set, progress follows the project',
  unit VARCHAR(20),
  start_value DECIMAL(14,2) NOT NULL DEFAULT 0,
  target_value DECIMAL(14,2) NOT NULL DEFAULT 100,
  current_value DECIMAL(14,2) NOT NULL DEFAULT 0,
  FOREIGN KEY (goal_id) REFERENCES goals(goal_id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE change_requests (
  change_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  reason TEXT NOT NULL,
  new_end_date DATE,
  budget_change DECIMAL(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  requested_by INT,
  decided_by INT,
  decision_note VARCHAR(500),
  decided_at DATETIME,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (requested_by) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (decided_by) REFERENCES users(user_id) ON DELETE SET NULL,
  CHECK (status IN ('Pending','Approved','Rejected'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

-- Time and money
CREATE TABLE timesheets (
  timesheet_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  week_start DATE NOT NULL COMMENT 'A Monday',
  status VARCHAR(20) NOT NULL DEFAULT 'Submitted',
  total_hours DECIMAL(7,2) NOT NULL,
  decided_by INT,
  decision_note VARCHAR(500),
  submitted_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (decided_by) REFERENCES users(user_id) ON DELETE SET NULL,
  UNIQUE (user_id, week_start),
  CHECK (status IN ('Submitted','Approved','Returned'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE leave_requests (
  leave_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  note VARCHAR(300),
  status VARCHAR(20) NOT NULL DEFAULT 'Pending',
  decided_by INT,
  decision_note VARCHAR(500),
  created_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (decided_by) REFERENCES users(user_id) ON DELETE SET NULL,
  CHECK (status IN ('Pending','Approved','Rejected','Cancelled')),
  CHECK (end_date >= start_date)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE invoices (
  invoice_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  invoice_number VARCHAR(30) NOT NULL UNIQUE,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  due_date DATE NOT NULL,
  items JSON NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  tax_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  total DECIMAL(12,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Draft',
  created_by INT,
  created_at DATETIME NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL,
  CHECK (status IN ('Draft','Sent','Paid'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

ALTER TABLE time_logs ADD COLUMN invoice_id INT;
ALTER TABLE time_logs ADD CONSTRAINT fk_time_logs_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(invoice_id) ON DELETE SET NULL;

-- Knowledge and automation
CREATE TABLE wiki_pages (
  page_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  version INT NOT NULL DEFAULT 1,
  updated_by INT,
  updated_at DATETIME NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(user_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE wiki_versions (
  page_id INT NOT NULL,
  version INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  updated_by INT,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (page_id, version),
  FOREIGN KEY (page_id) REFERENCES wiki_pages(page_id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by) REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE TABLE automations (
  automation_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  trigger_event VARCHAR(30) NOT NULL,
  condition_priority VARCHAR(30),
  action VARCHAR(30) NOT NULL,
  action_value VARCHAR(500) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  run_count INT NOT NULL DEFAULT 0,
  last_run_at DATETIME,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  CHECK (trigger_event IN ('task.created','task.in_review','task.completed','task.overdue')),
  CHECK (action IN ('set_priority','add_label','assign','comment','notify_manager'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE webhooks (
  webhook_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  url VARCHAR(700) NOT NULL COMMENT 'Encrypted, because chat webhook addresses act like passwords',
  format VARCHAR(20) NOT NULL,
  secret VARCHAR(255) NOT NULL COMMENT 'Encrypted',
  events JSON NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_result VARCHAR(300),
  last_sent_at DATETIME,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  CHECK (format IN ('Slack','Teams','Discord','JSON'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE report_schedules (
  schedule_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  report_type VARCHAR(30) NOT NULL,
  project_id INT,
  frequency VARCHAR(20) NOT NULL,
  last_sent_on DATE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  CHECK (frequency IN ('Daily','Weekly','Monthly'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

INSERT IGNORE INTO permissions (permission_key, description) VALUES
 ('goals.manage','Create and edit goals'),
 ('emails.manage','See the email log and send test emails');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM roles r JOIN permissions p
 WHERE (r.role_name = 'Administrator' AND p.permission_key IN ('goals.manage','emails.manage'))
    OR (r.role_name = 'Project Manager' AND p.permission_key = 'goals.manage');
