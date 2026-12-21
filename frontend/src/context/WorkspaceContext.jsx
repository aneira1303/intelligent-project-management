/** What every screen shares: project colors, portraits, the page title, the task filters, and creating a task. */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import useApi from '../hooks/useApi';
import { on } from '../services/live';

const PALETTE = ['#ff8f70', '#ffcf4d', '#7cc7ff', '#7fdcb0', '#f7a8d8', '#c9b6ff'];
const none = { projects: [], people: [], portraitOf: () => null, colorOf: () => PALETTE[0], canLead: () => false, titleSlot: null, createTask: () => {} };
const WorkspaceContext = createContext(none);
export const useWorkspace = () => useContext(WorkspaceContext);
export const NO_FILTER = { text: '', project: '', person: '', priority: '' };

export function WorkspaceProvider({ children }) {
  const { data, reload } = useApi('/workspace', { reloadOn: 'workspace' });
  const [titleSlot, setTitleSlot] = useState(null);
  const [filter, setFilter] = useState(NO_FILTER);
  const [creating, createTask] = useState(null);
  // Project news (a new member, a new status) arrives as a notification.
  useEffect(() => on('notification', (n) => { if (['project', 'approval'].includes(n.type)) reload(); }), [reload]);
  const value = useMemo(() => {
    const { projects = [], people = [] } = data || {};
    const byId = new Map(projects.map((p) => [p.project_id, p]));
    const portraits = new Map(people.map((p) => [p.full_name, p.portrait]));
    return {
      projects, people, titleSlot, setTitleSlot, filter, setFilter, creating, createTask,
      portraitOf: (name) => portraits.get(name), colorOf: (id) => byId.get(id)?.color || PALETTE[((id || 1) - 1) % PALETTE.length], canLead: (id) => Boolean(byId.get(id)?.can_lead),
    };
  }, [data, titleSlot, filter, creating]);
  return <WorkspaceContext value={value}>{children}</WorkspaceContext>;
}

/** The task filters above the board, timeline, calendar and task list. */
export function matches(task, f) {
  return (!f.project || task.project_id === Number(f.project)) && (!f.priority || task.priority === f.priority)
    && (!f.person || task.assignees.some((a) => a.user_id === Number(f.person))) && `${task.task_title} ${task.project_name || ''}`.toLowerCase().includes(f.text.trim().toLowerCase());
}
