import { useState } from 'react';
import { api } from '../../services/api';
import { emit } from '../../services/live';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { BarList, Burndown } from '../charts';
import FormDialog from '../FormDialog';
import { useOpenTask } from '../TaskDrawer';
import { Badge, Button, Card, Empty, Loaded, Modal, People, Progress } from '../ui';
import { dueLabel, formatDay, formatHours, localDay, plural } from '../../utils/format';

function TaskRows({ tasks, selected, onSelect, empty }) {
  const open = useOpenTask();
  if (!tasks.length) return <p className="px-4 pb-4 text-muted">{empty}</p>;
  return <ul className="divide-y divide-line border-t border-line">{tasks.map((t) => <li key={t.task_id} className="flex items-center gap-3 px-4 py-2">{onSelect && <input type="checkbox" className="check" aria-label={`Select ${t.task_title}`} checked={selected.has(t.task_id)} onChange={() => onSelect(t.task_id)} />}<button type="button" className="min-w-0 flex-1 text-left hover:underline" onClick={() => open(t.task_id)}>{t.task_title}<span className="block text-sm text-muted">{formatHours(t.estimated_hours)}, {dueLabel(t.due_date).replace(/^D/, "d").replace(/^N/, "n")}</span></button><Badge>{t.status}</Badge><span className="hidden sm:block"><People people={t.assignees} /></span></li>)}</ul>;
}

function AiPlan({ project, sprint, onClose, onApply }) {
  const { run } = useFeedback();
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const ask = async () => { setBusy(true); await run(async () => setPlan(await api.post(`/ai/projects/${project.project_id}/sprints/${sprint.sprint_id}/plan`))); setBusy(false); };
  return (
    <Modal title={`Plan ${sprint.name}`} onClose={onClose} wide>
      <p className="text-muted">Picks the most useful tasks that fit the hours of the team. It counts leave, keeps 20% free for other work, and never takes a task without the tasks it waits for.</p>
      {!plan ? <Button className="mt-4" busy={busy} onClick={ask}>Suggest tasks</Button> : (
        <><p className="mt-4 font-medium">{formatHours(plan.hours)} of work for {formatHours(plan.capacity)} of time</p>
          <ul className="mt-2 divide-y divide-line">{plan.tasks.map((t) => <li key={t.task_id} className="flex justify-between gap-3 py-1.5"><span>{t.task_title}<span className="block text-sm text-muted">{t.assignees.join(', ') || 'Nobody yet'}</span></span><span className="whitespace-nowrap">{formatHours(t.hours)}</span></li>)}{!plan.tasks.length && <li className="py-2 text-muted">No open task fits. The people assigned have no hours left.</li>}</ul>
          {plan.skipped.length > 0 && <><h3 className="mt-4 font-semibold">Left out</h3><ul className="list-disc pl-5 text-sm">{plan.skipped.map((s) => <li key={s.task_id}>{s.task_title}: {s.reason.toLowerCase()}</li>)}</ul></>}
          <div className="mt-5 flex justify-end gap-2"><Button kind="quiet" onClick={onClose}>Cancel</Button><Button disabled={!plan.tasks.length} onClick={() => onApply(plan.tasks.map((t) => t.task_id))}>Add {plural(plan.tasks.length, 'task')}</Button></div></>)}
    </Modal>
  );
}

