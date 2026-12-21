/** Parts of the task panel: custom fields, suggested subtasks, moving dates, history and commits. */
import { useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { Button, Modal, SourceNote, Table } from './ui';
import { formatDateTime, formatDay, plural } from '../utils/format';

export function CustomFields({ task, onSaved }) {
  const { run } = useFeedback();
  const save = (field, value) => run(() => api.put(`/tasks/${task.task_id}/fields/${field.field_id}`, { value })).then(onSaved);
  return (
    <div className="grid gap-3 sm:grid-cols-2">{task.custom_fields.map((f) => (
      <label key={f.field_id} className="text-sm font-medium">{f.name}
        {f.field_type === 'Choice'
          ? <select className="input mt-1 py-1" disabled={!task.can_work} value={f.value || ''} onChange={(e) => save(f, e.target.value)}><option value="">Not set</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
          : <input key={f.value} className="input mt-1 py-1" disabled={!task.can_work} type={{ Number: 'number', Date: 'date' }[f.field_type] || 'text'} step="any" defaultValue={f.value || ''} onBlur={(e) => e.target.value !== (f.value || '') && save(f, e.target.value)} />}
      </label>))}</div>
  );
}

export function Breakdown({ task, onAdded }) {
  const { can } = useAuth();
  const { run } = useFeedback();
  const [result, setResult] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [busy, setBusy] = useState(false);
  if (!can('ai.use') || task.status === 'Completed') return null;
  const ask = async () => { setBusy(true); await run(async () => { const found = await api.post(`/ai/tasks/${task.task_id}/breakdown`); setResult(found); setChosen(new Set(found.subtasks)); }); setBusy(false); };
  const add = async () => { setBusy(true); if (await run(async () => { for (const title of result.subtasks.filter((s) => chosen.has(s))) await api.post(`/tasks/${task.task_id}/subtasks`, { title }); }, 'Subtasks added.')) setResult(null); setBusy(false); onAdded(); };
  if (!result) return <div className="mt-2"><Button small kind="quiet" busy={busy} onClick={ask}>Suggest subtasks</Button></div>;
  return (
    <div className="mt-3 rounded-md bg-tint p-3">
      {result.subtasks.length ? result.subtasks.map((s) => <label key={s} className="flex items-start gap-2 py-0.5"><input type="checkbox" className="check" checked={chosen.has(s)} onChange={() => setChosen((all) => { const next = new Set(all); if (!next.delete(s)) next.add(s); return next; })} />{s}</label>) : <p>There is nothing to add.</p>}
      <div className="my-2"><SourceNote source={result.source} /></div><div className="flex gap-2"><Button small busy={busy} disabled={!chosen.size || busy} onClick={add}>Add {plural(chosen.size, 'subtask')}</Button><Button small kind="quiet" onClick={() => setResult(null)}>Cancel</Button></div>
    </div>
  );
}

export function ShiftDates({ task, onClose, onSaved }) {
  const { run } = useFeedback();
  const [due, setDue] = useState(task.due_date);
  const [plan, setPlan] = useState(null);
  const call = (apply) => api.post(`/tasks/${task.task_id}/shift`, { due_date: due, apply });
  const pick = (value) => { setDue(value); setPlan(null); };
  return (
    <Modal title="Move dates" onClose={onClose} wide>
      <p className="mb-4 text-muted">Give this task a new due date. Tasks that wait for it move too, if they would start too early.</p>
      <div className="flex flex-wrap items-end gap-2"><label className="text-sm font-medium">New due date<input type="date" className="input mt-1" value={due} onChange={(e) => pick(e.target.value)} /></label><Button kind="outline" disabled={!due || due === task.due_date} onClick={() => run(async () => setPlan(await call(false)))}>Show what changes</Button></div>
      {plan && <div className="mt-5">
        {plan.changes.length ? <Table columns={['Task', 'Now', 'New dates']}>{plan.changes.map((c) => <tr key={c.task_id}><td className="table-cell font-medium">{c.task_title}</td><td className="table-cell whitespace-nowrap text-muted">{formatDay(c.old_start)} to {formatDay(c.old_due)}</td><td className="table-cell whitespace-nowrap">{formatDay(c.start_date)} to {formatDay(c.due_date)}</td></tr>)}</Table> : <p>No other task has to move.</p>}
        {plan.warning && <p className="mt-3 rounded-md bg-danger-tint px-3 py-2 text-danger">{plan.warning}</p>}
        <div className="mt-5 flex justify-end gap-2"><Button kind="quiet" onClick={onClose}>Cancel</Button><Button onClick={() => run(() => call(true), 'Dates moved.').then((ok) => { if (ok) { onSaved(); onClose(); } })}>Move {plural(plan.changes.length + 1, 'task')}</Button></div></div>}
    </Modal>
  );
}

export function TaskHistory({ task }) {
  const [all, setAll] = useState(false);
  const shown = all ? task.history : task.history.slice(0, 4);
  return (
    <>
      {task.commits.length > 0 && <ul className="mb-3 space-y-1">{task.commits.map((c) => <li key={c.commit_id} className="text-sm"><code className="mr-1.5 rounded bg-canvas px-1">{c.sha.slice(0, 7)}</code>{c.url ? <a className="text-brand-dark underline" href={c.url} target="_blank" rel="noreferrer">{c.message}</a> : c.message}{c.author && <span className="text-muted">, {c.author}</span>}</li>)}</ul>}
      <ul className="space-y-1.5 text-sm">{shown.map((h) => <li key={h.history_id}><span className="font-medium">{h.full_name || { Automation: 'An automation', GitHub: 'GitHub' }[h.source] || 'Someone'}</span> changed {h.field}{h.field === 'description' ? '' : <> from <span className="text-muted">{h.old_value || 'empty'}</span> to <span>{h.new_value || 'empty'}</span></>}<span className="text-muted">, {formatDateTime(h.created_at)}</span></li>)}</ul>
      {!task.history.length && <p className="text-muted">No changes yet.</p>}
      {task.history.length > 4 && <Button small kind="quiet" className="mt-1" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${task.history.length}`}</Button>}
    </>
  );
}
