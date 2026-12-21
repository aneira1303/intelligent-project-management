/** The top of the overview: two weeks of work, the projects, and what needs attention. */
import { Link } from 'react-router-dom';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { Avatar, Icon, shortDue } from '../components/look';
import MoveCard from '../components/MoveCard';
import { TaskLine } from '../components/TaskList';
import { useOpenTask } from '../components/TaskDrawer';
import { Card, Empty, People } from '../components/ui';
import { daysFromToday, formatDateTime, formatDay, localDay, plural } from '../utils/format';
import { shiftDay } from '../components/Timeline';

const FROM = -4;
const SPAN = 14;
/** Packs tasks into as few rows as possible. */
function lanes(tasks) {
  const rows = [];
  tasks.filter((t) => t.start_date && t.due_date).map((t) => ({ t, a: Math.max(daysFromToday(t.start_date), FROM), b: Math.min(daysFromToday(t.due_date) + 1, FROM + SPAN) })).filter((x) => x.b - x.a > 1)
    .sort((x, y) => x.a - y.a).forEach((x) => { const row = rows.find((r) => r.at(-1).b <= x.a); if (row) row.push(x); else rows.push([x]); });
  return rows.slice(0, 6);
}
const BLOCK = { 'In Review': 'review', 'In Progress': 'doing', Pending: 'todo' };
function Blocks({ project, tasks }) {
  if (project.total_tasks > 14) return <div className="thin flex"><i style={{ width: `${project.progress}%` }} /></div>;
  const open = ['In Review', 'In Progress', 'Pending'].flatMap((s) => tasks.filter((t) => t.status === s));
  return <div className="blocks">{Array.from({ length: project.completed_tasks }, (_, i) => <i key={`d${i}`} className="done" />)}{open.map((t) => <i key={t.task_id} className={BLOCK[t.status]} />)}</div>;
}
export function Tiles({ projects, tasks = [] }) {
  const { colorOf } = useWorkspace();
  return (
    <section className="tiles" aria-label="Active projects">{projects.map((p) => {
      const own = tasks.filter((t) => t.project_id === p.project_id);
      const people = [...new Map(own.flatMap((t) => t.assignees).map((a) => [a.user_id, a])).values()];
      const next = own.find((t) => t.due_date && !t.is_overdue);
      return (
        <Link key={p.project_id} to={`/projects/${p.project_id}`} style={{ '--c': colorOf(p.project_id) }}>
          <h3>{p.project_name}</h3><strong>{p.progress}<small>%</small></strong>
          {p.total_tasks === undefined ? <div className="thin flex"><i style={{ width: `${p.progress}%` }} /></div> : p.total_tasks > 0 && <Blocks project={p} tasks={own} />}
          <footer><span>{p.overdue_tasks > 0 ? <b className="flag">{p.overdue_tasks} late</b> : next ? `Next: ${shortDue(next)}` : `Ends ${formatDay(p.end_date)}`}</span>{people.length > 0 && <People people={people} />}</footer>
        </Link>
      );
    })}</section>
  );
}

export default function Hero({ data, describe }) {
  const { user, can } = useAuth();
  const { colorOf } = useWorkspace();
  const open = useOpenTask();
  const wide = can('ai.insights');
  const all = useApi('/tasks', { params: { scope: 'all', status: 'open' }, reloadOn: 'tasks' });
  const plan = useApi('/plan', { reloadOn: 'tasks' });
  const team = useApi(wide ? '/team' : null, { reloadOn: 'tasks' });
  const active = data.projects.filter((p) => p.status === 'Active');
  const ids = new Set(active.map((p) => p.project_id));
  const inActive = (all.data || []).filter((t) => ids.has(t.project_id));
  const tasks = wide ? inActive : inActive.filter((t) => t.assignees.some((a) => a.user_id === user.user_id));
  const late = tasks.filter((t) => t.is_overdue).length;
  const soon = tasks.filter((t) => t.due_date && daysFromToday(t.due_date) >= 0 && daysFromToday(t.due_date) <= 7).length;
  const hour = new Date().getHours();
  const gap = plan.data?.gap;
  const today = localDay();
  return (
    <>
      <section className="hero">
        <div>
          <h2>Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, {user.full_name.split(' ')[0]}</h2>
          <p>{wide ? '' : 'Your work: '}{late ? `${plural(late, 'task')} late` : wide ? 'Nothing late' : 'nothing late'}, {soon} due in the next seven days.</p>
          {plan.data?.total > 0 && <p className="gap"><strong>{Math.abs(gap)}h</strong>{gap > 0 ? 'behind plan' : gap < 0 ? 'ahead of plan' : 'exactly on plan'}{!wide && ' in your projects'}</p>}
        </div>
        <div className="fortnight min-h-52">
          <div className="days">{Array.from({ length: SPAN }, (_, i) => { const day = shiftDay(today, FROM + i); return <span key={day} className={day === today ? 'now' : ''}>{'SMTWTFS'[new Date(`${day}T00:00:00`).getDay()]}<b>{Number(day.slice(8))}</b></span>; })}</div>
          {lanes(tasks).map((row) => <div className="lane" key={row[0].t.task_id}>{row.map(({ t, a, b }) => <button type="button" key={t.task_id} onClick={() => open(t.task_id)} title={`${t.task_title}, ${shortDue(t)}`} style={{ '--c': colorOf(t.project_id), left: `${((a - FROM) / SPAN) * 100}%`, width: `${((b - a) / SPAN) * 100}%` }}><span>{t.task_title}</span></button>)}</div>)}
        </div>
      </section>
      <Tiles projects={active} tasks={inActive} />
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card title="Needs attention first" action={<Link className="font-semibold text-brand-dark" to="/tasks">All tasks</Link>}>{tasks.length ? tasks.slice(0, 6).map((t) => <TaskLine key={t.task_id} task={t} />) : <Empty>{all.loading ? 'Loading…' : 'Everything is done.'}</Empty>}</Card>
        <div className="grid gap-4">
          {team.data?.move && <section className="rounded-lg bg-ink p-5 text-panel"><h2 className="mb-3 text-[19px] font-semibold">Balance the workload</h2><MoveCard move={team.data.move} /></section>}
          {data.activity && <Card title="Latest activity" action={<Link className="font-semibold text-brand-dark" to="/activity">Full log</Link>}>{data.activity.slice(0, 5).map((a) => <p key={a.activity_id} className="act"><Avatar name={a.full_name || 'System'} size={30} /><span className="line-clamp-2">{describe(a)}</span></p>)}{!data.activity.length && <p className="text-muted">Nothing yet.</p>}</Card>}
          {data.meetings && <Card title="Upcoming meetings" action={<Link className="font-semibold text-brand-dark" to="/meetings">All meetings</Link>}>{data.meetings.length ? data.meetings.slice(0, 4).map((m) => <p key={m.meeting_id} className="act"><span className="grid size-7.5 shrink-0 place-items-center rounded-[10px] bg-sunken"><Icon name="meetings" size={18} /></span><span><b className="font-semibold">{m.title}</b><span className="block text-sm text-muted">{formatDateTime(m.start_time)}, {m.project_name}</span></span></p>) : <p className="text-muted">No meetings are planned.</p>}</Card>}
        </div>
      </div>
    </>
  );
}
