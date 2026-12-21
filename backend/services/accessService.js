/**
 * Decides what a user can do inside a project.
 * Levels, from least to most: client, member, lead, manage.
 */
const { Project, ProjectMember, query } = require('../models');
const AppError = require('../utils/AppError');

const RANK = { client: 1, member: 2, lead: 3, manage: 4 };
const atLeast = (level, needed) => RANK[level] >= RANK[needed];

async function projectLevel(user, project) {
  if (user.permissions.has('projects.view_all')) return 'manage';
  if (user.isClient) return project.client_id === user.user_id ? 'client' : null;
  if (project.manager_id === user.user_id) return 'manage';
  const member = await ProjectMember.findOne({ where: { project_id: project.project_id, user_id: user.user_id } });
  if (!member) return null;
  return member.project_role === 'Team Leader' ? 'lead' : 'member';
}

/** Loads a project and checks access. A project the user cannot see looks like one that does not exist. */
async function requireProject(user, projectId, needed = 'member') {
  const project = await Project.findByPk(projectId);
  const level = project && await projectLevel(user, project);
  if (!level) throw new AppError(404, 'Project not found.');
  if (!atLeast(level, needed)) throw new AppError(403, 'You do not have permission to do this in this project.');
  return { project, level };
}

/** Ids of every project the user can open. With minLevel "lead", only those they lead or manage. */
async function visibleProjectIds(user, minLevel = 'client') {
  let sql;
  if (user.permissions.has('projects.view_all')) sql = 'SELECT project_id FROM projects';
  else if (user.isClient) sql = minLevel === 'client' ? 'SELECT project_id FROM projects WHERE client_id = :user' : null;
  else {
    sql = `SELECT project_id FROM projects WHERE manager_id = :user
           UNION SELECT project_id FROM project_members WHERE user_id = :user
           ${minLevel === 'lead' ? "AND project_role = 'Team Leader'" : ''}`;
  }
  if (!sql) return [];
  return (await query(sql, { user: user.user_id })).map((row) => row.project_id);
}

/** Internal people on a project: the manager and the members. */
async function projectPeople(projectId) {
  return query(
    `SELECT u.user_id, u.full_name, u.email, u.job_title, u.skills, u.availability_status, u.experience_years,
            u.weekly_capacity_hours, 'Manager' AS project_role
       FROM projects p JOIN users u ON u.user_id = p.manager_id WHERE p.project_id = :projectId AND u.is_active
     UNION
     SELECT u.user_id, u.full_name, u.email, u.job_title, u.skills, u.availability_status, u.experience_years,
            u.weekly_capacity_hours, m.project_role
       FROM project_members m JOIN users u ON u.user_id = m.user_id JOIN projects p ON p.project_id = m.project_id
      WHERE m.project_id = :projectId AND u.is_active AND u.user_id <> COALESCE(p.manager_id, 0)
      ORDER BY full_name`, { projectId });
}

/** People whose workload and productivity the user may see. */
async function teamScope(user) {
  if (user.permissions.has('projects.view_all')) {
    const rows = await query(`SELECT u.user_id FROM users u JOIN roles r ON r.role_id = u.role_id
      WHERE u.is_active AND r.role_name NOT IN ('Client','Administrator')`);
    return rows.map((r) => r.user_id);
  }
  const projects = await visibleProjectIds(user, 'lead');
  if (!projects.length) return [];
  const rows = await query(`SELECT DISTINCT m.user_id FROM project_members m JOIN users u ON u.user_id = m.user_id
    WHERE m.project_id IN (:projects) AND u.is_active`, { projects });
  return rows.map((r) => r.user_id);
}

module.exports = { requireProject, visibleProjectIds, projectPeople, teamScope, atLeast };
