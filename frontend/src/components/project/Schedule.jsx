import { useState } from 'react';
import { api } from '../../services/api';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { FinishChart } from '../charts';
import FormDialog, { Form } from '../FormDialog';
import { useOpenTask } from '../TaskDrawer';
import { Badge, Button, Card, Empty, Loaded, RiskBadge, Stat, Table } from '../ui';
import { formatDate, formatDay, formatHours, formatMoney, plural } from '../../utils/format';

function WhatIf({ project }) {
  const [result, setResult] = useState(null);
  const row = (label, get) => <tr><th scope="row" className="table-cell text-left font-normal text-muted">{label}</th><td className="table-cell">{get(result.now)}</td><td className="table-cell font-medium">{get(result.changed)}</td></tr>;
  return (
    <Card title="What if?"><p className="mb-4 text-muted">Try a change and see what the AI models expect. Nothing is saved.</p>
      <Form submitLabel="Compare" values={{ add_people: 1, remove_tasks: 0 }} onSubmit={async (d) => setResult(await api.post(`/ai/projects/${project.project_id}/what-if`, { add_people: 0, remove_tasks: 0, ...d }))}
        fields={[{ name: 'add_people', label: 'People to add', type: 'number', min: -20, max: 20, hint: 'Use a minus sign for fewer people.' }, { name: 'remove_tasks', label: 'Open tasks to drop', type: 'number', min: 0 }, { name: 'new_end_date', label: 'New end date', type: 'date', optional: true, nullable: true }]} />
      {result && <div className="mt-4"><Table columns={['', 'Now', 'With the change']}>{row('Likely finish', (r) => formatDate(r.deadline.predicted_finish))}{row('Compared with the end date', (r) => (r.deadline.delay_days > 0 ? `${plural(r.deadline.delay_days, 'day')} late` : `${plural(-r.deadline.delay_days, 'day')} early`))}{row('Risk', (r) => <RiskBadge level={r.risk.level} />)}</Table></div>}</Card>
  );
}
const indexText = (value, good, bad) => (value === null ? 'Nothing to compare yet' : value >= 1 ? good : bad);

