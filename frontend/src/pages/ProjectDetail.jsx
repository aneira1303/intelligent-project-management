import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../services/api';
import { emit, joinProject, on } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import Board from '../components/Board';
import { ProjectTimeline } from '../components/Timeline';
import { Button, GroupTabs, Loaded, PageTitle, People, useTab } from '../components/ui';
import { formatDate, formatDay } from '../utils/format';
import { PROJECT_STATUSES } from '../utils/options';
import { ProjectDialog } from './Projects';
import Overview from '../components/project/Overview';
import { Budget, Milestones, Risks, Team } from '../components/project/Planning';
import { Chat, Discussions, Documents, ProjectActivity, Updates } from '../components/project/Collaboration';
import AiTab from '../components/project/AiTab';
import Sprints from '../components/project/Sprints';
import Schedule from '../components/project/Schedule';
import { Changes, Invoices } from '../components/project/Money';
import Wiki from '../components/project/Wiki';
import Settings from '../components/project/Settings';

function Tasks({ project, view }) {
  const query = useApi(`/projects/${project.project_id}/tasks`, { reloadOn: 'tasks' });
  return <Loaded query={query}>{(tasks) => (view === 'board' ? <Board project={project} query={query} level={project.level} limits={project.wip_limits} /> : <ProjectTimeline project={project} tasks={tasks} />)}</Loaded>;
}

