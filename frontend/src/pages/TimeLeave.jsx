import { useState } from 'react';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog from '../components/FormDialog';
import { useOpenTask } from '../components/TaskDrawer';
import { Badge, Button, Card, Empty, Loaded, PageHeader, Table, Tabs, useTab } from '../components/ui';
import { formatDate, formatDay, formatHours, localDay, plural } from '../utils/format';

const move = (day, n) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + n); return localDay(d); };
const total = (logs) => logs.reduce((s, l) => s + l.hours, 0);

function Week() {
  const { run } = useFeedback();
  const open = useOpenTask();
  const [week, setWeek] = useState(() => { const asked = new URLSearchParams(window.location.search).get('week'); return /^\d{4}-\d{2}-\d{2}$/.test(asked || '') ? asked : localDay(); });
  const query = useApi('/timesheets/week', { params: { week }, reloadOn: 'tasks' });
  return (
    <Loaded query={query}>{(data) => {
      if (!data) return null;
      const days = Array.from({ length: 7 }, (_, i) => move(data.week_start, i));
      const tasks = [...new Map(data.logs.map((l) => [l.task_id, l])).values()];
      const hours = (task, day) => total(data.logs.filter((l) => l.task_id === task && l.log_date === day));
      const state = data.sheet?.status;
      const locked = ['Submitted', 'Approved'].includes(state);
      return (
        <Card title={`Week of ${formatDate(data.week_start)}`} flush action={<span className="flex items-center gap-1"><Button small kind="quiet" onClick={() => setWeek(move(data.week_start, -7))}>Previous</Button><Button small kind="quiet" disabled={move(data.week_start, 7) > localDay()} onClick={() => setWeek(move(data.week_start, 7))}>Next</Button></span>}>
          {state === 'Returned' && <p className="mx-4 mb-3 rounded-md bg-amber-tint px-3 py-2 text-amber">Returned: {data.sheet.decision_note}</p>}
          {tasks.length ? <Table columns={['Task', ...days.map((d) => formatDay(d)), 'Total']}>{tasks.map((t) => <tr key={t.task_id}><td className="table-cell min-w-44"><button type="button" className="text-left font-medium hover:underline" onClick={() => open(t.task_id)}>{t.task_title}</button><span className="block text-sm text-muted">{t.project_name}</span></td>{days.map((d) => <td key={d} className="table-cell tabular-nums">{hours(t.task_id, d) ? Number(hours(t.task_id, d).toFixed(2)) : <span className="text-[#a9b5b1]">0</span>}</td>)}<td className="table-cell font-medium tabular-nums">{formatHours(total(data.logs.filter((l) => l.task_id === t.task_id)))}</td></tr>)}</Table> : <Empty>No time is logged in this week. Log time in a task.</Empty>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"><span>Total {formatHours(total(data.logs))} {state && <Badge>{state}</Badge>}</span>{locked ? <span className="text-sm text-muted">This week is locked.</span> : <Button disabled={!data.logs.length} onClick={() => run(() => api.post('/timesheets', { week_start: data.week_start }), 'Sent for approval.').then(query.reload)}>Submit week</Button>}</div>
        </Card>);
    }}</Loaded>
  );
}
function Leave() {
  const { run } = useFeedback();
  const query = useApi('/leave');
  const [asking, setAsking] = useState(false);
  return (
    <Card title="My leave" flush action={<Button small onClick={() => setAsking(true)}>Request leave</Button>}><p className="px-4 pb-3 text-muted">Approved leave lowers your available hours in workload and sprint planning, and sets your status to On Leave.</p>
      <Loaded query={query}>{(list) => (list.length ? <Table columns={['Days', 'Note', 'Status', '']}>{list.map((l) => <tr key={l.leave_id}><td className="table-cell whitespace-nowrap">{formatDate(l.start_date)} to {formatDate(l.end_date)}</td><td className="table-cell">{l.note || '-'}{l.decision_note && <p className="text-sm text-muted">Answer: {l.decision_note}</p>}</td><td className="table-cell"><Badge tone={l.status === 'Pending' ? 'warn' : undefined}>{l.status}</Badge></td><td className="table-cell text-right">{['Pending', 'Approved'].includes(l.status) && l.end_date >= localDay() && <Button small kind="quiet" onClick={() => run(() => api.delete(`/leave/${l.leave_id}`), 'Leave cancelled.').then(query.reload)}>Cancel leave</Button>}</td></tr>)}</Table> : <Empty>You have not asked for leave.</Empty>)}</Loaded>
      {asking && <FormDialog title="Request leave" submitLabel="Send request" onClose={() => setAsking(false)} fields={[{ name: 'start_date', label: 'First day', type: 'date', required: true }, { name: 'end_date', label: 'Last day', type: 'date', required: true }, { name: 'note', label: 'Note', optional: true, nullable: true, wide: true, hint: 'Your approver can read this. Leave out private details.' }]} onSubmit={async (d) => { await api.post('/leave', d); setAsking(false); query.reload(); }} />}</Card>
  );
}
function Approve() {
  const { run } = useFeedback();
  const query = useApi('/time-approvals');
  const [returning, setReturning] = useState(null);
  const decide = (path, data) => api.post(`${path}/decision`, data);
  const approve = (path) => run(() => decide(path, { approved: true }), 'Approved.').then(query.reload);
  const buttons = (path, label) => <span className="flex gap-2"><Button small onClick={() => approve(path)}>Approve</Button><Button small kind="outline" onClick={() => setReturning({ path, label })}>{label}</Button></span>;
  return (
    <Loaded query={query}>{({ timesheets, leave }) => (
      <div className="grid gap-4">
        <Card title="Timesheets">{timesheets.length ? <ul className="divide-y divide-line">{timesheets.map((s) => <li key={s.timesheet_id} className="py-3 first:pt-0"><div className="flex flex-wrap items-center justify-between gap-3"><p><span className="font-medium">{s.full_name}</span>, week of {formatDate(s.week_start)}, {formatHours(s.total_hours)}</p>{buttons(`/timesheets/${s.timesheet_id}`, 'Return')}</div><details className="mt-1 text-sm"><summary className="cursor-pointer text-muted">Show {plural(s.logs.length, 'entry', 'entries')}</summary><ul className="mt-1">{s.logs.map((l) => <li key={l.time_log_id}>{formatDay(l.log_date)}: {l.task_title}, {formatHours(l.hours)}{l.note && ` (${l.note})`}</li>)}</ul></details></li>)}</ul> : <p className="text-muted">No timesheets are waiting.</p>}</Card>
        <Card title="Leave">{leave.length ? <ul className="divide-y divide-line">{leave.map((l) => <li key={l.leave_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"><div><p><span className="font-medium">{l.full_name}</span>, {formatDate(l.start_date)} to {formatDate(l.end_date)}</p>{l.note && <p className="text-muted">{l.note}</p>}{l.tasks_due.length > 0 && <p className="text-sm text-amber">Due in this time: {l.tasks_due.map((t) => t.task_title).join(', ')}</p>}</div>{buttons(`/leave/${l.leave_id}`, 'Reject')}</li>)}</ul> : <p className="text-muted">No leave requests are waiting.</p>}</Card>
        {returning && <FormDialog title={`${returning.label} with a reason`} submitLabel={returning.label} onClose={() => setReturning(null)} fields={[{ name: 'note', label: 'Reason', type: 'textarea', required: true, requiredMessage: 'Give a reason.' }]} onSubmit={async (d) => { await decide(returning.path, { approved: false, ...d }); setReturning(null); query.reload(); }} />}
      </div>)}</Loaded>
  );
}
const TABS = [{ id: 'week', label: 'Timesheet' }, { id: 'leave', label: 'Leave' }, { id: 'approve', label: 'To approve' }];
export default function TimeLeave() {
  const tab = useTab(TABS);
  return <><PageHeader title="Time and leave" /><Tabs tabs={TABS} active={tab} base="/time" />{{ week: <Week />, leave: <Leave />, approve: <Approve /> }[tab]}</>;
}
