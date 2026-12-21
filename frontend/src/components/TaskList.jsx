import { useState } from 'react';
import { api } from '../services/api';
import { emit } from '../services/live';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { PRIORITIES, TASK_STATUSES } from '../utils/options';
import { formatDay } from '../utils/format';
import { Avatar, Due, Priority, ProjectTag, Status } from './look';
import { EmailTaskButton } from './EmailTools';
import { useOpenTask } from './TaskDrawer';
import { Empty, LabelChip, People } from './ui';

const COLUMNS = {
  title: ['Task', (t) => t.task_title.toLowerCase()], project: ['Project', (t) => t.project_name], people: ['Owner', (t) => t.assignees[0]?.full_name || '~'], status: ['Status', (t) => TASK_STATUSES.indexOf(t.status)],
  priority: ['Priority', (t) => -PRIORITIES.indexOf(t.priority)], due: ['Due', (t) => t.due_date || '9999'], hours: ['Hours', (t) => Number(t.estimated_hours)],
};
/** Table of tasks. A click opens the task. Pass onSelect for a check box that selects, or tick a task to finish it. */
export default function TaskList({ tasks, empty = 'No tasks here.', showProject = true, selected, onSelect, sortable }) {
  const { user } = useAuth();
  const { canLead } = useWorkspace();
  const { run } = useFeedback();
  const open = useOpenTask();
  const [sort, setSort] = useState(null);
  if (!tasks.length) return <Empty>{empty}</Empty>;
  const keys = Object.keys(COLUMNS).filter((k) => showProject || !['project', 'people', 'hours'].includes(k));
  const value = sort && COLUMNS[sort.key][1];
  const list = sort ? [...tasks].sort((a, b) => (value(a) > value(b) ? 1 : value(a) < value(b) ? -1 : 0) * sort.dir) : tasks;
  const finish = async (t) => {
    const next = t.status === 'Completed' ? 'Pending' : canLead(t.project_id) ? 'Completed' : 'In Review';
    const move = (status) => api.post(`/tasks/${t.task_id}/move`, { status });
    await run(() => move(next), { Completed: 'Task finished.', 'In Review': 'Sent for review.', Pending: 'Task reopened.' }[next], async () => { await move(t.status); emit('tasks'); });
    emit('tasks');
  };
  const ticks = sortable && !onSelect;
  return (
    <div className="overflow-x-auto"><table className="tasks w-full">
      <thead><tr>{(onSelect || ticks) && <th className="table-head w-8 pr-0!"><span className="sr-only">{onSelect ? 'Select' : 'Finished'}</span></th>}
        {keys.map((k) => <th key={k} scope="col" className="table-head" aria-sort={sort?.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>{sortable ? <button type="button" className={`min-h-9 font-semibold hover:text-ink ${sort?.key === k ? 'text-ink' : ''}`} onClick={() => setSort({ key: k, dir: sort?.key === k ? -sort.dir : 1 })}>{COLUMNS[k][0]}{sort?.key === k && (sort.dir > 0 ? ' ↑' : ' ↓')}</button> : COLUMNS[k][0]}</th>)}{sortable && <th className="table-head"><span className="sr-only">Email</span></th>}</tr></thead>
      <tbody>{list.map((t) => {
        const done = t.status === 'Completed';
        const mine = t.assignees.some((a) => a.user_id === user?.user_id);
        return (
          <tr key={t.task_id} className="hover:bg-canvas">
            {onSelect && <td className="table-cell w-8 pr-0!"><input type="checkbox" className="check" aria-label={`Select ${t.task_title}`} checked={selected.has(t.task_id)} onChange={() => onSelect(t.task_id)} /></td>}
            {ticks && <td className="table-cell w-8 pr-0!"><input type="checkbox" className="check" aria-label={`Finished: ${t.task_title}`} checked={done} disabled={!canLead(t.project_id) && (!mine || done || t.status === 'In Review')} onChange={() => finish(t)} /></td>}
            <td className="table-cell name min-w-48"><button type="button" className={`text-left leading-snug font-semibold hover:underline ${done ? 'text-muted line-through' : ''}`} onClick={() => open(t.task_id)}>{t.task_title}</button>{t.labels?.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{t.labels.map((l) => <LabelChip key={l.label_id} label={l} />)}</span>}</td>
            {showProject && <><td className="table-cell max-w-52"><ProjectTag id={t.project_id} name={t.project_name} /></td><td className="table-cell whitespace-nowrap">{t.assignees.length === 1 ? <span className="flex items-center gap-2"><Avatar name={t.assignees[0].full_name} size={28} plain />{t.assignees[0].full_name}</span> : <People people={t.assignees} />}</td></>}
            <td className="table-cell"><Status status={t.status} /></td><td className="table-cell"><Priority level={t.priority} /></td><td className="table-cell" title={t.due_date ? formatDay(t.due_date) : undefined}><Due task={t} /></td>{showProject && <td className="table-cell tabular-nums">{Math.round(Number(t.estimated_hours))}h</td>}{sortable && <td className="table-cell py-1! pl-0!">{(mine || canLead(t.project_id)) && <EmailTaskButton task={t} />}</td>}
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}
/** One task in a short list. */
export function TaskLine({ task, showProject = true }) {
  const { colorOf } = useWorkspace();
  const open = useOpenTask();
  return (
    <button type="button" onClick={() => open(task.task_id)} className="-mx-2.5 flex min-h-14.5 w-[calc(100%+1.25rem)] items-center gap-3 rounded-md px-2.5 py-1.5 text-left hover:bg-canvas">
      <i className="dot" style={{ '--c': colorOf(task.project_id) }} /><span className="min-w-0 flex-1 leading-snug"><span className="block font-semibold">{task.task_title}</span>{showProject && <span className="block truncate text-sm text-muted">{task.project_name}</span>}</span>
      <People people={task.assignees} size={30} /><span className="min-w-19 text-right text-[15px]"><Due task={task} /></span>
    </button>
  );
}
