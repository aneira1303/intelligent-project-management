import { NO_FILTER, useWorkspace } from '../context/WorkspaceContext';
import { PRIORITIES } from '../utils/options';
import { Button } from './ui';

/** Filters shared by the board, timeline, calendar and task list, so they stay when you change the view. */
export default function FilterBar() {
  const { projects, people, filter, setFilter } = useWorkspace();
  const set = (key) => (e) => setFilter({ ...filter, [key]: e.target.value });
  const used = Object.values(filter).some(Boolean);
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <input type="search" className="input min-w-48 flex-[1.4]" aria-label="Search tasks" placeholder="Filter by title" value={filter.text} onChange={set('text')} />
      <select className="input w-auto min-w-36 flex-1" aria-label="Project" value={filter.project} onChange={set('project')}><option value="">All projects</option>{projects.map((p) => <option key={p.project_id} value={p.project_id}>{p.project_name}</option>)}</select>
      <select className="input w-auto min-w-36 flex-1" aria-label="Person" value={filter.person} onChange={set('person')}><option value="">Everyone</option>{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name}</option>)}</select>
      <select className="input w-auto min-w-36 flex-1" aria-label="Priority" value={filter.priority} onChange={set('priority')}><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>
      {used && <Button kind="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
    </div>
  );
}
