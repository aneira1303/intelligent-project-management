-- Intelligent Project Management Platform: MySQL 8 schema.
-- Run by `npm run db:setup` in backend/, or import it yourself in MySQL Workbench.
-- The /*T! ... */ notes are read by TiDB Cloud only. MySQL skips them.
-- Tables 1-21 are those listed in Chapter 5 of the project document.
-- Tables 22-27 support features from Chapter 3 that had no table of their own.

CREATE DATABASE IF NOT EXISTS intelligent_project_management
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE intelligent_project_management;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS project_feedback, announcements, discussion_replies, discussions,
  meeting_participants, role_permissions, reports, activity_logs, ai_predictions,
  project_risks, project_budgets, messages, meetings, time_logs, notifications,
  attachments, comments, task_dependencies, task_assignments, subtasks, tasks,
  milestones, project_members, projects, users, permissions, roles;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE roles (
  role_id INT AUTO_INCREMENT PRIMARY KEY,
  role_name VARCHAR(50) NOT NULL UNIQUE,
  description VARCHAR(255)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE permissions (
  permission_id INT AUTO_INCREMENT PRIMARY KEY,
  permission_key VARCHAR(60) NOT NULL UNIQUE,
  description VARCHAR(255) NOT NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role_id INT NOT NULL,
  job_title VARCHAR(100),
  phone VARCHAR(30),
  skills TEXT COMMENT 'Comma separated',
  experience_years DECIMAL(4,1) NOT NULL DEFAULT 0,
  weekly_capacity_hours DECIMAL(5,2) NOT NULL DEFAULT 40,
  availability_status VARCHAR(30) NOT NULL DEFAULT 'Available',
  email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INT NOT NULL DEFAULT 0 COMMENT 'Raised to sign out every session',
  reset_token_hash CHAR(64),
  reset_token_expires DATETIME,
  last_login_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES roles(role_id),
  CHECK (availability_status IN ('Available','Busy','On Leave','Offline'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE projects (
  project_id INT AUTO_INCREMENT PRIMARY KEY,
  project_name VARCHAR(200) NOT NULL,
  description TEXT,
  objectives TEXT,
  category VARCHAR(60) NOT NULL DEFAULT 'General',
  start_date DATE,
  end_date DATE,
  budget DECIMAL(12,2) NOT NULL DEFAULT 0,
  priority VARCHAR(30) NOT NULL DEFAULT 'Medium',
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  approval_status VARCHAR(30) NOT NULL DEFAULT 'Draft',
  approval_note VARCHAR(500),
  approved_by INT,
  approved_at DATETIME,
  completed_at DATETIME,
  manager_id INT,
  client_id INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (manager_id) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (client_id) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (approved_by) REFERENCES users(user_id) ON DELETE SET NULL,
  CHECK (priority IN ('Low','Medium','High','Critical')),
  CHECK (status IN ('Pending','Active','On Hold','Completed','Cancelled')),
  CHECK (approval_status IN ('Draft','Submitted','Approved','Rejected')),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  INDEX idx_projects_status (status)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE project_members (
  member_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  user_id INT NOT NULL,
  project_role VARCHAR(30) NOT NULL DEFAULT 'Member',
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  UNIQUE (project_id, user_id),
  CHECK (project_role IN ('Member','Team Leader'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE milestones (
  milestone_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  due_date DATE,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  completed_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  CHECK (status IN ('Pending','Completed','Approved'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE tasks (
  task_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  milestone_id INT,
  task_title VARCHAR(200) NOT NULL,
  description TEXT,
  required_skills VARCHAR(500),
  priority VARCHAR(30) NOT NULL DEFAULT 'Medium',
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  start_date DATE,
  due_date DATE,
  estimated_hours DECIMAL(8,2) NOT NULL DEFAULT 0,
  actual_hours DECIMAL(8,2) NOT NULL DEFAULT 0 COMMENT 'Kept equal to the sum of time_logs',
  board_position INT NOT NULL DEFAULT 0,
  review_status VARCHAR(30) NOT NULL DEFAULT 'None',
  review_note VARCHAR(500),
  reviewed_by INT,
  recurrence VARCHAR(20) NOT NULL DEFAULT 'None',
  recurrence_end DATE,
  recurrence_source_id INT COMMENT 'The finished task this one was repeated from',
  created_by INT,
  completed_at DATETIME,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (milestone_id) REFERENCES milestones(milestone_id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (reviewed_by) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (recurrence_source_id) REFERENCES tasks(task_id) ON DELETE SET NULL,
  UNIQUE (recurrence_source_id),
  CHECK (priority IN ('Low','Medium','High','Critical')),
  CHECK (status IN ('Pending','In Progress','In Review','Completed')),
  CHECK (review_status IN ('None','Submitted','Approved','Changes Requested')),
  CHECK (recurrence IN ('None','Daily','Weekly','Monthly')),
  INDEX idx_tasks_board (project_id, status, board_position),
  INDEX idx_tasks_due (due_date, status)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE subtasks (
  subtask_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  is_done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE task_assignments (
  assignment_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  user_id INT NOT NULL,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  UNIQUE (task_id, user_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE task_dependencies (
  dependency_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  depends_on_task_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (depends_on_task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  UNIQUE (task_id, depends_on_task_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE comments (
  comment_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  user_id INT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE attachments (
  attachment_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  task_id INT COMMENT 'NULL for a shared project document',
  uploaded_by INT NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(150) NOT NULL,
  size_bytes INT NOT NULL,
  client_visible BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by) REFERENCES users(user_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE notifications (
  notification_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  body VARCHAR(500),
  link VARCHAR(255),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  INDEX idx_notifications_user (user_id, is_read, created_at)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE time_logs (
  time_log_id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  user_id INT NOT NULL,
  log_date DATE NOT NULL,
  hours DECIMAL(6,2) NOT NULL DEFAULT 0,
  note VARCHAR(255),
  started_at DATETIME COMMENT 'Set for entries made with the timer',
  ended_at DATETIME COMMENT 'NULL with started_at set means the timer is running',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id),
  INDEX idx_time_logs_user_date (user_id, log_date)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE meetings (
  meeting_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  organizer_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  agenda TEXT,
  start_time DATETIME NOT NULL,
  end_time DATETIME NOT NULL,
  location VARCHAR(255),
  notes MEDIUMTEXT,
  summary JSON,
  reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (organizer_id) REFERENCES users(user_id),
  CHECK (end_time > start_time),
  INDEX idx_meetings_start (start_time)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE messages (
  message_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  user_id INT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id),
  INDEX idx_messages_project (project_id, message_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE project_budgets (
  budget_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  category VARCHAR(80) NOT NULL,
  allocated_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  spent_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  note VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  UNIQUE (project_id, category),
  CHECK (allocated_amount >= 0 AND spent_amount >= 0)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE project_risks (
  risk_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  level VARCHAR(20) NOT NULL DEFAULT 'Medium',
  mitigation TEXT,
  source VARCHAR(20) NOT NULL DEFAULT 'Manual',
  status VARCHAR(20) NOT NULL DEFAULT 'Open',
  created_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL,
  CHECK (level IN ('Low','Medium','High')),
  CHECK (source IN ('Manual','AI')),
  CHECK (status IN ('Open','Mitigated','Closed'))
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE ai_predictions (
  prediction_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT,
  prediction_type VARCHAR(100) NOT NULL,
  prediction_value JSON NOT NULL,
  confidence_score DECIMAL(5,2) COMMENT 'Percent; NULL when the model gives a range instead',
  generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  INDEX idx_predictions (project_id, prediction_type, generated_at)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE activity_logs (
  activity_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT,
  project_id INT,
  action VARCHAR(60) NOT NULL,
  details VARCHAR(500),
  ip_address VARCHAR(45),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE SET NULL,
  INDEX idx_activity_created (created_at),
  INDEX idx_activity_project (project_id, created_at)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE reports (
  report_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT,
  generated_by INT,
  report_type VARCHAR(60) NOT NULL,
  title VARCHAR(200) NOT NULL,
  content JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (generated_by) REFERENCES users(user_id) ON DELETE SET NULL
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

-- Supporting tables -------------------------------------------------------

CREATE TABLE role_permissions (
  role_id INT NOT NULL,
  permission_id INT NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(permission_id) ON DELETE CASCADE
);

CREATE TABLE meeting_participants (
  meeting_id INT NOT NULL,
  user_id INT NOT NULL,
  PRIMARY KEY (meeting_id, user_id),
  FOREIGN KEY (meeting_id) REFERENCES meetings(meeting_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE discussions (
  discussion_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  user_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE discussion_replies (
  reply_id INT AUTO_INCREMENT PRIMARY KEY,
  discussion_id INT NOT NULL,
  user_id INT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (discussion_id) REFERENCES discussions(discussion_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE announcements (
  announcement_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT COMMENT 'NULL means the whole organization',
  user_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  client_visible BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Shown to the client as a project update',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

CREATE TABLE project_feedback (
  feedback_id INT AUTO_INCREMENT PRIMARY KEY,
  project_id INT NOT NULL,
  user_id INT NOT NULL,
  rating TINYINT,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id),
  CHECK (rating IS NULL OR rating BETWEEN 1 AND 5)
) /*T![auto_id_cache] AUTO_ID_CACHE 1 */;

-- Reference data the application needs to run ------------------------------

INSERT INTO roles (role_id, role_name, description) VALUES
 (1,'Administrator','Manages users, roles and every project'),
 (2,'Project Manager','Creates and runs projects'),
 (3,'Team Leader','Distributes and reviews work in a team'),
 (4,'Employee','Works on assigned tasks'),
 (5,'Client','Follows the progress of their own projects');

INSERT INTO permissions (permission_key, description) VALUES
 ('users.manage','Create, edit and deactivate user accounts'),
 ('roles.manage','Change what each role is allowed to do'),
 ('activity.view','See the organization-wide activity log'),
 ('projects.view_all','Open and manage every project'),
 ('projects.create','Create new projects'),
 ('projects.approve','Approve or reject submitted projects'),
 ('budget.view','See project budgets'),
 ('reports.view','Generate and export reports'),
 ('announcements.org','Post announcements to the whole organization'),
 ('ai.use','Use the AI assistant and task drafting'),
 ('ai.insights','See AI risk, workload and productivity analysis');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM roles r JOIN permissions p ON
   (r.role_name = 'Administrator')
OR (r.role_name = 'Project Manager' AND p.permission_key IN
    ('projects.create','budget.view','reports.view','ai.use','ai.insights'))
OR (r.role_name = 'Team Leader' AND p.permission_key IN ('reports.view','ai.use','ai.insights'))
OR (r.role_name = 'Employee' AND p.permission_key IN ('ai.use'));
