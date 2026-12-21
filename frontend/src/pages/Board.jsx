import { useState } from 'react';
import { api } from '../services/api';
import { emit } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { matches, useWorkspace } from '../context/WorkspaceContext';
import { Columns, personHead, statusColumns } from '../components/Board';
import FilterBar from '../components/FilterBar';
import { Loaded, PageTitle } from '../components/ui';
import { PRIORITIES } from '../utils/options';

const GROUPS = [['status', 'Status'], ['person', 'Person'], ['priority', 'Priority']];

/** Tasks of every active project on one board. */
export default function BoardPage() {
  const { user } = useAuth();
  const { run } = useFeedback();
  const { projects, filter, canLead, createTask } = useWorkspace();
  const [group, setGroup] = useState('status');
  const query = useApi('/tasks', { params: { scope: 'all' }, reloadOn: 'tasks' });
  const active = new Set(projects.filter((p) => p.status === 'Active').map((p) => p.project_id));
  const leads = projects.some((p) => p.can_lead);
  const columnsOf = (tasks) => {
    if (group === 'status') return statusColumns(tasks, leads).map((c) => ({ ...c, preset: { status: c.id } }));
    const open = tasks.filter((t) => t.status !== 'Completed');
    if (group === 'priority') return [...PRIORITIES].reverse().map((p) => ({ id: p, name: p, tasks: open.filter((t) => t.priority === p), preset: { priority: p } }));
    const people = [...new Map(open.flatMap((t) => t.assignees).map((a) => [a.user_id, a])).values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
    return [...people.map((p) => ({ id: p.user_id, name: p.full_name, head: personHead(p.full_name), tasks: open.filter((t) => t.assignees.some((a) => a.user_id === p.user_id)), canAdd: leads || p.user_id === user.user_id, preset: { assignee_ids: [p.user_id] } })),
      { id: 'none', name: 'Nobody', tasks: open.filter((t) => !t.assignees.length), preset: {} }];
  };
  const move = async (task, from, to) => {
    if (from.id === to.id) return;
    const url = `/tasks/${task.task_id}`;
    const ids = task.assignees.map((a) => a.user_id);
    const send = (column, before) => (group === 'status' ? api.post(`${url}/move`, { status: column.id }) : group === 'priority' ? api.put(url, { priority: column.id })
      : api.put(url, { assignee_ids: before ? ids : [...new Set([...ids.filter((id) => id !== from.id), ...(column.id === 'none' ? [] : [column.id])])] }));
    if (group === 'status') query.setData((all) => all.map((t) => (t.task_id === task.task_id ? { ...t, status: to.id } : t)));
    await run(() => send(to), `Moved to ${to.name}.`, async () => { await send(from, true); emit('tasks'); });
    emit('tasks');
  };
  return (
    <>
      <PageTitle>Board</PageTitle>
      <FilterBar />
      <fieldset className="mb-3 flex items-center gap-1"><legend className="float-left mr-2 font-semibold">Group by</legend>{GROUPS.map(([id, name]) => <label key={id} className="relative flex min-h-11 cursor-pointer items-center rounded-md px-4 font-medium has-checked:bg-ink has-checked:text-panel has-focus-visible:outline-3 has-focus-visible:outline-brand-dark"><input type="radio" name="group" className="absolute inset-0 cursor-pointer opacity-0" checked={group === id} onChange={() => setGroup(id)} />{name}</label>)}</fieldset>
      <Loaded query={query}>{(tasks) => <Columns columns={columnsOf((tasks || []).filter((t) => active.has(t.project_id) && matches(t, filter)))} showProject
        canDrag={(t) => canLead(t.project_id) || (group === 'status' && t.assignees.some((a) => a.user_id === user.user_id))} onMove={move} onAdd={(c) => createTask({ projectId: filter.project ? Number(filter.project) : undefined, preset: c.preset })} />}</Loaded>
    </>
  );
}
