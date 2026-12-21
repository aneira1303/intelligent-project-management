/** Creates or edits a task. Can fill itself in from a sentence and suggest people and a due date. */
import { useState } from 'react';
import { api, errorMessage } from '../services/api';
import { emit } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { PRIORITIES } from '../utils/options';
import { formatDate, plural } from '../utils/format';
import { SEND_FIELD } from './EmailTools';
import FormDialog from './FormDialog';
import { Button, Loading, Modal } from './ui';

function Draft({ form, projectId, onProject }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const fill = async () => {
    setBusy(true);
    try {
      const draft = await api.post('/ai/parse-task', { text, project_id: projectId || null });
      form.setValue('task_title', draft.task_title);
      form.setValue('priority', draft.priority);
      if (draft.description) form.setValue('description', draft.description);
      if (draft.due_date) form.setValue('due_date', draft.due_date);
      if (draft.estimated_hours) form.setValue('estimated_hours', draft.estimated_hours);
      if (draft.project_id && draft.project_id !== projectId) onProject(draft.project_id, form.getValues(), draft.assignee);
      else if (draft.assignee) form.setValue('assignee_ids', [String(draft.assignee.user_id)]);
      setResult({ notes: draft.warnings, ok: true });
    } catch (error) { setResult({ notes: [errorMessage(error)] }); }
    setBusy(false);
  };
  return (
    <div className="mb-5 rounded-[14px] bg-canvas p-4">
      <label htmlFor="task-sentence" className="mb-1 block text-sm font-medium">Describe the task in a sentence</label>
      <div className="flex flex-wrap gap-2">
        <input id="task-sentence" className="input min-w-52 flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write API tests, assign to Ananya, high priority, by 25 December"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (text.trim().length > 4) fill(); } }} />
        <Button kind="outline" busy={busy} disabled={busy || text.trim().length < 5} onClick={fill}>Fill in the form</Button>
      </div>
      {result && <div className="mt-2 text-sm" role="status">{result.ok && <p>The form is filled in. Check it, then save.</p>}{result.notes.map((n) => <p key={n} className="text-danger">{n}</p>)}</div>}
    </div>
  );
}

