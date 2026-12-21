import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useFeedback } from '../context/FeedbackContext';
import { BarList } from '../components/charts';
import { Forecast, SyntheticNote } from '../components/project/AiTab';
import { Badge, Button, Card, Empty, Loaded, PageHeader, Table, Tabs, useTab } from '../components/ui';

const percent = (v) => `${Math.round(v * 100)}%`;

function Portfolio() {
  const query = useApi('/ai/portfolio');
  const { run } = useFeedback();
  const [busy, setBusy] = useState(false);
  const refresh = async () => { setBusy(true); await run(async () => query.setData(await api.post('/ai/portfolio')), 'Forecasts updated.'); setBusy(false); };
  return (
    <><div className="mb-3 flex justify-end"><Button small kind="outline" busy={busy} onClick={refresh}>Update forecasts</Button></div>
      <Loaded query={query}>{(items) => (items.length ? <div className="grid gap-4">{items.map((i) => <Card key={i.project_id} title={<Link className="hover:underline" to={`/projects/${i.project_id}?tab=ai`}>{i.project_name}</Link>} action={<span className="text-sm text-muted">{i.progress}% complete</span>}><Forecast analysis={i.analysis} /><h3 className="mt-4 mb-1 border-t border-line pt-3 font-semibold">Recommended actions</h3><ul className="list-disc space-y-0.5 pl-5">{i.analysis.recommendations.slice(0, 3).map((r) => <li key={r.title}><span className="font-medium">{r.title}.</span> {r.detail}</li>)}</ul></Card>)}</div> : <div className="card"><Empty>No active projects with tasks.</Empty></div>)}</Loaded></>
  );
}
function Workload() {
  const query = useApi('/ai/workload');
  return <Card title="Workload for the next four weeks" flush><p className="px-4 pb-3 text-muted">Open work spread over the weeks before it is due, adjusted by how each person's past tasks compared with their estimates.</p><Loaded query={query}>{(people) => (people.length ? <Table columns={['Name', 'This week', 'Week 2', 'Week 3', 'Week 4', 'Hours a week', 'Outlook']}>{people.map((p) => <tr key={p.user_id}><td className="table-cell"><p className="font-medium whitespace-nowrap">{p.full_name}</p><p className="text-sm text-muted">{p.job_title}</p></td>{p.weeks.map((h, i) => <td key={i} className={`table-cell tabular-nums ${h > p.weekly_capacity_hours ? 'font-semibold text-danger' : ''}`}>{h} h</td>)}<td className="table-cell tabular-nums">{p.weekly_capacity_hours} h</td><td className="table-cell"><Badge>{p.level}</Badge></td></tr>)}</Table> : <Empty>You do not lead a team yet.</Empty>)}</Loaded></Card>;
}
function Productivity() {
  const query = useApi('/ai/productivity');
  return <><p className="mb-3 max-w-prose rounded-md bg-amber-tint px-4 py-3 text-amber">These groups describe past tasks, not how good someone is. Late work often comes from unclear estimates, blocked tasks or too much work.</p><Loaded query={query}>{({ groups, message }) => (groups.length ? <div className="grid gap-4">{groups.map((g) => <Card key={g.people[0].user_id} title={g.label} flush><Table columns={['Name', 'Completed', 'On time', 'Actual vs estimate', 'Average days late']}>{g.people.map((p) => <tr key={p.user_id}><td className="table-cell font-medium">{p.full_name}</td><td className="table-cell tabular-nums">{p.completed_tasks}</td><td className="table-cell tabular-nums">{percent(p.on_time_rate)}</td><td className="table-cell tabular-nums">{percent(p.estimate_ratio)}</td><td className="table-cell tabular-nums">{p.avg_days_late}</td></tr>)}</Table></Card>)}</div> : <div className="card"><Empty>{message}</Empty></div>)}</Loaded></>;
}
const NAMES = { mean_absolute_error_days: 'Average error, days', baseline_error_days: 'Error of a simple guess, days', r2: 'R²', range_coverage: 'Results inside the predicted range', accuracy: 'Accuracy', baseline_accuracy: 'Accuracy of always guessing the most common answer', f1_macro: 'F1 score', roc_auc: 'ROC AUC', brier_score: 'Brier score (lower is better)' };
const SHARES = ['accuracy', 'baseline_accuracy', 'range_coverage'];
function Models() {
  const query = useApi('/ai/models');
  return <Loaded query={query}>{(m) => <div className="grid items-start gap-4 lg:grid-cols-3">{['deadline', 'risk', 'task_delay'].map((key) => <Card key={key} title={{ deadline: 'Project deadline', risk: 'Project risk', task_delay: 'Task delay' }[key]}><p>{m[key].predicts}</p><p className="text-sm text-muted">{m[key].algorithm}</p><dl className="my-4 space-y-1.5">{Object.entries(NAMES).filter(([n]) => m[key][n] !== undefined).map(([n, label]) => <div key={n} className="flex justify-between gap-3"><dt className="text-muted">{label}</dt><dd className="font-medium tabular-nums">{SHARES.includes(n) ? percent(m[key][n]) : m[key][n]}</dd></div>)}</dl><h3 className="text-sm font-semibold">What the model uses most</h3><BarList label="Importance" unit="%" data={Object.entries(m[key].importance).map(([name, v]) => ({ name: name.replaceAll('_', ' '), value: Math.round(v * 100) })).sort((a, b) => b.value - a.value).slice(0, 5)} /></Card>)}<p className="text-sm text-muted lg:col-span-3">Measured on the 20% of {m.synthetic_data ? 'simulated ' : ''}rows that were kept out of training ({m.project_rows.toLocaleString('en-IN')} projects, {m.task_rows.toLocaleString('en-IN')} tasks in total).</p></div>}</Loaded>;
}
const TABS = [{ id: 'projects', label: 'Project forecasts' }, { id: 'workload', label: 'Workload' }, { id: 'productivity', label: 'Productivity' }, { id: 'models', label: 'Model quality' }];
export default function AiAnalytics() {
  const tab = useTab(TABS);
  return <><PageHeader title="AI analytics" /><Tabs tabs={TABS} active={tab} base="/ai-analytics" /><SyntheticNote />{tab === 'projects' && <Portfolio />}{tab === 'workload' && <Workload />}{tab === 'productivity' && <Productivity />}{tab === 'models' && <Models />}</>;
}
