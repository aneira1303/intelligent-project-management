import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog from '../components/FormDialog';
import { Button, Empty, Loaded, PageHeader, Progress } from '../components/ui';
import { formatDate } from '../utils/format';

export default function Goals() {
  const { can } = useAuth();
  const { run, confirm } = useFeedback();
  const query = useApi('/goals');
  const edit = can('goals.manage');
  const projects = useApi(edit ? '/projects' : null);
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const remove = async (url, title) => { if (await confirm({ title, text: 'This cannot be undone.', action: 'Delete' }) && await run(() => api.delete(url))) query.reload(); };
  const save = (url, id) => async (d) => { await (id ? api.put(`${url}/${id}`, d) : api.post(url, d)); close(); query.reload(); };
  const g = dialog?.goal;
  const k = dialog?.result;
  return (
    <>
      <PageHeader title="Goals" text="What the organization wants to reach, and how its projects contribute.">{edit && <Button onClick={() => setDialog({ kind: 'goal', goal: {} })}>New goal</Button>}</PageHeader>
      <Loaded query={query}>{(goals) => (goals.length ? <div className="grid gap-4">{goals.map((goal) => (
        <section key={goal.goal_id} className="card p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{goal.title}</h2><p className="text-muted">{[goal.description, goal.owner_name && `Owner: ${goal.owner_name}.`, goal.due_date && `Until ${formatDate(goal.due_date)}.`].filter(Boolean).join(' ')}</p></div>{edit && <span className="flex gap-1"><Button small kind="outline" onClick={() => setDialog({ kind: 'result', goal, result: {} })}>Add key result</Button><Button small kind="quiet" onClick={() => setDialog({ kind: 'goal', goal })}>Edit</Button><Button small kind="quiet" onClick={() => remove(`/goals/${goal.goal_id}`, `Delete ${goal.title}?`)}>Delete</Button></span>}</div>
          <div className="mt-3 max-w-md"><Progress value={goal.progress} label={`${goal.title} progress`} /></div>
          <ul className="mt-4 divide-y divide-line border-t border-line">{goal.key_results.map((r) => <li key={r.key_result_id} className="grid items-center gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[1fr_14rem_auto]"><div><p>{r.title}</p><p className="text-sm text-muted">{r.project_id ? <>Follows {r.can_open ? <Link className="underline" to={`/projects/${r.project_id}`}>{r.project_name}</Link> : 'a project'}</> : `${r.current_value} now, from ${r.start_value} to ${r.target_value}${r.unit ? ` ${r.unit}` : ''}`}</p></div><Progress value={r.progress} label={`${r.title} progress`} />{edit ? <span className="flex"><Button small kind="quiet" onClick={() => setDialog({ kind: 'result', goal, result: r })}>Update</Button><Button small kind="quiet" onClick={() => remove(`/key-results/${r.key_result_id}`, `Delete ${r.title}?`)}>Delete</Button></span> : <span />}</li>)}{!goal.key_results.length && <li className="py-3 text-muted">Add key results to measure this goal.</li>}</ul></section>))}</div> : <div className="card"><Empty>No goals yet.</Empty></div>)}</Loaded>
      {dialog?.kind === 'goal' && <FormDialog title={g.goal_id ? 'Edit goal' : 'New goal'} submitLabel="Save goal" values={g} onClose={close} onSubmit={save('/goals', g.goal_id)} fields={[{ name: 'title', label: 'Goal', required: true, requiredMessage: 'Enter a goal.', wide: true }, { name: 'description', label: 'Description', type: 'textarea', optional: true, nullable: true }, { name: 'due_date', label: 'Until', type: 'date', optional: true, nullable: true }]} />}
      {dialog?.kind === 'result' && <FormDialog title={k.key_result_id ? 'Update key result' : 'New key result'} submitLabel="Save key result" values={k.key_result_id ? k : { start_value: 0, target_value: 100, current_value: 0 }} onClose={close} onSubmit={k.key_result_id ? save('/key-results', k.key_result_id) : save(`/goals/${dialog.goal.goal_id}/key-results`)}
        fields={[{ name: 'title', label: 'Key result', required: true, requiredMessage: 'Enter a key result.', wide: true }, { name: 'project_id', label: 'Follow a project', type: 'select', number: true, nullable: true, wide: true, empty: 'No, I enter the numbers', hint: 'Progress then equals the progress of the project.', options: (projects.data || []).map((p) => ({ value: p.project_id, label: p.project_name })) }, { name: 'start_value', label: 'Start', type: 'number', step: 'any' }, { name: 'target_value', label: 'Target', type: 'number', step: 'any' }, { name: 'current_value', label: 'Now', type: 'number', step: 'any' }, { name: 'unit', label: 'Unit', optional: true, nullable: true }]} />}
    </>
  );
}
