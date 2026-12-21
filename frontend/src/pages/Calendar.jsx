import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { emit } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { Icon } from '../components/look';
import { useOpenTask } from '../components/TaskDrawer';
import { shiftDay } from '../components/Timeline';
import { Button, Card, Loaded, PageTitle } from '../components/ui';
import { formatDay, formatTime, localDay, plural } from '../utils/format';

export default function Calendar() {
  const { can } = useAuth();
  const today = localDay();
  const [month, setMonth] = useState(`${today.slice(0, 7)}-01`);
  const [picked, setPicked] = useState(today);
  const [scope, setScope] = useState(can('ai.insights') ? 'all' : 'mine');
  const { colorOf, canLead, createTask } = useWorkspace();
  const { run } = useFeedback();
  const open = useOpenTask();
  const start = new Date(`${month}T00:00:00`);
  const lead = (start.getDay() + 6) % 7;
  const count = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, i) => shiftDay(month, i - lead));
  const query = useApi('/calendar', { params: { from: days[0], to: days.at(-1), scope }, reloadOn: 'tasks' });
  const go = (n) => setMonth(localDay(new Date(start.getFullYear(), start.getMonth() + n, 1)));

  const itemsOf = (data, day) => [
    ...data.leave.filter((l) => l.start_date <= day && l.end_date >= day).map((l) => ({ key: `l${l.leave_id}`, kind: 'leave', about: 'Leave', text: `${l.full_name}: leave` })),
    ...data.milestones.filter((m) => m.due_date === day).map((m) => ({ key: `m${m.milestone_id}`, kind: 'milestone', about: 'Milestone', text: m.title, to: `/projects/${m.project_id}?tab=milestones`, note: m.project_name })),
    ...data.meetings.filter((m) => localDay(new Date(m.start_time)) === day).map((m) => ({ key: `g${m.meeting_id}`, kind: 'meeting', about: 'Meeting', text: `${formatTime(m.start_time)} ${m.title}`, to: '/meetings', note: m.project_name })),
    ...data.tasks.filter((t) => t.due_date === day).map((t) => ({ key: `t${t.task_id}`, kind: t.status === 'Completed' ? 'done' : day < today ? 'late' : '', about: t.status === 'Completed' ? 'Finished task' : day < today ? 'Late task' : 'Task due', text: t.task_title, task: t, note: t.project_name }))];
  const chip = (i) => {
    const props = { className: `chip ${i.kind}`, title: `${i.about}: ${i.text}${i.note ? `, ${i.note}` : ''}`, style: i.task ? { '--c': colorOf(i.task.project_id) } : undefined };
    const free = i.task && canLead(i.task.project_id);
    if (i.task) return <button type="button" {...props} draggable={free} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i.task.task_id))} onClick={() => open(i.task.task_id)}>{i.text}</button>;
    return i.to ? <Link {...props} to={i.to}>{i.text}</Link> : <span {...props}>{i.text}</span>;
  };
  const drop = (day, data) => async (e) => {
    e.preventDefault();
    const task = data.tasks.find((t) => String(t.task_id) === e.dataTransfer.getData('text/plain'));
    if (!task || task.due_date === day) return;
    const url = `/tasks/${task.task_id}`;
    const { start_date, due_date } = task;
    await run(() => api.put(url, { due_date: day, ...(start_date > day ? { start_date: day } : {}) }), `${task.task_title} is now due ${formatDay(day)}.`, async () => { await api.put(url, { start_date, due_date }); emit('tasks'); });
    emit('tasks');
  };
  return (
    <>
      <PageTitle>Calendar</PageTitle>
      <Loaded query={query}>{(data) => data && (
        <div className="cal">
          <section className="card p-6 max-sm:p-3">
            <header className="flex-wrap"><h2 className="font-bold">{start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
              <select className="input w-auto" aria-label="Whose items" value={scope} onChange={(e) => setScope(e.target.value)}><option value="mine">Mine</option><option value="all">My projects</option></select>
              <button type="button" className="grid size-11 place-items-center rounded-md hover:bg-canvas" aria-label="Previous month" onClick={() => go(-1)}><Icon name="prev" /></button><Button kind="quiet" onClick={() => { setMonth(`${today.slice(0, 7)}-01`); setPicked(today); }}>Today</Button><button type="button" className="grid size-11 place-items-center rounded-md hover:bg-canvas" aria-label="Next month" onClick={() => go(1)}><Icon name="next" /></button></header>
            <div className="month">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <b key={d}>{d}</b>)}
              {days.map((day) => {
                const items = itemsOf(data, day);
                return <div key={day} onDragOver={(e) => e.preventDefault()} onDrop={drop(day, data)} className={[day.slice(0, 7) !== month.slice(0, 7) && 'out', day === today && 'now', day === picked && 'picked'].filter(Boolean).join(' ')}>
                  <button type="button" className="num" aria-pressed={day === picked} aria-label={`${formatDay(day)}, ${plural(items.length, 'item')}`} onClick={() => setPicked(day)}><span>{Number(day.slice(8))}</span></button>
                  {items.slice(0, 3).map((i) => <div key={i.key}>{chip(i)}</div>)}{items.length > 3 && <small>{items.length - 3} more</small>}</div>;
              })}</div>
          </section>
          <Card title={picked === today ? 'Today' : formatDay(picked)}>
            {itemsOf(data, picked).length ? <ul className="space-y-3">{itemsOf(data, picked).map((i) => <li key={i.key}>{i.task ? <button type="button" onClick={() => open(i.task.task_id)} className="text-left font-semibold hover:underline">{i.text}</button> : i.to ? <Link className="font-semibold hover:underline" to={i.to}>{i.text}</Link> : <span className="font-semibold">{i.text}</span>}<span className={`block text-sm ${i.kind === 'late' ? 'text-danger' : 'text-muted'}`}>{i.about}{i.note && `, ${i.note}`}</span></li>)}</ul> : <p className="text-muted">Nothing on this day.</p>}
            <div className="mt-3 -ml-3"><Button small kind="quiet" onClick={() => createTask({ preset: { due_date: picked, start_date: picked < today ? picked : today } })}>Add task for this day</Button></div>
          </Card>
        </div>)}</Loaded>
      <p className="mt-4 text-[15px] text-muted">Drag a task to another day to change its due date. You can also show these dates in Google Calendar or Outlook. <Link className="font-semibold text-brand-dark" to="/profile?tab=connections">Get your calendar link</Link></p>
    </>
  );
}
