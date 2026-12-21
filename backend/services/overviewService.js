/** Figures for the overview, team and plan screens: hours against plan, and a move that balances the workload. */
const { query } = require('../models');
const { visibleProjectIds, teamScope } = require('./accessService');
const { workload, round, WORKLOAD_DAYS } = require('./metricsService');
const { colorOf } = require('../utils/colors');
const { today, addDays, daysBetween, toDay } = require('../utils/dates');

/** Estimated hours still open on each day, compared with an even pace through each project. */
async function planProgress(user) {
  const ids = await visibleProjectIds(user);
  const projects = ids.length ? await query(`SELECT project_id, project_name, color, start_date, end_date FROM projects
    WHERE project_id IN (:ids) AND status = 'Active' ORDER BY end_date, project_id`, { ids }) : [];
  const tasks = projects.length ? await query(`SELECT t.project_id, t.status, t.priority, t.estimated_hours AS hours, t.completed_at, t.due_date FROM tasks t
    WHERE t.project_id IN (:ids)`, { ids: projects.map((p) => p.project_id) }) : [];
  const now = today();
  const sum = (list) => round(list.reduce((total, t) => total + Number(t.hours), 0));
  const open = tasks.filter((t) => t.status !== 'Completed');
  const dated = projects.filter((p) => p.start_date && p.end_date);
  const totals = new Map(projects.map((p) => [p.project_id, sum(tasks.filter((t) => t.project_id === p.project_id))]));
  const planned = (day) => round(projects.reduce((left, p) => {
    if (!dated.includes(p)) return left;
    const share = daysBetween(p.start_date, day) / Math.max(1, daysBetween(p.start_date, p.end_date));
    return left + totals.get(p.project_id) * (1 - Math.min(1, Math.max(0, share)));
  }, 0));
  const leftOn = (day) => sum(tasks.filter((t) => t.status !== 'Completed' || toDay(t.completed_at) > day));

  const history = [];
  if (dated.length) {
    const start = dated.map((p) => p.start_date).sort()[0];
    const end = dated.map((p) => p.end_date).sort().at(-1);
    const step = Math.max(1, Math.ceil(daysBetween(start, end) / 40));
    const days = new Set([end]);
    for (let day = start; day < end; day = addDays(day, step)) days.add(day);
    if (now > start && now < end) days.add(now);
    for (const day of [...days].sort()) history.push({ day, remaining: day > now ? null : leftOn(day), planned: planned(day) });
  }
  const withDates = tasks.filter((t) => dated.some((p) => p.project_id === t.project_id));
  return {
    total: sum(tasks), left: sum(open), gap: Math.round(sum(withDates.filter((t) => t.status !== 'Completed')) - planned(now)),
    tasks: tasks.length, done: tasks.length - open.length, late: open.filter((t) => t.due_date && t.due_date < now).length, history,
    projects: projects.map((p) => { const own = tasks.filter((t) => t.project_id === p.project_id); const left = sum(own.filter((t) => t.status !== 'Completed')); return { project_id: p.project_id, project_name: p.project_name, color: colorOf(p), total: sum(own), left }; }),
    priorities: ['Critical', 'High', 'Medium', 'Low'].map((priority) => ({ priority, hours: sum(open.filter((t) => t.priority === priority)) })),
  };
}

/** Finds an overloaded person and a colleague in the same project who has time for one of their unstarted tasks. */
async function suggestMove(user, people) {
  const leading = new Set(await visibleProjectIds(user, 'lead'));
  if (!leading.size) return null;
  const team = await query('SELECT project_id, user_id FROM project_members WHERE project_id IN (:ids)', { ids: [...leading] });
  const spare = (p) => round(p.capacity_hours - p.hours_due);
  const skills = (text) => new Set(String(text || '').toLowerCase().split(/[,;]/).map((x) => x.trim()).filter(Boolean));
  /** Share of the needed skills that a person has. A task that names no skills suits everyone a little. */
  const fit = (task, person) => {
    const needed = [...skills(task.required_skills)];
    const own = skills(person.skills);
    return needed.length ? needed.filter((x) => own.has(x)).length / needed.length : 0.5;
  };
  const overloaded = people.filter((p) => spare(p) < 0).sort((a, b) => spare(a) - spare(b));
  for (const from of overloaded) {
    const choices = from.tasks
      .filter((t) => t.status === 'Pending' && t.people === 1 && leading.has(t.project_id) && (t.days_until_due === null || t.days_until_due <= WORKLOAD_DAYS))
      .flatMap((task) => people.filter((p) => p.user_id !== from.user_id && p.availability_status !== 'On Leave' && spare(p) >= task.hours
        && team.some((m) => m.project_id === task.project_id && m.user_id === p.user_id)).map((to) => ({ task, to, fit: fit(task, to), enough: task.hours >= -spare(from) })))
      .filter((c) => c.fit > 0)
      .sort((a, b) => b.fit - a.fit || b.enough - a.enough || spare(b.to) - spare(a.to) || a.task.hours - b.task.hours);
    if (choices.length) {
      const [{ task, to }] = choices;
      return {
        task: { task_id: task.task_id, task_title: task.task_title, hours: round(task.hours) },
        from: { user_id: from.user_id, full_name: from.full_name, over: -spare(from) }, to: { user_id: to.user_id, full_name: to.full_name, spare: spare(to) },
      };
    }
  }
  return null;
}

/** People the user leads, with their open work for the next two weeks. */
async function team(user) {
  const people = await workload(await teamScope(user));
  const move = await suggestMove(user, people);
  return {
    move, days: WORKLOAD_DAYS,
    people: people.map((p) => ({
      user_id: p.user_id, full_name: p.full_name, job_title: p.job_title, availability_status: p.availability_status, hours_due: p.hours_due, capacity_hours: p.capacity_hours,
      tasks: p.tasks.filter((t) => t.days_until_due === null || t.days_until_due <= WORKLOAD_DAYS).sort((a, b) => (a.days_until_due ?? 99) - (b.days_until_due ?? 99))
        .map(({ task_id, task_title, project_id, hours }) => ({ task_id, task_title, project_id, hours })),
    })),
  };
}

module.exports = { planProgress, team };
