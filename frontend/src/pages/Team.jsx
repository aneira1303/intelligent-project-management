import useApi from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { Avatar } from '../components/look';
import MoveCard from '../components/MoveCard';
import { useOpenTask } from '../components/TaskDrawer';
import { Badge, Empty, Loaded, PageTitle } from '../components/ui';

/** Work of the next two weeks for each person, next to the hours they have. */
export default function Team() {
  const query = useApi('/team', { reloadOn: 'tasks' });
  const { colorOf } = useWorkspace();
  const open = useOpenTask();
  return (
    <>
      <PageTitle>Team</PageTitle>
      <Loaded query={query}>{({ people, move }) => {
        if (!people.length) return <div className="card"><Empty>Add people to your projects to see their work here.</Empty></div>;
        const most = Math.max(1, ...people.map((p) => Math.max(p.hours_due, p.capacity_hours)));
        return (
          <>
            {move && <section className="mb-4 rounded-lg bg-ink p-5 text-panel"><MoveCard move={move} /></section>}
            <div className="team">{[...people].sort((a, b) => b.hours_due / (b.capacity_hours || 1) - a.hours_due / (a.capacity_hours || 1)).map((p) => {
              const spare = Math.round((p.capacity_hours - p.hours_due) * 10) / 10;
              return (
                <article key={p.user_id}>
                  <header><Avatar name={p.full_name} size={60} plain /><div className="min-w-0"><h2>{p.full_name}</h2><p className="text-muted">{p.job_title}</p>{p.availability_status !== 'Available' && <Badge>{p.availability_status}</Badge>}</div></header>
                  <div><p><strong>{p.hours_due}h</strong> <span className={spare < 0 ? 'font-semibold text-danger' : 'text-muted'}>{spare < 0 ? `${-spare}h over` : `${spare}h free`} of {p.capacity_hours}h in two weeks</span></p>
                    <div className="load" style={{ '--cap': `${(p.capacity_hours / most) * 100}%` }}>{p.tasks.map((t) => <button type="button" key={t.task_id} onClick={() => open(t.task_id)} title={`${t.task_title}, ${Math.round(t.hours)}h left`} aria-label={`${t.task_title}, ${Math.round(t.hours)} hours left`} style={{ width: `${(t.hours / most) * 100}%`, '--c': colorOf(t.project_id) }}><span>{t.task_title}</span></button>)}</div></div>
                </article>
              );
            })}</div>
            <p className="text-[15px] text-muted">Each block is an open task, sized by its hours left and colored by project. The line marks the hours a person has in two weeks, without approved leave.</p>
          </>
        );
      }}</Loaded>
    </>
  );
}
