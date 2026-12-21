import { Link } from 'react-router-dom';
import { BarList } from '../components/charts';
import { Badge, Card, Empty, Progress, Table } from '../components/ui';
import { daysFromToday, formatDay, formatMoney } from '../utils/format';

export const Stats = ({ children }) => <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
export const Grid = ({ children }) => <div className="grid items-start gap-4 lg:grid-cols-2">{children}</div>;
export const sum = (list, key) => list.reduce((total, item) => total + Number(item[key] || 0), 0);

export function ProjectTable({ projects, budget }) {
  if (!projects.length) return <Empty>No projects yet.</Empty>;
  return (
    <Table columns={['Project', 'Status', 'Progress', 'Overdue', ...(budget ? ['Budget used'] : []), 'Ends']}>
      {projects.map((p) => (
        <tr key={p.project_id}>
          <td className="table-cell min-w-44"><Link className="font-medium hover:underline" to={`/projects/${p.project_id}`}>{p.project_name}</Link></td>
          <td className="table-cell"><Badge>{p.status}</Badge></td><td className="table-cell min-w-36"><Progress value={p.progress} label={`${p.project_name} progress`} /></td>
          <td className={`table-cell tabular-nums ${p.overdue_tasks ? 'font-medium text-danger' : ''}`}>{p.overdue_tasks}</td>
          {budget && <td className="table-cell whitespace-nowrap"><span className={p.budget_used > 100 ? 'font-medium text-danger' : ''}>{p.budget_used}%</span> <span className="text-muted">of {formatMoney(p.budget)}</span></td>}
          <td className="table-cell whitespace-nowrap">{formatDay(p.end_date)}</td>
        </tr>
      ))}
    </Table>
  );
}
export const Workload = ({ people = [] }) => (
  <Card title="Workload, next two weeks">
    {people.length ? <BarList label="Share of available hours" unit="%" limit={100} data={[...people].sort((a, b) => b.load_percent - a.load_percent).slice(0, 10).map((p) => ({ name: p.full_name, value: p.load_percent }))} /> : <p className="text-muted">Nobody to show yet.</p>}
  </Card>
);
export const MilestoneList = ({ title, milestones, empty }) => (
  <Card title={title}>
    {milestones.length ? <ul className="space-y-2">{milestones.map((m) => <li key={m.milestone_id} className="flex justify-between gap-3"><div><p className="font-medium">{m.title}</p><p className="text-sm text-muted">{m.project_name}</p></div><span className={`text-sm whitespace-nowrap ${m.status === 'Pending' && m.due_date && daysFromToday(m.due_date) < 0 ? 'font-medium text-danger' : 'text-muted'}`}>{formatDay(m.due_date)}</span></li>)}</ul> : <p className="text-muted">{empty}</p>}
  </Card>
);
