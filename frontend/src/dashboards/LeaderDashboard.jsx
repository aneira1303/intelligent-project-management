import { Link } from 'react-router-dom';
import { TaskStack } from '../components/charts';
import TaskList from '../components/TaskList';
import { Card, Empty, Stat, Table } from '../components/ui';
import { Grid, Stats, sum, Workload } from './shared';

export default function LeaderDashboard({ data }) {
  const active = data.projects.filter((p) => p.status === 'Active');
  const open = data.team_tasks.reduce((s, p) => s + p.Pending + p['In Progress'] + p['In Review'], 0);
  return (
    <>
      <Stats><Stat label="Waiting for your review" value={data.pending_reviews.length} /><Stat label="Open team tasks" value={open} /><Stat label="Overdue in active projects" value={sum(active, 'overdue_tasks')} bad={sum(active, 'overdue_tasks') > 0} /><Stat label="My open tasks" value={data.my_tasks.length} /></Stats>
      <Card title="Waiting for your review" flush className="mb-4" action={<Link className="text-sm font-medium text-brand-dark" to="/approvals">All approvals</Link>}><TaskList tasks={data.pending_reviews} empty="Nothing is waiting for review." /></Card>
      <Grid>
        <Card title="Task distribution">{data.team_tasks.length ? <TaskStack data={data.team_tasks} /> : <p className="text-muted">No assigned tasks yet.</p>}</Card>
        <Workload people={data.workload} />
        <Card title="Team productivity, last 30 days" flush>{data.productivity.length ? (
          <Table columns={['Name', 'Completed', 'On time', 'Hours']}>{data.productivity.map((p) => <tr key={p.user_id}><td className="table-cell">{p.full_name}</td><td className="table-cell tabular-nums">{p.completed_tasks}</td><td className="table-cell tabular-nums">{p.on_time_rate === null ? '-' : `${Math.round(p.on_time_rate * 100)}%`}</td><td className="table-cell tabular-nums">{p.logged_hours}</td></tr>)}</Table>) : <Empty>No team members yet.</Empty>}</Card>
        <div className="grid gap-4"><Card title="My tasks" flush><TaskList tasks={data.my_tasks.slice(0, 5)} showProject={false} empty="You have no open tasks." /></Card></div>
      </Grid>
    </>
  );
}
