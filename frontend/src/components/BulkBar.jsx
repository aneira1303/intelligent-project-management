import { useState } from 'react';
import { api } from '../services/api';
import { emit } from '../services/live';
import useApi from '../hooks/useApi';
import { useFeedback } from '../context/FeedbackContext';
import { PRIORITIES, TASK_STATUSES } from '../utils/options';
import { plural } from '../utils/format';
import { Button } from './ui';

/** Changes several tasks at once. People and labels come from the project, so those need tasks of one project. */
export default function BulkBar({ ids, tasks, onDone }) {
  const { confirm, run } = useFeedback();
  const [action, setAction] = useState('status');
  const [value, setValue] = useState('');
  const [failed, setFailed] = useState([]);
  const projects = [...new Set(tasks.filter((t) => ids.includes(t.task_id)).map((t) => t.project_id))];
  const one = projects.length === 1 ? projects[0] : null;
  const project = useApi(one && action === 'assign' ? `/projects/${one}` : null);
  const settings = useApi(one && action === 'label' ? `/projects/${one}/settings` : null);
  const options = { status: TASK_STATUSES, priority: PRIORITIES, assign: (project.data?.members || []).map((m) => ({ value: m.user_id, label: m.full_name })), label: (settings.data?.labels || []).map((l) => ({ value: l.label_id, label: l.name })) }[action];
  const apply = async () => {
    if (action === 'delete' && !await confirm({ title: `Delete ${plural(ids.length, 'task')}?`, text: 'Their comments, files and logged time are deleted too. This cannot be undone.', action: 'Delete' })) return;
    await run(async () => { const result = await api.post('/tasks/bulk', { task_ids: ids, action, value: value || null }); setFailed(result.failed); emit('tasks'); if (!result.failed.length) onDone(); }, 'Done.');
  };
  return (
    <div className="sticky bottom-3 z-10 mt-4 rounded-lg border border-line bg-panel p-3 shadow-lg" role="region" aria-label="Change selected tasks">
      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{plural(ids.length, 'task')} selected</span>
        <select className="input w-auto py-1.5" aria-label="What to change" value={action} onChange={(e) => { setAction(e.target.value); setValue(''); }}><option value="status">Status</option><option value="priority">Priority</option><option value="due_date">Due date</option>{one && <option value="assign">Add a person</option>}{one && <option value="label">Add a label</option>}<option value="delete">Delete</option></select>
        {options && <select className="input w-auto py-1.5" aria-label="New value" value={value} onChange={(e) => setValue(e.target.value)}><option value="">Choose</option>{options.map((o) => <option key={o.value || o} value={o.value || o}>{o.label || o}</option>)}</select>}
        {action === 'due_date' && <input type="date" className="input w-auto py-1.5" aria-label="New due date" value={value} onChange={(e) => setValue(e.target.value)} />}
        <Button small kind={action === 'delete' ? 'danger' : 'primary'} disabled={action !== 'delete' && !value} onClick={apply}>{action === 'delete' ? 'Delete' : 'Apply'}</Button><Button small kind="quiet" onClick={onDone}>Clear selection</Button></div>
      {failed.length > 0 && <ul className="mt-2 text-sm text-danger">{failed.map((f) => <li key={f.task}>{f.task}: {f.reason}</li>)}</ul>}
    </div>
  );
}