export default function Sprints({ project, canEdit }) {
  const { can } = useAuth();
  const { run, confirm } = useFeedback();
  const base = `/projects/${project.project_id}/sprints`;
  const query = useApi(base, { reloadOn: 'tasks' });
  const [selected, setSelected] = useState(new Set());
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const act = async (action, success) => { const ok = await run(action, success); if (ok) { query.reload(); emit('tasks'); } return ok; };
  const pick = (id) => setSelected((all) => { const next = new Set(all); if (!next.delete(id)) next.add(id); return next; });
  const move = (id, tasks, success) => act(() => api.post(`${base}/${id}/tasks`, { task_ids: tasks }), success).then((ok) => { if (ok) { setSelected(new Set()); close(); } });
  return (
    <Loaded query={query}>{({ sprints, tasks, velocity, burndown }) => {
      const active = sprints.find((s) => s.status === 'Active');
      const planned = sprints.filter((s) => s.status === 'Planned');
      const done = sprints.filter((s) => s.status === 'Completed');
      const inSprint = (id) => tasks.filter((t) => (t.sprint_id || null) === id);
      const backlog = tasks.filter((t) => t.status !== 'Completed' && (!t.sprint_id || done.some((s) => s.sprint_id === t.sprint_id)));
      const selection = canEdit ? { selected, onSelect: pick } : {};
      return (
        <div className="grid gap-4">
          {canEdit && <div className="flex flex-wrap items-center gap-2"><Button onClick={() => setDialog({ kind: 'edit', sprint: {} })}>New sprint</Button>{selected.size > 0 && <select className="input w-auto" aria-label="Move selected tasks" value="" onChange={(e) => move(e.target.value, [...selected], 'Tasks moved.')}><option value="">Move {plural(selected.size, 'task')} to…</option>{[active, ...planned].filter(Boolean).map((s) => <option key={s.sprint_id} value={s.sprint_id}>{s.name}</option>)}<option value="0">Backlog</option></select>}</div>}
          {active ? (
            <Card title={active.name} flush action={canEdit && <Button small kind="outline" onClick={() => setDialog({ kind: 'complete', sprint: active })}>Complete sprint</Button>}>
              <div className="grid gap-4 px-4 pb-4 lg:grid-cols-2"><div><p className="text-muted">{active.goal || 'No goal set.'}</p><p className="mt-1 text-sm">{formatDay(active.start_date)} to {formatDay(active.end_date)}</p><div className="mt-4"><Progress label="Sprint progress" value={active.hours ? (active.done_hours / active.hours) * 100 : 0} /></div><p className="mt-1 text-sm text-muted">{formatHours(active.done_hours)} of {formatHours(active.hours)} done{velocity !== null && `. Recent sprints finished ${formatHours(velocity)} on average`}.</p></div><Burndown data={burndown} name="Hours left" /></div>
              <TaskRows tasks={inSprint(active.sprint_id)} empty="This sprint has no tasks." {...selection} />
            </Card>) : <div className="card"><Empty>No sprint is active.{planned.length ? ' Start a planned one when you are ready.' : ' Create one to plan the next weeks.'}</Empty></div>}
          {planned.map((s) => (
            <Card key={s.sprint_id} title={s.name} flush action={canEdit && <span className="flex flex-wrap justify-end gap-1">{can('ai.insights') && <Button small kind="outline" onClick={() => setDialog({ kind: 'ai', sprint: s })}>Plan with AI</Button>}<Button small onClick={() => act(() => api.post(`${base}/${s.sprint_id}/start`), `${s.name} has started.`)}>Start</Button><Button small kind="quiet" onClick={() => setDialog({ kind: 'edit', sprint: s })}>Edit</Button><Button small kind="quiet" onClick={async () => { if (await confirm({ title: `Delete ${s.name}?`, text: 'Its tasks go back to the backlog.', action: 'Delete sprint' })) act(() => api.delete(`${base}/${s.sprint_id}`)); }}>Delete</Button></span>}>
              <p className="px-4 pb-3 text-sm text-muted">{formatDay(s.start_date)} to {formatDay(s.end_date)}, {formatHours(s.hours)} planned{velocity !== null && `. Recent average: ${formatHours(velocity)}`}</p><TaskRows tasks={inSprint(s.sprint_id)} empty="Select tasks from the backlog and move them here." {...selection} /></Card>))}
          <Card title={`Backlog (${backlog.length})`} flush><TaskRows tasks={backlog} empty="The backlog is empty." {...selection} /></Card>
          {done.length > 0 && <Card title="Completed hours per sprint"><BarList label="Completed hours" unit=" h" data={done.map((s) => ({ name: s.name, value: s.completed_hours }))} /><p className="text-sm text-muted">Planned at the start: {done.map((s) => `${s.name} ${formatHours(s.committed_hours)}`).join(', ')}.</p></Card>}
          {dialog?.kind === 'edit' && <FormDialog title={dialog.sprint.sprint_id ? 'Edit sprint' : 'New sprint'} submitLabel="Save sprint" onClose={close} values={dialog.sprint.sprint_id ? dialog.sprint : { name: `Sprint ${sprints.length + 1}`, start_date: localDay() }} onSubmit={async (d) => { await (dialog.sprint.sprint_id ? api.put(`${base}/${dialog.sprint.sprint_id}`, d) : api.post(base, d)); close(); query.reload(); }}
            fields={[{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'start_date', label: 'Start date', type: 'date', required: true }, { name: 'end_date', label: 'End date', type: 'date', required: true }, { name: 'goal', label: 'Goal', type: 'textarea', optional: true, nullable: true }]} />}
          {dialog?.kind === 'complete' && <FormDialog title={`Complete ${dialog.sprint.name}`} submitLabel="Complete sprint" onClose={close} fields={[{ name: 'move_to', label: 'Move unfinished tasks to', type: 'select', number: true, nullable: true, wide: true, empty: 'Backlog', options: planned.map((s) => ({ value: s.sprint_id, label: s.name })) }]} onSubmit={async (d) => { await api.post(`${base}/${dialog.sprint.sprint_id}/complete`, d); close(); query.reload(); emit('tasks'); }} />}
          {dialog?.kind === 'ai' && <AiPlan project={project} sprint={dialog.sprint} onClose={close} onApply={(ids) => move(dialog.sprint.sprint_id, ids, 'Tasks added to the sprint.')} />}
        </div>);
    }}</Loaded>
  );
}
