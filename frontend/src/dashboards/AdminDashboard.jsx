import { Link } from 'react-router-dom';
import { BarList } from '../components/charts';
import { Card, Stat } from '../components/ui';
import { plural } from '../utils/format';
import { Grid, ProjectTable, Stats, Workload } from './shared';

export default function AdminDashboard({ data }) {
  const count = (status) => data.projects.filter((p) => p.status === status).length;
  return (
    <>
      {data.waiting_approval > 0 && <Link to="/approvals" className="mb-4 block rounded-md bg-amber-tint px-4 py-3 font-medium text-amber hover:underline">{plural(data.waiting_approval, 'project is', 'projects are')} waiting for your approval</Link>}
      <Stats>
        <Stat label="Registered users" value={data.users.total} note={`${data.users.staff} active employees`} /><Stat label="Projects" value={data.projects.length} note={`${count('Active')} active`} />
        <Stat label="Completed projects" value={count('Completed')} /><Stat label="Pending projects" value={count('Pending')} />
      </Stats>
      <Card title="Projects" flush className="mb-4"><ProjectTable projects={data.projects} budget /></Card>
      <Grid>
        <Workload people={data.workload} />
        <div className="grid gap-4">
          <Card title="Active users by role" action={<Link className="text-sm font-medium text-brand-dark" to="/users">Manage users</Link>}><BarList label="Active users" data={data.by_role} /></Card>
        </div>
      </Grid>
    </>
  );
}
