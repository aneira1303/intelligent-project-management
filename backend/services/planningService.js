/** Schedule calculations: critical path, shifting dependent tasks, forecasts by simulation, and earned value. */
const { addDays, daysBetween } = require('../utils/dates');

const HOURS_A_DAY = 6;
const isOpen = (t) => t.status !== 'Completed';
const remainingHours = (t) => Math.max(t.estimated_hours - t.actual_hours, t.estimated_hours * 0.1);

/** Open tasks in an order where every task comes after the tasks it waits for. */
function sorted(tasks) {
  const open = new Map(tasks.filter(isOpen).map((t) => [t.task_id, t]));
  const before = (t) => t.depends_on.filter((id) => open.has(id));
  const result = [];
  const done = new Set();
  const visit = (t) => {
    if (done.has(t.task_id)) return;
    done.add(t.task_id);
    before(t).forEach((id) => visit(open.get(id)));
    result.push({ task: t, before: before(t) });
  };
  [...open.values()].sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9') || a.task_id - b.task_id).forEach(visit);
  return result;
}

/** Critical path method, counted in calendar days from today. Slack is how long a task can slip without moving the finish. */
function criticalPath(tasks, today) {
  const order = sorted(tasks);
  const info = new Map();
  for (const { task, before } of order) {
    const planned = task.start_date ? Math.max(0, daysBetween(today, task.start_date)) : 0;
    const start = Math.max(planned, ...before.map((id) => info.get(id).finish), 0);
    const from = task.start_date && task.start_date > today ? task.start_date : today;
    const days = task.due_date && task.due_date >= from ? daysBetween(from, task.due_date) + 1 : Math.max(1, Math.ceil(remainingHours(task) / HOURS_A_DAY));
    info.set(task.task_id, { start, days, finish: start + days, latest: Infinity });
  }
  const length = Math.max(0, ...[...info.values()].map((i) => i.finish));
  for (const { task, before } of [...order].reverse()) {
    const own = info.get(task.task_id);
    own.latest = Math.min(own.latest, length);
    before.forEach((id) => { const b = info.get(id); b.latest = Math.min(b.latest, own.latest - own.days); });
  }
  return {
    finish: length ? addDays(today, length - 1) : today,
    tasks: order.map(({ task }) => {
      const i = info.get(task.task_id);
      const slack = i.latest - i.finish;
      return { task_id: task.task_id, task_title: task.task_title, start: addDays(today, i.start), finish: addDays(today, i.finish - 1), days: i.days, slack, critical: slack === 0 };
    }),
  };
}

/** What moves when one task gets a new due date. Each waiting task starts the day after, and keeps its length. */
function shiftPlan(tasks, taskId, newDue) {
  const byId = new Map(tasks.map((t) => [t.task_id, { ...t }]));
  const first = byId.get(taskId);
  if (first.start_date && first.start_date > newDue) first.start_date = newDue;
  first.due_date = newDue;
  const changes = [];
  for (const { task, before } of sorted([...byId.values()])) {
    if (task.task_id === taskId || !task.start_date || !task.due_date) continue;
    const latest = before.map((id) => byId.get(id).due_date).filter(Boolean).sort().at(-1);
    // Only tasks that really follow the moved one change. Old overlaps elsewhere stay as they were planned.
    const follows = before.some((id) => id === taskId || changes.some((c) => c.task_id === id));
    if (!follows || !latest || task.start_date > latest) continue;
    const length = daysBetween(task.start_date, task.due_date);
    const start = addDays(latest, 1);
    changes.push({ task_id: task.task_id, task_title: task.task_title, old_start: task.start_date, old_due: task.due_date, start_date: start, due_date: addDays(start, length) });
    const own = byId.get(task.task_id);
    own.start_date = start;
    own.due_date = addDays(start, length);
  }
  return changes;
}

/** Small seeded random generator, so the same project gives the same forecast until something changes. */
function random(seed) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function workingDay(today, count) {
  let day = today;
  let left = Math.ceil(count);
  for (let i = 0; i < 5000; i += 1) {
    if (![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) { left -= 1; if (left <= 0) return day; }
    day = addDays(day, 1);
  }
  return day;
}

/**
 * Monte Carlo forecast. Plays the remaining work many times with different task lengths.
 * Dependencies are kept, and one person does one task at a time.
 */
function simulate(tasks, { today, endDate, ratio = 1.1, runs = 2000 }) {
  const order = sorted(tasks);
  if (!order.length) return null;
  const next = random(order.reduce((s, { task }) => s + task.task_id * 31 + Math.round(remainingHours(task) * 10), 7));
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const SPREAD = 0.4;
  const totals = Array.from({ length: runs }, () => {
    const finish = new Map();
    const free = new Map();
    let last = 0;
    for (const { task, before } of order) {
      const people = task.assignees.map((a) => a.user_id);
      const start = Math.max(0, ...before.map((id) => finish.get(id)), ...people.map((id) => free.get(id) || 0));
      const days = (remainingHours(task) / HOURS_A_DAY / Math.max(1, people.length)) * ratio * Math.exp(SPREAD * normal() - (SPREAD * SPREAD) / 2);
      const end = start + Math.max(days, 0.1);
      finish.set(task.task_id, end);
      people.forEach((id) => free.set(id, end));
      last = Math.max(last, end);
    }
    return last;
  }).sort((a, b) => a - b);
  const dates = totals.map((t) => workingDay(today, t));
  const at = (share) => dates[Math.min(runs - 1, Math.floor(runs * share))];
  const counts = new Map();
  dates.forEach((d) => counts.set(d, (counts.get(d) || 0) + 1));
  return {
    runs, likely: at(0.5), safe: at(0.8), very_safe: at(0.95), chance_on_time: endDate ? Math.round((dates.filter((d) => d <= endDate).length / runs) * 100) : null,
    histogram: [...counts].map(([day, count]) => ({ day, share: Math.round((count / runs) * 1000) / 10 })).filter((h) => h.share >= 0.5),
  };
}

/** Earned value: compares what was planned, done and spent, all in money. */
function earnedValue({ tasks, budget, spent, today }) {
  const weight = (t) => Number(t.estimated_hours) || 1;
  const total = tasks.reduce((s, t) => s + weight(t), 0);
  if (!total || !budget) return null;
  const share = (list) => list.reduce((s, t) => s + weight(t), 0) / total;
  const planned = budget * share(tasks.filter((t) => t.due_date && t.due_date <= today));
  const earned = budget * share(tasks.filter((t) => t.status === 'Completed'));
  const cpi = spent > 0 ? earned / spent : null;
  const spi = planned > 0 ? earned / planned : null;
  const two = (n) => (n === null ? null : Math.round(n * 100) / 100);
  return { budget, planned: Math.round(planned), earned: Math.round(earned), spent, cost_index: two(cpi), schedule_index: two(spi), estimate_at_completion: cpi ? Math.round(budget / cpi) : null };
}

module.exports = { criticalPath, shiftPlan, simulate, earnedValue, workingDay, remainingHours };
