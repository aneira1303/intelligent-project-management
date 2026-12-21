import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog from '../components/FormDialog';
import TaskList from '../components/TaskList';
import { Button, Card, Empty, Loaded, PageHeader } from '../components/ui';
import { formatDate, formatMoney } from '../utils/format';

function ProjectApprovals() {
  const query = useApi('/projects');
  const { run } = useFeedback();
  const [rejecting, setRejecting] = useState(null);
  const approve = async (p) => { if (await run(() => api.post(`/projects/${p.project_id}/decision`, { approved: true }), `${p.project_name} is approved.`)) query.reload(); };
  return (
    <Card title="Projects waiting for approval" className="mb-4"><Loaded query={query}>{(all) => { const waiting = all.filter((p) => p.approval_status === 'Submitted'); return waiting.length ? <ul className="divide-y divide-line">{waiting.map((p) => (
      <li key={p.project_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"><div><Link className="font-medium hover:underline" to={`/projects/${p.project_id}`}>{p.project_name}</Link><p className="text-sm text-muted">{p.manager_name}. {formatDate(p.start_date)} to {formatDate(p.end_date)}.{p.budget !== undefined && ` Budget ${formatMoney(p.budget)}.`}</p></div><div className="flex gap-2"><Button small onClick={() => approve(p)}>Approve</Button><Button small kind="outline" onClick={() => setRejecting(p)}>Reject</Button></div></li>))}</ul> : <Empty>No projects are waiting.</Empty>; }}</Loaded>
      {rejecting && <FormDialog title={`Reject ${rejecting.project_name}`} submitLabel="Reject project" onClose={() => setRejecting(null)} fields={[{ name: 'note', label: 'Reason', type: 'textarea', required: true, requiredMessage: 'Give a reason, so the manager knows what to change.' }]} onSubmit={async (d) => { await api.post(`/projects/${rejecting.project_id}/decision`, { approved: false, ...d }); setRejecting(null); query.reload(); }} />}</Card>
  );
}
function ChangeApprovals() {
  const query = useApi('/changes');
  const { run } = useFeedback();
  const [rejecting, setRejecting] = useState(null);
  const decide = (c, data) => api.post(`/changes/${c.change_id}/decision`, data);
  return (
    <Card title="Change requests" className="mb-4"><Loaded query={query}>{(list) => (list.length ? <ul className="divide-y divide-line">{list.map((c) => (
      <li key={c.change_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"><div className="max-w-2xl"><p className="font-medium">{c.title}</p><p className="text-sm text-muted">{c.project_name}, asked by {c.requested_by_name}.{c.new_end_date && ` End date ${formatDate(c.end_date)} to ${formatDate(c.new_end_date)}.`}{Number(c.budget_change) !== 0 && ` Budget ${c.budget_change > 0 ? '+' : ''}${formatMoney(c.budget_change)}.`}</p><p className="text-sm">{c.reason}</p></div>
        <div className="flex gap-2"><Button small onClick={() => run(() => decide(c, { approved: true }), 'Change approved. The project is updated.').then(query.reload)}>Approve</Button><Button small kind="outline" onClick={() => setRejecting(c)}>Reject</Button></div></li>))}</ul> : <Empty>No change requests are waiting.</Empty>)}</Loaded>
      {rejecting && <FormDialog title={`Reject ${rejecting.title}`} submitLabel="Reject change" onClose={() => setRejecting(null)} fields={[{ name: 'note', label: 'Reason', type: 'textarea', required: true, requiredMessage: 'Give a reason.' }]} onSubmit={async (d) => { await decide(rejecting, { approved: false, ...d }); setRejecting(null); query.reload(); }} />}</Card>
  );
}
export default function Approvals() {
  const { can } = useAuth();
  const reviews = useApi('/reviews', { reloadOn: 'tasks' });
  return <><PageHeader title="Approvals" text="Open a task to approve it or ask for changes." />{can('projects.approve') && <><ProjectApprovals /><ChangeApprovals /></>}<Card title="Tasks ready for review" flush><Loaded query={reviews}>{(tasks) => <TaskList tasks={tasks} empty="No tasks are waiting for review." />}</Loaded></Card></>;
}
