import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { emit } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import FormDialog from '../components/FormDialog';
import { COLORS } from '../components/look';
import { Badge, Button, Empty, Loaded, PageHeader, Progress } from '../components/ui';
import { CATEGORIES, PRIORITIES, PROJECT_STATUSES } from '../utils/options';
import { formatDay, localDay } from '../utils/format';

export function ProjectDialog({ project, onClose, onSaved }) {
  const { can } = useAuth();
  const users = useApi('/users');
  const pick = (role) => (users.data || []).filter((u) => u.role === role && u.is_active !== 0).map((u) => ({ value: u.user_id, label: u.full_name }));
  const fields = [
    { name: 'project_name', label: 'Project name', required: true, wide: true }, { name: 'description', label: 'Description', type: 'textarea', optional: true, nullable: true },
    { name: 'objectives', label: 'Objectives', type: 'textarea', optional: true, nullable: true, hint: 'One per line.' }, { name: 'category', label: 'Category', type: 'select', options: CATEGORIES },
    { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES }, { name: 'start_date', label: 'Start date', type: 'date', required: true }, { name: 'end_date', label: 'End date', type: 'date', required: true },
    { name: 'budget', label: 'Budget in rupees', type: 'number', min: 0, step: 'any' }, { name: 'client_id', label: 'Client', type: 'select', number: true, empty: 'No client', nullable: true, options: pick('Client') },
    { name: 'color', label: 'Color', type: 'color' },
    ...(can('projects.view_all') ? [{ name: 'manager_id', label: 'Project manager', type: 'select', number: true, empty: 'Me', options: pick('Project Manager') }] : []),
  ];
  if (!users.data) return null;
  return <FormDialog title={project ? 'Edit project' : 'New project'} fields={fields} values={project || { category: 'Web Development', priority: 'Medium', color: COLORS[Math.floor(Math.random() * COLORS.length)][0] }} onClose={onClose} submitLabel={project ? 'Save project' : 'Create project'}
    onSubmit={async (data) => { const saved = project ? await api.put(`/projects/${project.project_id}`, data) : await api.post('/projects', data); emit('workspace'); onClose(); onSaved(saved); }} />;
}

export default function Projects() {
  const { can, isClient } = useAuth();
  const query = useApi('/projects');
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const creating = params.has('new') && can('projects.create');
  const setCreating = (on) => setParams(on ? { new: '1' } : {}, { replace: true });
  const [copying, setCopying] = useState(false);
  const templates = useApi(can('projects.create') ? '/templates' : null);
  const [filter, setFilter] = useState({ text: '', status: '', category: '' });
  const change = (key) => (e) => setFilter({ ...filter, [key]: e.target.value });
  return (
    <>
      <PageHeader title="Projects">{templates.data?.length > 0 && <Button kind="outline" onClick={() => setCopying(true)}>New from template</Button>}{can('projects.create') && <Button onClick={() => setCreating(true)}>New project</Button>}</PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <input type="search" className="input max-w-64" aria-label="Search projects" placeholder="Search projects" value={filter.text} onChange={change('text')} />
        <select className="input w-auto" aria-label="Status" value={filter.status} onChange={change('status')}><option value="">All statuses</option>{PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input w-auto" aria-label="Category" value={filter.category} onChange={change('category')}><option value="">All categories</option>{[...new Set((query.data || []).map((p) => p.category))].sort().map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <Loaded query={query}>{(all) => {
        const shown = all.filter((p) => p.project_name.toLowerCase().includes(filter.text.toLowerCase()) && (!filter.status || p.status === filter.status) && (!filter.category || p.category === filter.category));
        if (!shown.length) return <div className="card"><Empty>{all.length ? 'No projects match these filters.' : 'You are not in any projects yet.'}</Empty></div>;
        return (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{shown.map((p) => (
            <li key={p.project_id}><Link to={`/projects/${p.project_id}`} className="card relative flex h-full flex-col overflow-hidden p-5 pt-8 transition-[translate] hover:-translate-y-1"><i className="absolute inset-x-0 top-0 h-3" style={{ background: p.color }} />
              <div className="flex items-start justify-between gap-2"><h2 className="text-[19px] leading-snug font-semibold">{p.project_name}</h2><Badge>{p.status}</Badge></div>
              <p className="mt-1 text-sm text-muted">{p.category}{p.manager_name && `, managed by ${p.manager_name}`}</p>
              <div className="mt-4 mb-2"><Progress value={p.progress} label="Progress" /></div>
              <p className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted"><span>Ends {formatDay(p.end_date)}</span>{!isClient && <><span>{p.completed_tasks} of {p.total_tasks} tasks done</span>{p.overdue_tasks > 0 && <span className="font-medium text-danger">{p.overdue_tasks} overdue</span>}{p.priority === 'Critical' && <Badge>Critical</Badge>}{p.approval_status !== 'Approved' && <Badge tone="warn">{p.approval_status === 'Submitted' ? 'Waiting for approval' : p.approval_status === 'Draft' ? 'Not submitted' : 'Rejected'}</Badge>}</>}</p>
            </Link></li>))}</ul>);
      }}</Loaded>
      {copying && <FormDialog title="New project from a template" submitLabel="Create project" onClose={() => setCopying(false)} values={{ template_id: templates.data[0].template_id, start_date: localDay() }}
        fields={[{ name: 'template_id', label: 'Template', type: 'select', number: true, wide: true, options: templates.data.map((t) => ({ value: t.template_id, label: `${t.name} (${t.task_count} tasks, ${t.days} days)` })) }, { name: 'project_name', label: 'Project name', required: true, wide: true }, { name: 'start_date', label: 'Start date', type: 'date', required: true, hint: 'All dates move with it.' }]}
        onSubmit={async ({ template_id, ...d }) => { const made = await api.post(`/templates/${template_id}/projects`, d); emit('workspace'); navigate(`/projects/${made.project_id}?tab=team`); }} />}
      {creating && <ProjectDialog onClose={() => setCreating(false)} onSaved={(p) => navigate(`/projects/${p.project_id}?tab=team`)} />}
    </>
  );
}
