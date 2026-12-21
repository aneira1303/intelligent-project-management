/** Late tasks. Leaders can remind everyone at once, and the people doing a task can explain the delay. */
import { useState } from 'react';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { plural } from '../utils/format';
import DelayDialog from './DelayDialog';
import FormDialog from './FormDialog';
import { Avatar } from './look';
import TaskList from './TaskList';
import { Button, Empty, Loaded, Modal } from './ui';

function Results({ outcome, onClose }) {
  const sent = outcome.results.filter((r) => r.sent).length;
  return (
    <Modal title={!outcome.results.length ? 'Nobody to remind' : sent === outcome.results.length ? 'Reminders sent' : `Sent to ${sent} of ${outcome.results.length}`} onClose={onClose}>
      {!outcome.results.length && <p>None of these tasks has somebody assigned, or they are all waiting for review.</p>}
      <ul className="grid gap-3">{outcome.results.map((r) => <li key={r.user_id} className="flex items-center gap-3"><Avatar name={r.full_name} size={36} plain /><span className="min-w-0 flex-1"><span className="font-semibold">{r.full_name}</span> <span className="text-muted">{plural(r.tasks, 'task')}</span>
        <span className={`block text-sm ${r.sent ? 'text-good' : 'text-danger'}`}>{r.sent ? 'Email sent' : `Shown under the bell only. ${r.reason}`}</span></span></li>)}</ul>
      <div className="mt-6 flex justify-end"><Button onClick={onClose}>Done</Button></div>
    </Modal>
  );
}

export default function Overdue() {
  const { user } = useAuth();
  const { projects } = useWorkspace();
  const leads = projects.some((p) => p.can_lead);
  const query = useApi('/tasks', { params: { scope: leads ? 'all' : 'mine', status: 'open' }, reloadOn: 'tasks' });
  const [dialog, setDialog] = useState(null);
  return (
    <Loaded query={query}>{(all) => {
      const late = (all || []).filter((t) => t.is_overdue && projects.some((p) => p.project_id === t.project_id && p.status === 'Active')).sort((a, b) => a.due_date.localeCompare(b.due_date));
      const led = late.filter((t) => projects.find((p) => p.project_id === t.project_id)?.can_lead);
      const mine = late.filter((t) => t.assignees.some((a) => a.user_id === user.user_id));
      return (
        <>
          <section className="card mb-4 flex flex-wrap items-center gap-4 px-5 py-4">
            <p className="min-w-0 flex-1">{late.length ? <><strong className="text-danger">{plural(late.length, 'task')} overdue.</strong> The people doing them get an email on the first three days and then once a week{leads ? ', and managers and team leaders get a daily list' : ''}.</> : 'Nothing is overdue.'}</p>
            {led.length > 0 && <Button onClick={() => setDialog({ kind: 'remind' })}>Remind everyone now</Button>}
            {mine.length === 1 && <Button kind="outline" onClick={() => setDialog({ kind: 'delay', task: mine[0] })}>Explain the delay</Button>}
          </section>
          <div className="card">{late.length ? <TaskList tasks={late} sortable /> : <Empty>{leads ? 'No task in your projects is late.' : 'None of your tasks is late.'}</Empty>}</div>
          {mine.length > 1 && <p className="mt-3 text-[15px] text-muted">To explain why a task of yours is late, open it and choose Explain the delay.</p>}
          {dialog?.kind === 'remind' && <FormDialog title={`Remind the people doing ${plural(led.length, 'late task')}`} submitLabel="Send reminders" values={{}} onClose={() => setDialog(null)}
            fields={[{ name: 'message', label: 'Message', type: 'textarea', optional: true, nullable: true, hint: 'Each person gets one email listing their own late tasks, below your message.' }]}
            onSubmit={async (data) => setDialog({ kind: 'done', outcome: await api.post('/reminders/overdue', { ...data, task_ids: led.map((t) => t.task_id) }) })} />}
          {dialog?.kind === 'done' && <Results outcome={dialog.outcome} onClose={() => setDialog(null)} />}
          {dialog?.kind === 'delay' && <DelayDialog task={dialog.task} onClose={() => setDialog(null)} />}
        </>
      );
    }}</Loaded>
  );
}