function Detail({ project, reload }) {
  const { can } = useAuth();
  const { run, confirm } = useFeedback();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState(null);
  const { level, project_id: id } = project;
  const isClient = level === 'client';
  const canManage = level === 'manage';
  const isLead = canManage || level === 'lead';
  const [present, setPresent] = useState([]);
  useEffect(() => on('presence', (d) => { if (d.project_id === id) setPresent(d.people); }), [id]);
  useEffect(() => (isClient ? undefined : joinProject(id)), [id, isClient]);

  const money = !isClient && can('budget.view');
  const when = (condition, tabId, label) => (condition ? { id: tabId, label } : null);
  const groups = [
    { label: 'Overview', tabs: [{ id: 'overview', label: 'Overview' }] },
    { label: 'Work', tabs: [when(!isClient, 'board', 'Board'), when(!isClient, 'sprints', 'Sprints'), when(!isClient, 'timeline', 'Timeline'), when(!isClient, 'milestones', 'Milestones'), when(isLead, 'schedule', 'Schedule analysis')] },
    { label: isClient ? 'Documents and feedback' : 'Collaborate', tabs: [when(!isClient, 'chat', 'Chat'), when(!isClient, 'discussions', 'Discussions'), when(!isClient, 'wiki', 'Wiki'), { id: 'documents', label: 'Documents' }, { id: 'updates', label: isClient ? 'Feedback' : 'Client feedback' }] },
    { label: isClient ? 'Invoices' : 'Money and changes', tabs: [when(money, 'budget', 'Budget'), when(money || isClient, 'invoices', 'Invoices'), when(!isClient, 'changes', 'Change requests')] },
    { label: 'Risks and AI', tabs: [when(!isClient, 'risks', 'Risks'), when(isLead && can('ai.insights'), 'ai', 'AI insights')] },
    { label: 'Team', tabs: [when(!isClient, 'team', 'Members'), when(isLead, 'activity', 'Activity')] },
    { label: 'Settings', tabs: [when(isLead, 'settings', 'Settings')] },
  ];
  const tabs = groups.flatMap((g) => g.tabs).filter(Boolean);
  const tab = useTab(tabs);
  const act = async (action, success) => { if (await run(action, success)) { reload(); emit('workspace'); } };
  const remove = async () => {
    if (await confirm({ title: `Delete ${project.project_name}?`, text: 'All of its tasks, files, messages and reports are deleted too. This cannot be undone.', action: 'Delete project' })
      && await run(() => api.delete(`/projects/${id}`), 'Project deleted.')) { emit('workspace'); navigate('/projects'); }
  };
  return (
    <>
      <PageTitle>{project.project_name}</PageTitle>
      <section className="cover" style={{ '--c': project.color }}>
        <div>
          <p className="goal" title={project.description || undefined}>{project.description || 'No description yet.'}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">{!isClient && <People people={project.members} size={44} />}<span>{project.manager_name ? `Managed by ${project.manager_name}` : 'No manager'}</span>{present.length > 1 && <span className="flex items-center gap-2">Here now <People people={present} size={26} /></span>}</div>
          <div className="mt-4 flex flex-wrap items-center gap-2">{canManage ? <select className="input w-auto font-semibold" aria-label="Project status" value={project.status} onChange={(e) => act(() => api.patch(`/projects/${id}/status`, { status: e.target.value }), `Project is now ${e.target.value}.`)}>{PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select> : <span className="rounded-md bg-white/55 px-3 py-2 font-semibold">{project.status}</span>}
            {canManage && <><button type="button" className="min-h-11.5 rounded-md bg-white/55 px-5 font-semibold hover:bg-white/80" onClick={() => setDialog('edit')}>Edit</button><button type="button" className="min-h-11.5 rounded-md px-4 font-semibold hover:bg-white/40" onClick={remove}>Delete</button></>}</div>
        </div>
        <dl className="figures content-start"><div><dt>Done</dt><dd>{project.progress}%</dd></div>{!isClient && <><div title="Estimated hours minus the time already logged"><dt>Hours left</dt><dd>{Math.round(project.remaining_hours)}</dd></div><div><dt>Late</dt><dd>{project.overdue_tasks}</dd></div></>}<div><dt>Ends</dt><dd title={`${formatDate(project.start_date)} to ${formatDate(project.end_date)}`}>{project.end_date ? formatDay(project.end_date) : 'Not set'}</dd></div></dl>
      </section>
      {canManage && project.approval_status !== 'Approved' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-amber-tint px-4 py-3 text-amber">
          <p>{{ Draft: 'This project needs approval before it can start.', Submitted: 'Waiting for an administrator to approve this project.', Rejected: `This project was rejected: ${project.approval_note}` }[project.approval_status]}</p>
          {project.approval_status !== 'Submitted' && <Button small onClick={() => act(() => api.post(`/projects/${id}/submit`), 'Sent for approval.')}>Submit for approval</Button>}
        </div>
      )}
      <GroupTabs groups={groups} active={tab} base={`/projects/${id}`} />
      {tab === 'overview' && <Overview project={project} />}
      {(tab === 'board' || tab === 'timeline') && <Tasks project={project} view={tab} />}
      {tab === 'milestones' && <Milestones project={project} reload={reload} canEdit={isLead} canApprove={canManage} />}
      {tab === 'budget' && <Budget project={project} canEdit={canManage} reload={reload} />}
      {tab === 'risks' && <Risks project={project} canEdit={isLead} />}
      {tab === 'ai' && <AiTab project={project} />}
      {tab === 'chat' && <Chat project={project} />}
      {tab === 'discussions' && <Discussions project={project} canEdit={isLead} />}
      {tab === 'documents' && <Documents project={project} canEdit={isLead} isClient={isClient} />}
      {tab === 'updates' && <Updates project={project} isClient={isClient} />}
      {tab === 'team' && <Team project={project} reload={reload} canEdit={canManage} />}
      {tab === 'sprints' && <Sprints project={project} canEdit={isLead} />}
      {tab === 'schedule' && <Schedule project={project} />}
      {tab === 'wiki' && <Wiki project={project} canDelete={isLead} />}
      {tab === 'invoices' && <Invoices project={project} isClient={isClient} canEdit={canManage} />}
      {tab === 'changes' && <Changes project={project} canEdit={isLead} />}
      {tab === 'settings' && <Settings project={project} canManage={canManage} reload={reload} />}
      {tab === 'activity' && <ProjectActivity project={project} />}
      {dialog === 'edit' && <ProjectDialog project={project} onClose={() => setDialog(null)} onSaved={reload} />}
    </>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const query = useApi(`/projects/${id}`, { reloadOn: 'tasks' });
  return <Loaded query={query}>{(project) => <Detail key={id} project={project} reload={query.reload} />}</Loaded>;
}