export default function Schedule({ project }) {
  const { can } = useAuth();
  const { run, confirm } = useFeedback();
  const open = useOpenTask();
  const query = useApi(`/projects/${project.project_id}/schedule`, { reloadOn: 'tasks' });
  const [naming, setNaming] = useState(false);
  const [onlyCritical, setOnlyCritical] = useState(true);
  return (
    <Loaded query={query}>{({ critical_path: path, forecast: f, earned_value: ev, baselines, end_date, estimate_ratio }) => {
      const tasks = onlyCritical ? path.tasks.filter((t) => t.critical) : path.tasks;
      return (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card title="Finish forecast" className="lg:col-span-2">{f ? <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
            <div><p className="text-sm text-muted">Chance to finish by {formatDate(end_date)}</p><p className={`text-3xl font-semibold ${f.chance_on_time < 50 ? 'text-danger' : ''}`}>{f.chance_on_time === null ? 'No end date' : `${f.chance_on_time}%`}</p>
              <dl className="mt-3 space-y-1"><div className="flex justify-between gap-3"><dt className="text-muted">Half of the runs finish by</dt><dd>{formatDate(f.likely)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">8 in 10 runs finish by</dt><dd>{formatDate(f.safe)}</dd></div><div className="flex justify-between gap-3"><dt className="text-muted">19 in 20 runs finish by</dt><dd>{formatDate(f.very_safe)}</dd></div></dl>
              <p className="mt-3 text-sm text-muted">Based on {f.runs.toLocaleString('en-IN')} simulated runs. Assumes 6 hours of focused work a day, one task at a time for each person, and that work takes {Math.round(estimate_ratio * 100)}% of its estimate, as in this team's past tasks.</p></div>
            <div><FinishChart data={f.histogram} endDate={end_date} /><p className="text-sm text-muted">Red days are after the planned end.</p></div></div> : <Empty>There is no open work to forecast.</Empty>}</Card>
          <Card title="Critical path" flush className="lg:col-span-2" action={<label className="flex items-center gap-2 text-sm"><input type="checkbox" className="check" checked={!onlyCritical} onChange={(e) => setOnlyCritical(!e.target.checked)} />Show all tasks</label>}>
            <p className="px-4 pb-3 text-muted">A delay in any of these tasks moves the finish. With the current dates, the work ends on {formatDate(path.finish)}.</p>
            {tasks.length ? <Table columns={['Task', 'Earliest start', 'Earliest finish', 'Days', 'Can slip by']}>{tasks.map((t) => <tr key={t.task_id}><td className="table-cell min-w-44"><button type="button" className="text-left font-medium hover:underline" onClick={() => open(t.task_id)}>{t.task_title}</button></td><td className="table-cell whitespace-nowrap">{formatDay(t.start)}</td><td className="table-cell whitespace-nowrap">{formatDay(t.finish)}</td><td className="table-cell tabular-nums">{t.days}</td><td className="table-cell">{t.critical ? <Badge tone="bad">Nothing</Badge> : plural(t.slack, 'day')}</td></tr>)}</Table> : <Empty>There are no open tasks.</Empty>}</Card>
          {ev && <Card title="Earned value" className="lg:col-span-2"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Planned by today" value={formatMoney(ev.planned)} /><Stat label="Value of finished work" value={formatMoney(ev.earned)} /><Stat label="Spent" value={formatMoney(ev.spent)} /><Stat label="Expected total cost" value={ev.estimate_at_completion ? formatMoney(ev.estimate_at_completion) : '-'} note={`Budget ${formatMoney(ev.budget)}`} bad={ev.estimate_at_completion > ev.budget} /></div>
            <p className="mt-4"><span className="font-medium">Cost index {ev.cost_index ?? '-'}.</span> {indexText(ev.cost_index, 'Work costs no more than planned.', 'Work costs more than planned.')} <span className="font-medium">Schedule index {ev.schedule_index ?? '-'}.</span> {indexText(ev.schedule_index, 'Work is on or ahead of the plan.', 'Less is finished than planned.')}</p><p className="mt-1 text-sm text-muted">Only completed tasks count as finished work. Each task counts by its estimated hours.</p></Card>}
          {can('ai.insights') && <WhatIf project={project} />}
          <Card title="Saved plans" action={<Button small onClick={() => setNaming(true)}>Save current plan</Button>}>{baselines.length ? <ul className="space-y-4">{baselines.map((b) => { const c = b.comparison; return (
            <li key={b.baseline_id}><div className="flex items-start justify-between gap-3"><div><p className="font-medium">{b.name}</p><p className="text-sm text-muted">Saved {formatDate(b.created_at)}</p></div><Button small kind="quiet" onClick={async () => { if (await confirm({ title: `Delete ${b.name}?`, text: 'This cannot be undone.', action: 'Delete' }) && await run(() => api.delete(`/projects/${project.project_id}/baselines/${b.baseline_id}`))) query.reload(); }}>Delete</Button></div>
              <ul className="mt-1 list-disc pl-5 text-sm">{c.end_date.before !== c.end_date.now && <li>End date moved from {formatDate(c.end_date.before)} to {formatDate(c.end_date.now)}</li>}<li>Estimated work: {formatHours(c.hours.before)} then, {formatHours(c.hours.now)} now</li>{c.added.length > 0 && <li>Added: {c.added.join(', ')}</li>}{c.removed.length > 0 && <li>Removed: {c.removed.join(', ')}</li>}{c.moved.slice(0, 6).map((m) => <li key={m.task_title}>{m.task_title}: {m.days > 0 ? `${plural(m.days, 'day')} later` : `${plural(-m.days, 'day')} earlier`}</li>)}</ul></li>); })}</ul> : <p className="text-muted">Save the plan now, and later you can see what moved.</p>}</Card>
          {naming && <FormDialog title="Save current plan" submitLabel="Save plan" onClose={() => setNaming(false)} values={{ name: 'Original plan' }} fields={[{ name: 'name', label: 'Name', required: true, wide: true }]} onSubmit={async (d) => { await api.post(`/projects/${project.project_id}/baselines`, d); setNaming(false); query.reload(); }} />}
        </div>);
    }}</Loaded>
  );
}
