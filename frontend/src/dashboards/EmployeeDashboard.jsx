import { Columns } from '../components/charts';
import TaskList from '../components/TaskList';
import { Card, Stat } from '../components/ui';
import { daysFromToday, formatDay, formatHours, localDay } from '../utils/format';
import { Grid, Stats, sum } from './shared';

export default function EmployeeDashboard({ data }) {
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return localDay(d); });
  const hours = new Map(data.hours_by_day.map((h) => [h.day, Number(h.hours)]));
  const overdue = data.my_tasks.filter((t) => t.is_overdue).length;
  return (
    <>
      <Stats>
        <Stat label="Open tasks" value={data.my_tasks.length} /><Stat label="Overdue" value={overdue} bad={overdue > 0} />
        <Stat label="Due in the next 7 days" value={data.my_tasks.filter((t) => t.due_date && daysFromToday(t.due_date) >= 0 && daysFromToday(t.due_date) <= 7).length} /><Stat label="Hours logged in 14 days" value={formatHours(sum(data.hours_by_day, 'hours'))} />
      </Stats>
      <Card title="My tasks, by deadline" flush className="mb-4"><TaskList tasks={data.my_tasks} empty="You have no open tasks." /></Card>
      <Grid>
        <Card title="Hours logged per day"><Columns label="Hours" unit=" h" data={days.map((d) => ({ name: formatDay(d), value: hours.get(d) || 0 }))} /></Card>
        <div className="grid gap-4"><Card title="Recently completed" flush><TaskList tasks={data.completed_tasks} showProject={false} empty="Completed tasks appear here." /></Card></div>
      </Grid>
    </>
  );
}
