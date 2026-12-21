import { useState } from 'react';
import { api, download } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import PlanChart from '../components/PlanChart';
import FormDialog from '../components/FormDialog';
import { Button, Card, Empty, Loaded, PageTitle, SourceNote, Table, Tabs, useTab } from '../components/ui';
import { formatDate } from '../utils/format';

const TYPES = [['performance', 'Project performance'], ['tasks', 'Task completion'], ['budget', 'Budget utilization'], ['workload', 'Employee workload'], ['productivity', 'Employee productivity'], ['risks', 'Project risks']];
const DATED = ['tasks', 'productivity'];
const show = (value, type) => (value === null || value === undefined ? '-' : type === 'number' ? Number(value).toLocaleString('en-IN') : value);

function Plan() {
  const query = useApi('/plan', { reloadOn: 'tasks' });
  return (
    <Loaded query={query}>{(p) => {
      if (!p.total || !p.history.length) return <div className="card"><Empty>The plan appears when an active project has dates, and tasks with estimated hours.</Empty></div>;
      const most = Math.max(1, ...p.projects.map((x) => x.total));
      return (
        <>
          <section className="card report p-6"><div><h2>{p.gap > 0 ? `The plan is ${p.gap}h behind` : p.gap < 0 ? `The plan is ${-p.gap}h ahead` : 'The plan is on track'}</h2>
            <dl className="figures"><div><dt>Tasks done</dt><dd>{p.done}<small> of {p.tasks}</small></dd></div><div><dt>Open hours</dt><dd>{Math.round(p.left)}</dd></div><div><dt>Late</dt><dd className={p.late ? 'text-danger' : ''}>{p.late}</dd></div></dl>
            <p className="mt-6 text-[15px] text-muted">Hours are the estimates of tasks in active projects. The dashed line is an even pace from the start to the end of each project.</p></div><PlanChart plan={p} /></section>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Hours by project">{p.projects.map((x) => <div className="hbar" key={x.project_id} style={{ '--c': x.color }}><p><b>{x.project_name}</b><span>{Math.round(x.total - x.left)}h done, {Math.round(x.left)}h open</span></p><div style={{ width: `${(x.total / most) * 100}%` }}><i style={{ width: `${x.total ? ((x.total - x.left) / x.total) * 100 : 0}%` }} /></div></div>)}</Card>
            <Card title="Open hours by priority">{p.priorities.map((x) => <div className="hbar plain" key={x.priority}><p><b>{x.priority}</b><span>{Math.round(x.hours)}h</span></p><div><i style={{ width: `${(x.hours / Math.max(1, p.left)) * 100}%` }} /></div></div>)}</Card>
          </div>
        </>
      );
    }}</Loaded>
  );
}
function Live() {
  const { can } = useAuth();
  const { run } = useFeedback();
  const projects = useApi('/projects');
  const [type, setType] = useState('performance');
  const [filter, setFilter] = useState({ project_id: '', from: '', to: '' });
  const [busy, setBusy] = useState(null);
  const params = Object.fromEntries(Object.entries(filter).filter(([key, value]) => value && (key === 'project_id' || DATED.includes(type))));
  const query = useApi(`/reports/${type}`, { params });
  const save = (format) => async () => { setBusy(format); await run(() => download(`/reports/${type}`, { ...params, format })); setBusy(null); };
  const change = (key) => (e) => setFilter({ ...filter, [key]: e.target.value });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium">Report<select className="input mt-1" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.filter(([t]) => t !== 'budget' || can('budget.view')).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm font-medium">Project<select className="input mt-1" value={filter.project_id} onChange={change('project_id')}><option value="">All projects</option>{(projects.data || []).map((p) => <option key={p.project_id} value={p.project_id}>{p.project_name}</option>)}</select></label>
        {DATED.includes(type) && <><label className="text-sm font-medium">From<input type="date" className="input mt-1" value={filter.from} onChange={change('from')} /></label><label className="text-sm font-medium">To<input type="date" className="input mt-1" value={filter.to} onChange={change('to')} /></label></>}
        <div className="flex gap-2 sm:ml-auto"><Button kind="outline" busy={busy === 'pdf'} onClick={save('pdf')}>Export PDF</Button><Button kind="outline" busy={busy === 'xlsx'} onClick={save('xlsx')}>Export Excel</Button></div>
      </div>
      <Loaded query={query}>{(r) => <Card title={r.title} flush><dl className="flex flex-wrap gap-x-8 gap-y-2 px-5 pb-4">{r.summary.map(([label, value]) => <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="text-[28px] leading-tight font-bold tracking-tight">{show(value, 'number')}</dd></div>)}</dl>{r.note && <p className="px-4 pb-3 text-sm text-muted">{r.note}</p>}{r.rows.length ? <Table columns={r.columns.map((c) => c.label)}>{r.rows.map((row, i) => <tr key={i}>{r.columns.map((c) => <td key={c.key} className={`table-cell ${c.type === 'number' ? 'tabular-nums' : ''}`}>{show(row[c.key], c.type)}</td>)}</tr>)}</Table> : <Empty>There is nothing to show for this selection.</Empty>}</Card>}</Loaded>
    </>
  );
}
function Saved() {
  const query = useApi('/reports/saved');
  const { run, confirm } = useFeedback();
  const [open, setOpen] = useState(null);
  const remove = async (r) => { if (await confirm({ title: 'Delete this report?', text: 'This cannot be undone.', action: 'Delete' }) && await run(() => api.delete(`/reports/saved/${r.report_id}`))) query.reload(); };
  return <Loaded query={query}>{(items) => (items.length ? <ul className="max-w-3xl space-y-3">{items.map((r) => <li key={r.report_id} className="card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{r.title}</h2><p className="text-sm text-muted">{formatDate(r.content.created_on)}{r.generated_by_name && `, requested by ${r.generated_by_name}`}</p></div><div className="flex gap-1"><Button small kind="outline" aria-expanded={open === r.report_id} onClick={() => setOpen(open === r.report_id ? null : r.report_id)}>{open === r.report_id ? 'Close' : 'Read'}</Button><Button small kind="outline" onClick={() => run(() => download(`/reports/saved/${r.report_id}/pdf`))}>PDF</Button><Button small kind="quiet" onClick={() => remove(r)}>Delete</Button></div></div>{open === r.report_id && <div className="mt-4 space-y-4 border-t border-line pt-4">{r.content.sections.map((s) => <section key={s.heading}><h3 className="font-semibold">{s.heading}</h3><p className="whitespace-pre-wrap">{s.text}</p></section>)}<SourceNote source={r.content.source} /></div>}</li>)}</ul> : <div className="card"><Empty>Open a project, go to AI insights and choose Write status report.</Empty></div>)}</Loaded>;
}
function Scheduled() {
  const { can } = useAuth();
  const query = useApi('/report-schedules');
  const projects = useApi('/projects');
  const { run } = useFeedback();
  const [adding, setAdding] = useState(false);
  const names = new Map((projects.data || []).map((p) => [p.project_id, p.project_name]));
  return (
    <Card title="Reports sent to you by email" flush action={<Button small onClick={() => setAdding(true)}>Schedule a report</Button>}>
      <Loaded query={query}>{(list) => (list.length ? <Table columns={['Report', 'Project', 'When', '']}>{list.map((s) => <tr key={s.schedule_id}><td className="table-cell font-medium">{TYPES.find(([t]) => t === s.report_type)?.[1]}</td><td className="table-cell">{s.project_id ? names.get(s.project_id) : 'All projects'}</td><td className="table-cell">{{ Daily: 'Every day', Weekly: 'Every Monday', Monthly: 'First day of the month' }[s.frequency]}, 8:00</td><td className="table-cell text-right"><Button small kind="quiet" onClick={() => run(() => api.delete(`/report-schedules/${s.schedule_id}`)).then(query.reload)}>Stop</Button></td></tr>)}</Table> : <Empty>Schedule a report to get it as a PDF by email.</Empty>)}</Loaded>
      {adding && <FormDialog title="Schedule a report" submitLabel="Schedule" onClose={() => setAdding(false)} values={{ report_type: 'performance', frequency: 'Weekly' }} onSubmit={async (d) => { await api.post('/report-schedules', d); setAdding(false); query.reload(); }}
        fields={[{ name: 'report_type', label: 'Report', type: 'select', options: TYPES.filter(([t]) => t !== 'budget' || can('budget.view')).map(([value, label]) => ({ value, label })) }, { name: 'frequency', label: 'When', type: 'select', options: [{ value: 'Daily', label: 'Every day' }, { value: 'Weekly', label: 'Every Monday' }, { value: 'Monthly', label: 'First day of the month' }] }, { name: 'project_id', label: 'Project', type: 'select', number: true, nullable: true, empty: 'All projects', wide: true, options: (projects.data || []).map((p) => ({ value: p.project_id, label: p.project_name })) }]} />}
    </Card>
  );
}
const TABS = [{ id: 'plan', label: 'Plan' }, { id: 'live', label: 'Detailed reports' }, { id: 'saved', label: 'AI status reports' }, { id: 'scheduled', label: 'Email schedule' }];
export default function Reports() {
  const tab = useTab(TABS);
  return <><PageTitle>Reports</PageTitle><Tabs tabs={TABS} active={tab} base="/reports" />{{ plan: <Plan />, live: <Live />, saved: <Saved />, scheduled: <Scheduled /> }[tab]}</>;
}
