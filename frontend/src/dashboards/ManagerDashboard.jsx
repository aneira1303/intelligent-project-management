import { Link } from 'react-router-dom';
import useApi from '../hooks/useApi';
import { Card, Loaded, RiskBadge, Stat } from '../components/ui';
import { formatDay, formatMoney } from '../utils/format';
import { Grid, MilestoneList, ProjectTable, Stats, sum, Workload } from './shared';

function Risks() {
  const query = useApi('/ai/portfolio');
  return (
    <Card title="AI risk outlook" action={<Link className="text-sm font-medium text-brand-dark" to="/ai-analytics">Details</Link>}>
      <Loaded query={query}>{(items) => (items.length ? (
        <ul className="space-y-3">{items.map((i) => (
          <li key={i.project_id}><div className="flex items-center justify-between gap-3"><Link className="font-medium hover:underline" to={`/projects/${i.project_id}?tab=ai`}>{i.project_name}</Link><RiskBadge level={i.analysis.risk.level} /></div>
            <p className="text-sm text-muted">Likely to finish {formatDay(i.analysis.deadline.predicted_finish)}. Planned for {formatDay(i.end_date)}.</p><p className="text-sm">{i.analysis.recommendations[0]?.title}</p></li>
        ))}</ul>) : <p className="text-muted">Projects with tasks appear here when they are active.</p>)}</Loaded>
    </Card>
  );
}
export default function ManagerDashboard({ data }) {
  const active = data.projects.filter((p) => p.status === 'Active');
  return (
    <>
      <Stats>
        <Stat label="Active projects" value={active.length} note={`${data.projects.length} in total`} /><Stat label="Overdue tasks" value={sum(active, 'overdue_tasks')} bad={sum(active, 'overdue_tasks') > 0} />
        <Stat label="Tasks without an owner" value={sum(active, 'unassigned_tasks')} />{active[0]?.budget !== undefined && <Stat label="Spent on active projects" value={formatMoney(sum(active, 'spent'))} note={`of ${formatMoney(sum(active, 'budget'))}`} />}
      </Stats>
      <Card title="Projects" flush className="mb-4"><ProjectTable projects={data.projects} budget={data.projects[0]?.budget !== undefined} /></Card>
      <Grid><Workload people={data.workload} /><div className="grid gap-4"><Risks /><MilestoneList title="Next milestones" milestones={data.milestones} empty="No open milestones." /></div></Grid>
    </>
  );
}