function Suggestions({ form, projectId }) {
  const [people, setPeople] = useState(null);
  const [deadline, setDeadline] = useState(null);
  const [busy, setBusy] = useState(null);
  const { run } = useFeedback();
  const details = () => {
    const v = form.getValues();
    return { task_title: v.task_title, required_skills: v.required_skills || null, priority: v.priority, estimated_hours: Number(v.estimated_hours) || 0, assignee_ids: (v.assignee_ids || []).map(Number), start_date: v.start_date || null };
  };
  const ask = (kind, set) => async () => {
    setBusy(kind);
    await run(async () => set(await api.post(`/ai/projects/${projectId}/${kind}`, details())));
    setBusy(null);
  };
  return (
    <div className="mb-5">
      <div className="flex flex-wrap gap-2">
        <Button small kind="outline" busy={busy === 'assignees'} onClick={ask('assignees', setPeople)}>Suggest people</Button>
        <Button small kind="outline" busy={busy === 'deadline'} onClick={ask('deadline', setDeadline)}>Suggest a due date</Button>
      </div>
      {people && (
        <ul className="mt-2 divide-y divide-line rounded-md border border-line">
          {people.slice(0, 3).map((p) => (
            <li key={p.user_id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div><p className="font-medium">{p.full_name} <span className="font-normal text-muted">fit {p.score}/100</span></p><p className="text-sm text-muted">{p.reasons.join('. ')}.</p></div>
              <Button small kind="quiet" onClick={() => form.setValue('assignee_ids', [String(p.user_id)], { shouldDirty: true })}>Choose</Button>
            </li>
          ))}
          {!people.length && <li className="px-3 py-2 text-muted">Nobody is available in this project.</li>}
        </ul>
      )}
      {deadline && (
        <div className="mt-2 flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2">
          <div><p className="font-medium">{formatDate(deadline.due_date)} <span className="font-normal text-muted">{plural(deadline.working_days, 'working day')}</span></p>
            <p className="text-sm text-muted">{deadline.reasons.join('. ')}.</p>{deadline.warning && <p className="text-sm text-danger">{deadline.warning}</p>}</div>
          <Button small kind="quiet" onClick={() => form.setValue('due_date', deadline.due_date, { shouldDirty: true })}>Use</Button>
        </div>
      )}
    </div>
  );
}

export default function TaskDialog({ task, projectId, preset, onClose, onSaved }) {
  const { user, can } = useAuth();
  const { show } = useFeedback();
  const projects = useApi(task || projectId ? null : '/projects');
  const [chosen, setChosen] = useState(projectId || task?.project_id || null);
  const [carried, setCarried] = useState(null);
  const project = useApi(chosen ? `/projects/${chosen}` : null);
  const leads = ['lead', 'manage'].includes(project.data?.level);
  const options = useApi(leads ? `/projects/${chosen}/settings` : null);
  const sprintList = useApi(leads ? `/projects/${chosen}/sprints` : null);
  const sprints = (sprintList.data?.sprints || []).filter((s) => s.status !== 'Completed');
  const open = (projects.data || []).filter((p) => ['Active', 'Pending'].includes(p.status));
  if ((chosen && !project.data) || projects.loading || (leads && (!options.data || !sprintList.data))) return <Modal title={task ? 'Edit task' : 'New task'} onClose={onClose}><Loading /></Modal>;

  const isLead = ['lead', 'manage'].includes(project.data?.level);
  const people = (project.data?.members || []).filter((m) => isLead || m.user_id === user.user_id);
  const fields = [
    ...(task || projectId ? [] : [{ name: 'project_id', label: 'Project', type: 'select', number: true, empty: 'Choose a project', required: true, requiredMessage: 'Choose a project.', wide: true, options: open.map((p) => ({ value: p.project_id, label: p.project_name })), rules: { onChange: (e) => setChosen(Number(e.target.value) || null) } }]),
    { name: 'task_title', label: 'Title', required: true, requiredMessage: 'Enter a task title.', wide: true },
    { name: 'description', label: 'Description', type: 'textarea', optional: true, nullable: true },
    { name: 'assignee_ids', label: 'Assigned to', type: 'people', faces: true, options: people.map((m) => ({ value: m.user_id, label: m.full_name })), emptyText: chosen ? 'Add members to the project first.' : 'Choose a project first.' },
    { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES },
    { name: 'estimated_hours', label: 'Estimated hours', type: 'number', min: 0, step: 'any' },
    { name: 'start_date', label: 'Start date', type: 'date', optional: true, nullable: true },
    { name: 'due_date', label: 'Due date', type: 'date', optional: true, nullable: true },
    { name: 'required_skills', label: 'Skills needed', optional: true, nullable: true, hint: 'Separate skills with commas.' },
    ...(options.data?.labels.length ? [{ name: 'label_ids', label: 'Labels', type: 'people', options: options.data.labels.map((l) => ({ value: l.label_id, label: l.name })) }] : []),
    ...(sprints.length ? [{ name: 'sprint_id', label: 'Sprint', type: 'select', number: true, empty: 'Backlog', nullable: true, options: sprints.map((s) => ({ value: s.sprint_id, label: s.name })) }] : []),
    { name: 'milestone_id', label: 'Milestone', type: 'select', number: true, empty: 'None', nullable: true, options: (project.data?.milestones || []).map((m) => ({ value: m.milestone_id, label: m.title })) },
    { name: 'recurrence', label: 'Repeats', type: 'select', options: [{ value: 'None', label: 'Does not repeat' }, 'Daily', 'Weekly', 'Monthly'], hint: 'The next task is created when this one is completed.' },
    { name: 'recurrence_end', label: 'Stop repeating after', type: 'date', optional: true, nullable: true },
    SEND_FIELD,
  ];
  const values = task ? { ...task, send_email: true, assignee_ids: task.assignees.map((a) => a.user_id), label_ids: task.labels.map((l) => l.label_id) } : { priority: 'Medium', recurrence: 'None', send_email: true, ...preset, project_id: chosen, ...carried };
  const save = async (data) => {
    let problem = null;
    if (task) await api.put(`/tasks/${task.task_id}`, data);
    else {
      const made = await api.post('/tasks', { project_id: projectId, ...data });
      if (preset?.status && preset.status !== 'Pending') await api.post(`/tasks/${made.task_id}/move`, { status: preset.status, send_email: data.send_email }).catch((e) => { problem = errorMessage(e); });
    }
    show(problem ? `Task created, but not moved. ${problem}` : task ? 'Task saved.' : 'Task created.', problem ? 'error' : 'success');
    emit('tasks');
    onSaved?.();
    onClose();
  };
  const takeProject = (id, current, assignee) => { setCarried({ ...current, project_id: id, assignee_ids: assignee ? [assignee.user_id] : [] }); setChosen(id); };
  return (
    <FormDialog key={carried ? `draft-${chosen}` : 'form'} title={task ? 'Edit task' : 'New task'} fields={fields} values={values} onSubmit={save} onClose={onClose} submitLabel={task ? 'Save task' : 'Create task'}
      extra={(form) => (
        <>
          {!task && can('ai.use') && <Draft form={form} projectId={chosen} onProject={takeProject} />}
          {chosen && isLead && can('ai.insights') && <Suggestions key={chosen} form={form} projectId={chosen} />}
        </>
      )} />
  );
}
