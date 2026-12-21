import { Burndown } from '../charts';
import { useState } from 'react';
import useApi from '../../hooks/useApi';
import { useWorkspace } from '../../context/WorkspaceContext';
import { Status } from '../look';
import { TaskLine } from '../TaskList';
import { Badge, Button, Card, Empty, Loaded, Progress } from '../ui';
import { TASK_STATUSES } from '../../utils/options';
import { formatDate, formatDay } from '../../utils/format';

/** The tasks of each status, soonest first. */
function Panels({ project }) {
  const query = useApi(`/projects/${project.project_id}/tasks`, { reloadOn: 'tasks' });
  const { createTask } = useWorkspace();
  const [all, setAll] = useState({});
  const isLead = ['lead', 'manage'].includes(project.level);
  const closed = ['Completed', 'Cancelled'].includes(project.status);
  const byDue = (a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999');
  return (
    <Loaded query={query}>{(tasks) => <div className="mb-4 grid gap-4 md:grid-cols-2">{TASK_STATUSES.map((s) => {
      const list = (tasks || []).filter((t) => t.status === s).sort(s === 'Completed' ? (a, b) => byDue(b, a) : byDue);
      return (
        <Card key={s} title={<Status status={s} />} action={<span className="text-muted">{list.length}</span>}>
          {(all[s] ? list : list.slice(0, 5)).map((t) => <TaskLine key={t.task_id} task={t} showProject={false} />)}{!list.length && <p className="text-muted">No tasks.</p>}
          <div className="mt-1 -ml-3 flex">{!closed && (isLead || s === 'Pending') && <Button small kind="quiet" onClick={() => createTask({ projectId: project.project_id, preset: { status: s } })}>Add task</Button>}{list.length > 5 && !all[s] && <Button small kind="quiet" onClick={() => setAll({ ...all, [s]: true })}>Show {list.length - 5} more</Button>}</div>
        </Card>
      );
    })}</div>}</Loaded>
  );
}
export default function Overview({ project: p }) {
  const isClient = p.level === 'client';
  return (
    <>
      {!isClient && <Panels project={p} />}
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="grid gap-4">
          <Card title="Progress"><Progress value={p.progress} label="Project progress" />{!isClient && (p.burndown.length ? <div className="mt-5"><p className="mb-2 text-sm text-muted">Open tasks over time, out of all tasks now in the project</p><Burndown data={p.burndown} /></div> : <p className="mt-4 text-muted">Add tasks and project dates to see a progress chart.</p>)}</Card>
        </div>
        <div className="grid gap-4">
          <Card title="About"><p className="whitespace-pre-wrap">{p.description || 'No description.'}</p>{p.objectives && <><h3 className="mt-4 mb-1 font-semibold">Objectives</h3><ul className="list-disc space-y-0.5 pl-5">{p.objectives.split('\n').filter(Boolean).map((o) => <li key={o}>{o}</li>)}</ul></>}
            <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2"><div><dt className="text-sm text-muted">Dates</dt><dd>{formatDate(p.start_date)} to {formatDate(p.end_date)}</dd></div><div><dt className="text-sm text-muted">Category</dt><dd>{p.category}</dd></div>{!isClient && <><div><dt className="text-sm text-muted">Priority</dt><dd><Badge>{p.priority}</Badge></dd></div><div><dt className="text-sm text-muted">Client</dt><dd>{p.client_name || 'None'}</dd></div><div><dt className="text-sm text-muted">Waiting for another task</dt><dd>{p.blocked_tasks}</dd></div></>}</dl></Card>
          <Card title={isClient ? 'Approved milestones' : 'Milestones'}>{p.milestones.length ? <ul className="space-y-2">{p.milestones.map((m) => <li key={m.milestone_id} className="flex items-center justify-between gap-3"><span>{m.title}<span className="block text-sm text-muted">{formatDay(m.due_date)}</span></span><Badge>{m.status}</Badge></li>)}</ul> : <Empty>No milestones yet.</Empty>}</Card>
        </div>
      </div>
    </>
  );
}
