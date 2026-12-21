import useApi from '../hooks/useApi';
import { matches, useWorkspace } from '../context/WorkspaceContext';
import FilterBar from '../components/FilterBar';
import Timeline from '../components/Timeline';
import { Loaded, PageTitle } from '../components/ui';

/** The last two weeks and the next four, for every active project. */
export default function TimelinePage() {
  const { projects, filter } = useWorkspace();
  const query = useApi('/tasks', { params: { scope: 'all' }, reloadOn: 'tasks' });
  return (
    <>
      <PageTitle>Timeline</PageTitle>
      <FilterBar />
      <Loaded query={query}>{(tasks) => <Timeline from={-14} to={28} empty="No tasks match. Clear the filters, or give tasks a start date and a due date."
        projects={projects.filter((p) => p.status === 'Active').map((p) => ({ ...p, tasks: (tasks || []).filter((t) => t.project_id === p.project_id && matches(t, filter)) }))} />}</Loaded>
    </>
  );
}
