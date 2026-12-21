import { useState } from 'react';
import { EmailBar } from '../components/EmailTools';
import Overdue from '../components/Overdue';
import FilterBar from '../components/FilterBar';
import { matches, useWorkspace } from '../context/WorkspaceContext';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import TaskList from '../components/TaskList';
import BulkBar from '../components/BulkBar';
import { useOpenTask } from '../components/TaskDrawer';
import { Badge, Card, Empty, Loaded, PageTitle, Tabs, useTab } from '../components/ui';

function Ranked() {
  const query = useApi('/ai/priorities', { reloadOn: 'tasks' });
  const open = useOpenTask();
  return (
    <Card title="What to work on first"><p className="mb-3 text-muted">Ranked by deadline, priority, how many tasks wait for it, and the chance of delay.</p>
      <Loaded query={query}>{(tasks) => (tasks.length ? <ol className="divide-y divide-line">{tasks.map((t, i) => <li key={t.task_id} className="flex gap-3 py-3"><span className="w-6 text-lg font-semibold text-muted tabular-nums">{i + 1}</span><div className="min-w-0 flex-1"><button type="button" className="text-left font-medium hover:underline" onClick={() => open(t.task_id)}>{t.task_title}</button><p className="text-sm text-muted">{t.project_name}. {t.reasons.join('. ')}.</p></div><span className="text-right text-sm whitespace-nowrap"><Badge tone={t.score >= 70 ? 'bad' : t.score >= 45 ? 'warn' : 'plain'}>Score {t.score}</Badge></span></li>)}</ol> : <Empty>You have no open tasks in active projects.</Empty>)}</Loaded></Card>
  );
}
export default function Tasks() {
  const { can } = useAuth();
  const tabs = [{ id: 'mine', label: 'Assigned to me' }, ...(can('ai.use') ? [{ id: 'priority', label: 'Suggested order' }] : []), { id: 'overdue', label: 'Overdue' }, { id: 'all', label: 'All tasks' }];
  const tab = useTab(tabs);
  const { filter } = useWorkspace();
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [selected, setSelected] = useState(new Set());
  const pick = (id) => setSelected((all) => { const next = new Set(all); if (!next.delete(id)) next.add(id); return next; });
  const query = useApi(['priority', 'overdue'].includes(tab) ? null : '/tasks', { params: { scope: tab === 'all' ? 'all' : 'mine', status: onlyOpen ? 'open' : '' }, reloadOn: 'tasks' });
  return (
    <>
      <PageTitle>Tasks</PageTitle>
      <EmailBar kind="tasks" />
      <Tabs tabs={tabs} active={tab} base="/tasks" />
      {tab === 'overdue' ? <Overdue /> : tab === 'priority' ? <Ranked /> : (
        <><FilterBar /><label className="mb-3 flex w-fit items-center gap-2.5"><input type="checkbox" className="check" checked={!onlyOpen} onChange={(e) => setOnlyOpen(!e.target.checked)} />Show completed</label>
          <div className="card"><Loaded query={query}>{(tasks) => <TaskList tasks={(tasks || []).filter((t) => matches(t, filter))} {...(tab === 'all' && can('ai.insights') ? { selected, onSelect: pick } : {})} sortable empty={Object.values(filter).some(Boolean) ? 'No tasks match. Clear the filters to see all tasks.' : 'No open tasks.'} />}</Loaded></div></>
      )}
      {tab === 'all' && selected.size > 0 && <BulkBar ids={[...selected]} tasks={query.data || []} onDone={() => setSelected(new Set())} />}
    </>
  );
}
