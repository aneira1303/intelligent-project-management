/** Everything about one task. Opens on any page when the address contains ?open=<task id>. */
import { useEffect, useRef, useState } from 'react';
import { Drawer } from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import { Link, useSearchParams } from 'react-router-dom';
import { api, download } from '../services/api';
import { emit, joinProject } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { dueLabel, formatDate, formatDay, formatHours, formatSize, localDay, timeAgo } from '../utils/format';
import { TASK_STATUSES } from '../utils/options';
import { useWorkspace } from '../context/WorkspaceContext';
import { Avatar, Icon, Priority, Ring } from './look';
import { EmailTaskButton } from './EmailTools';
import DelayDialog from './DelayDialog';
import MentionInput from './MentionInput';
import TaskDialog from './TaskDialog';
import { Breakdown, CustomFields, ShiftDates, TaskHistory } from './TaskExtras';
import { Badge, LabelChip, Button, IconAction, Loaded, Progress } from './ui';

const Section = ({ title, children }) => <section className="border-t border-line px-6 py-5"><h3 className="mb-2.5 text-[17px] font-semibold">{title}</h3>{children}</section>;

export function UploadButton({ url, onDone, label = 'Upload a file' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const { run } = useFeedback();
  const send = async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    if (await run(() => api.upload(url, file), 'File uploaded.')) onDone();
    setBusy(false);
  };
  return <><input ref={input} type="file" className="hidden" onChange={send} aria-hidden="true" tabIndex={-1} /><Button small kind="outline" busy={busy} onClick={() => input.current.click()}>{label}</Button></>;
}

function Content({ task, reload, close }) {
  const { user } = useAuth();
  const { run, confirm } = useFeedback();
  const { colorOf } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [shifting, setShifting] = useState(false);
  const [delay, setDelay] = useState(false);
  const [subtask, setSubtask] = useState('');
  const [comment, setComment] = useState('');
  const [time, setTime] = useState({ hours: '', log_date: localDay(), note: '' });
  const [note, setNote] = useState('');
  const base = `/tasks/${task.task_id}`;
  useEffect(() => joinProject(task.project_id), [task.project_id]);

  const act = async (action, success, undo) => { const ok = await run(action, success, undo); if (ok) { reload(); emit('tasks'); } return ok; };
  const siblings = useApi(task.can_edit ? `/projects/${task.project_id}/tasks` : null);
  const choices = (siblings.data || []).filter((t) => t.task_id !== task.task_id && !task.dependencies.some((d) => d.task_id === t.task_id));
  const running = task.time_logs.find((l) => l.user_id === user.user_id && l.started_at && !l.ended_at);
  const remove = async () => {
    if (await confirm({ title: 'Delete this task?', text: 'Its subtasks, comments, files and logged time are deleted too. This cannot be undone.', action: 'Delete task' })
      && await run(() => api.delete(base), 'Task deleted.')) { emit('tasks'); close(); }
  };
  const addComment = () => comment.trim() && act(() => api.post(`${base}/comments`, { body: comment })).then((ok) => ok && setComment(''));
  const review = (approved) => act(() => api.post(`${base}/review`, { approved, note: note || null }), approved ? 'Task approved.' : 'Sent back with your note.').then((ok) => ok && setNote(''));

  return (
    <>
      <header className="fixed-ink px-6 pt-4 pb-5" style={{ background: colorOf(task.project_id) }}>
        <div className="flex items-center gap-1"><Link to={`/projects/${task.project_id}`} className="mr-auto truncate rounded-md bg-white/55 px-3 py-2 font-semibold">{task.project_name}, T-{task.task_id}</Link>
          <button type="button" aria-pressed={task.watching} className="min-h-11 shrink-0 rounded-md px-3 font-semibold hover:bg-white/40" onClick={() => act(() => (task.watching ? api.delete(`${base}/watch`) : api.post(`${base}/watch`)), task.watching ? 'You no longer watch this task.' : 'You will hear about changes to this task.')}>{task.watching ? 'Stop watching' : 'Watch'}</button>
          <button type="button" aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-white/40" onClick={close}><Icon name="close" /></button></div>
        <h2 className="mt-3 text-[27px] leading-[1.2] font-bold">{task.task_title}</h2>
      </header>
      <div className="px-6 py-5">
        <fieldset className="grid grid-cols-2 gap-1 rounded-[14px] bg-canvas p-1 sm:grid-cols-4" disabled={!task.can_work}><legend className="sr-only">Status</legend>
          {TASK_STATUSES.map((s) => <label key={s} className="relative flex min-h-11 items-center justify-center gap-1.5 rounded-md text-sm font-medium whitespace-nowrap has-checked:bg-ink has-checked:text-panel has-disabled:not-has-checked:opacity-50 has-focus-visible:outline-3 has-focus-visible:outline-brand-dark"><input type="radio" name="task-status" className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed" checked={task.status === s} disabled={s === 'Completed' && !task.can_edit} onChange={() => { const before = task.status; act(() => api.post(`${base}/move`, { status: s }), `Moved to ${s}.`, async () => { await api.post(`${base}/move`, { status: before }); reload(); emit('tasks'); }); }} /><Ring status={s} />{s}</label>)}
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Priority level={task.priority} />
          {task.is_overdue && <Badge tone="bad">{dueLabel(task.due_date)}</Badge>}
          {Number(task.open_dependencies) > 0 && task.status !== 'Completed' && <Badge tone="warn">Waiting for another task</Badge>}
          {task.labels.map((l) => <LabelChip key={l.label_id} label={l} />)}
          {task.recurrence !== 'None' && <Badge>Repeats {task.recurrence.toLowerCase()}</Badge>}
        </div>
        {task.description && <p className="mt-3 whitespace-pre-wrap">{task.description}</p>}
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[15px]">
          <div><dt className="text-muted">Assigned to</dt><dd className="mt-1 grid gap-1.5">{task.assignees.map((a) => <span key={a.user_id} className="flex items-center gap-2"><Avatar name={a.full_name} size={30} plain />{a.full_name}</span>)}{!task.assignees.length && 'Nobody'}</dd></div>
          <div><dt className="text-muted">Dates</dt><dd>{formatDay(task.start_date)} to {formatDay(task.due_date)}</dd></div>
          <div><dt className="text-muted">Time</dt><dd>{formatHours(task.actual_hours)} of {formatHours(task.estimated_hours)} estimated</dd></div>
          <div><dt className="text-muted">Milestone</dt><dd>{task.milestone_title || 'None'}</dd></div>
          <div><dt className="text-muted">Sprint</dt><dd>{task.sprint_name || 'Backlog'}</dd></div>
          {task.required_skills && <div className="col-span-2"><dt className="text-muted">Skills needed</dt><dd>{task.required_skills}</dd></div>}
        </dl>
        {task.can_work && <div className="mt-4 flex flex-wrap gap-2">{task.is_overdue && task.assignees.some((a) => a.user_id === user.user_id) && <Button small onClick={() => setDelay(true)}>Explain the delay</Button>}<EmailTaskButton task={task} small={false} />{task.can_edit && <><Button small kind="outline" onClick={() => setEditing(true)}>Edit task</Button>{task.due_date && task.status !== 'Completed' && <Button small kind="outline" onClick={() => setShifting(true)}>Move dates</Button>}<Button small kind="quiet" className="text-danger!" onClick={remove}>Delete</Button></>}</div>}
      </div>

      {task.review_status === 'Changes Requested' && <div className="mx-6 mb-4 rounded-md bg-amber-tint px-3 py-2 text-amber">Changes requested: {task.review_note}</div>}
      {task.status === 'In Review' && task.can_edit && (
        <Section title="Review this work">
          <textarea className="input" rows={2} aria-label="Review note" placeholder="Note for the team. Needed if you ask for changes." value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-2 flex gap-2"><Button small onClick={() => review(true)}>Approve</Button><Button small kind="outline" disabled={!note.trim()} onClick={() => review(false)}>Ask for changes</Button></div>
        </Section>
      )}

      <Section title="Subtasks">
        {task.subtasks.length > 0 && <div className="mb-2"><Progress label="Subtasks done" value={(task.subtasks.filter((s) => s.is_done).length / task.subtasks.length) * 100} /></div>}
        <ul>
          {task.subtasks.map((s) => (
            <li key={s.subtask_id} className="flex items-center gap-2 py-0.5">
              <label className="flex flex-1 items-center gap-2"><input type="checkbox" className="check" checked={s.is_done} disabled={!task.can_work} onChange={(e) => act(() => api.patch(`${base}/subtasks/${s.subtask_id}`, { is_done: e.target.checked }))} /><span className={s.is_done ? 'text-muted line-through' : ''}>{s.title}</span></label>
              {task.can_work && <IconAction label={`Delete ${s.title}`} onClick={() => act(() => api.delete(`${base}/subtasks/${s.subtask_id}`))}><DeleteIcon fontSize="small" /></IconAction>}
            </li>
          ))}
        </ul>
        {task.can_work ? (
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (subtask.trim()) act(() => api.post(`${base}/subtasks`, { title: subtask })).then((ok) => ok && setSubtask('')); }}>
            <input className="input py-1.5" aria-label="New subtask" placeholder="Add a subtask" value={subtask} onChange={(e) => setSubtask(e.target.value)} /><Button small kind="outline" type="submit">Add</Button>
          </form>
        ) : !task.subtasks.length && <p className="text-muted">No subtasks.</p>}
        {task.can_work && <Breakdown task={task} onAdded={() => { reload(); emit('tasks'); }} />}
      </Section>

      {task.custom_fields.length > 0 && <Section title="Fields"><CustomFields task={task} onSaved={reload} /></Section>}

      <Section title="Waits for">
        <ul>{task.dependencies.map((d) => (
          <li key={d.dependency_id} className="flex items-center justify-between gap-2 py-0.5"><span>{d.task_title}</span><span className="flex items-center gap-1"><Badge>{d.status}</Badge>{task.can_edit && <IconAction label={`Remove ${d.task_title}`} onClick={() => act(() => api.delete(`${base}/dependencies/${d.dependency_id}`))}><DeleteIcon fontSize="small" /></IconAction>}</span></li>
        ))}</ul>
        {!task.dependencies.length && <p className="text-muted">This task can start at any time.</p>}
        {task.can_edit && choices.length > 0 && (
          <select className="input mt-2 py-1" aria-label="Add a task that must finish first" value="" onChange={(e) => act(() => api.post(`${base}/dependencies`, { depends_on_task_id: Number(e.target.value) }))}>
            <option value="">Add a task that must finish first</option>{choices.map((t) => <option key={t.task_id} value={t.task_id}>{t.task_title}</option>)}
          </select>
        )}
      </Section>

      <Section title="Time">
        {task.can_work && (
          <>
            <Button small kind={running ? 'primary' : 'outline'} onClick={() => act(() => api.post(running ? '/timer/stop' : `${base}/timer`), running ? 'Timer stopped and time saved.' : 'Timer started.').then(() => emit('timer'))}>{running ? 'Stop timer' : 'Start timer'}</Button>
            <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`${base}/time`, { ...time, hours: Number(time.hours), note: time.note || null }), 'Time logged.').then((ok) => ok && setTime({ ...time, hours: '', note: '' })); }}>
              <input className="input w-20 py-1" type="number" step="any" min="0" required aria-label="Hours" placeholder="Hours" value={time.hours} onChange={(e) => setTime({ ...time, hours: e.target.value })} />
              <input className="input w-38 py-1" type="date" required aria-label="Date" max={localDay()} value={time.log_date} onChange={(e) => setTime({ ...time, log_date: e.target.value })} />
              <input className="input w-auto min-w-24 flex-1 py-1" aria-label="Note" placeholder="Note" value={time.note} onChange={(e) => setTime({ ...time, note: e.target.value })} />
              <Button small kind="outline" type="submit">Log time</Button>
            </form>
          </>
        )}
        <ul className="mt-2 text-sm">{task.time_logs.slice(0, 8).map((l) => (
          <li key={l.time_log_id} className="flex items-center justify-between gap-2 py-0.5"><span>{formatDay(l.log_date)}, {l.full_name}{l.note && `: ${l.note}`}</span>
            <span className="flex items-center gap-1 tabular-nums">{l.started_at && !l.ended_at ? 'Running' : formatHours(l.hours)}{(l.user_id === user.user_id || task.can_edit) && (l.ended_at || !l.started_at) && <IconAction label="Delete time entry" onClick={() => act(() => api.delete(`${base}/time/${l.time_log_id}`))}><DeleteIcon fontSize="small" /></IconAction>}</span></li>
        ))}</ul>
        {!task.time_logs.length && <p className="mt-2 text-muted">No time logged yet.</p>}
      </Section>

      <Section title="Files">
        <ul className="mb-2">{task.attachments.map((f) => (
          <li key={f.attachment_id} className="flex items-center justify-between gap-2 py-0.5"><button type="button" className="truncate text-left text-brand-dark underline" onClick={() => run(() => download(`/files/${f.attachment_id}`))}>{f.original_name}</button>
            <span className="flex items-center gap-1 text-sm whitespace-nowrap text-muted">{formatSize(f.size_bytes)}{(f.uploaded_by === user.user_id || task.can_edit) && <IconAction label={`Delete ${f.original_name}`} onClick={() => act(() => api.delete(`/files/${f.attachment_id}`))}><DeleteIcon fontSize="small" /></IconAction>}</span></li>
        ))}</ul>
        <UploadButton url={`${base}/attachments`} onDone={() => { reload(); emit('tasks'); }} />
      </Section>

      <Section title="Comments">
        <ul className="space-y-3">{task.comments.map((c) => (
          <li key={c.comment_id} className="flex gap-2"><Avatar name={c.full_name} /><div className="min-w-0 flex-1"><p className="text-sm"><span className="font-semibold">{c.full_name}</span> <span className="text-muted">{timeAgo(c.created_at)}</span></p><p className="break-words whitespace-pre-wrap">{c.body}</p></div>
            {(c.user_id === user.user_id || task.can_edit) && <IconAction label="Delete comment" onClick={() => act(() => api.delete(`${base}/comments/${c.comment_id}`))}><DeleteIcon fontSize="small" /></IconAction>}</li>
        ))}</ul>
        <div className="mt-3 flex items-end gap-2"><MentionInput label="New comment" placeholder="Write a comment. Use @ to mention someone." people={task.people} value={comment} onChange={setComment} onEnter={addComment} /><Button small disabled={!comment.trim()} onClick={addComment}>Send</Button></div>
      </Section>
      <Section title="History"><TaskHistory task={task} /></Section>
      <p className="px-6 pb-6 text-sm text-muted">Created {formatDate(task.created_at)}</p>
      {delay && <DelayDialog task={task} onClose={() => { setDelay(false); reload(); }} />}
      {shifting && <ShiftDates task={task} onClose={() => setShifting(false)} onSaved={() => { reload(); emit('tasks'); }} />}
      {editing && <TaskDialog task={task} onClose={() => setEditing(false)} onSaved={reload} />}
    </>
  );
}

export default function TaskDrawer() {
  const [params, setParams] = useSearchParams();
  const id = params.get('open');
  const query = useApi(id ? `/tasks/${id}` : null, { reloadOn: 'tasks' });
  const close = () => setParams((current) => { const next = new URLSearchParams(current); next.delete('open'); return next; }, { replace: true });
  return (
    <Drawer anchor="right" open={Boolean(id)} onClose={close}>
      <div className="w-[min(100vw,34rem)]" aria-label="Task details">
        {id && !query.data && <div className="flex justify-end p-3"><IconAction label="Close" onClick={close}><Icon name="close" /></IconAction></div>}
        {id && <Loaded query={query}>{(task) => task && <Content key={task.task_id} task={task} reload={query.reload} close={close} />}</Loaded>}
      </div>
    </Drawer>
  );
}
export const useOpenTask = () => {
  const [, setParams] = useSearchParams();
  return (id) => setParams((current) => { const next = new URLSearchParams(current); next.set('open', id); return next; });
};
