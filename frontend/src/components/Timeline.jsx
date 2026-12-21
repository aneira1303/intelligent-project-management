/** Timeline of tasks and milestones. People who lead the project can drag a bar to change its dates. */
import { useRef, useState } from 'react';
import { api } from '../services/api';
import { emit } from '../services/live';
import { useFeedback } from '../context/FeedbackContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { daysFromToday, formatDay, localDay, plural } from '../utils/format';
import { Avatar, shortDue } from './look';
import { useOpenTask } from './TaskDrawer';
import { Empty } from './ui';

export const shiftDay = (day, n) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + n); return localDay(d); };
const STATE = { Pending: 'todo', 'In Progress': 'doing', 'In Review': 'review', Completed: 'done' };

/** "from" and "to" are days relative to today. Each project has its tasks and milestones. */
export default function Timeline({ projects, from, to, empty }) {
  const { run } = useFeedback();
  const { colorOf, canLead } = useWorkspace();
  const open = useOpenTask();
  const drag = useRef(null);
  const [live, setLive] = useState({});
  const span = to - from;
  const at = (day) => ((day - from) / span) * 100;
  const step = span > 100 ? 28 : span > 56 ? 14 : 7;
  const weeks = []; for (let d = from; d < to; d += step) weeks.push(d);
  const shown = projects.map((p) => ({ ...p, rows: p.tasks.filter((t) => t.start_date && t.due_date).sort((a, b) => a.start_date.localeCompare(b.start_date) || a.task_id - b.task_id) })).filter((p) => p.rows.length || p.milestones?.length);
  const undated = projects.reduce((sum, p) => sum + p.tasks.filter((t) => !t.start_date || !t.due_date).length, 0);
  if (!shown.length) return <div className="card"><Empty>{empty || 'Give tasks a start date and a due date to see them here.'}</Empty></div>;

  const shift = async (t, days) => {
    if (!days) return;
    const send = (n) => api.put(`/tasks/${t.task_id}`, { start_date: shiftDay(t.start_date, n), due_date: shiftDay(t.due_date, n) });
    await run(() => send(days), `${t.task_title} moved ${plural(Math.abs(days), 'day')} ${days > 0 ? 'later' : 'earlier'}.`, async () => { await send(0); emit('tasks'); });
    emit('tasks');
  };
  const moved = (e) => Math.round(((e.clientX - drag.current.x) / drag.current.w) * span);
  const handlers = (t) => (canLead(t.project_id) ? {
    onPointerDown: (e) => { if (e.button) return; drag.current = { x: e.clientX, w: e.currentTarget.parentElement.clientWidth }; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e) => { if (!drag.current?.w) return; const days = moved(e); if (days) drag.current.used = true; setLive({ id: t.task_id, days }); },
    onPointerUp: (e) => { if (!drag.current?.w) return; const days = moved(e); const { used } = drag.current; drag.current = used ? { skip: true } : null; setLive({}); if (used) shift(t, days); },
    onPointerCancel: () => { drag.current = null; setLive({}); },
    onKeyDown: (e) => { const days = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (days) { e.preventDefault(); shift(t, days); } },
  } : {});
  const click = (t) => { if (drag.current?.skip) { drag.current = null; return; } open(t.task_id); };
  const lines = <>{weeks.map((d) => <i key={d} className="week" style={{ left: `${at(d)}%` }} />)}{from < 0 && to > 0 && <i className="todayline" style={{ left: `${at(0)}%` }} />}</>;
  return (
    <>
      {shown.some((p) => canLead(p.project_id)) && <p className="mb-3 text-[15px] text-muted">Drag a bar to change its dates, or select it and use the left and right arrow keys.</p>}
      <div className="card overflow-x-auto p-6"><div className="gantt">
        <div className="g-row g-head"><span /><div>{weeks.filter((d) => Math.abs(d) >= step * 0.6 && at(d) < 95).map((d) => <span key={d} style={{ left: `${at(d)}%` }}>{formatDay(shiftDay(localDay(), d))}</span>)}{from < 0 && to > 0 && <span className="now" style={{ left: `${at(0)}%` }}>Today</span>}</div></div>
        {shown.map((p) => (
          <section key={p.project_id} style={{ '--c': colorOf(p.project_id) }}>
            {projects.length > 1 && <h2><i className="swatch" />{p.project_name}</h2>}
            {p.milestones?.length > 0 && <div className="g-row"><span>Milestones</span><div>{lines}{p.milestones.filter((m) => m.due_date).map((m) => { const day = daysFromToday(m.due_date); return day >= from && day <= to && <i key={m.milestone_id} className="diamond" role="img" style={{ left: `${at(day + 0.5)}%` }} title={`${m.title}, ${formatDay(m.due_date)}, ${m.status}`} aria-label={`${m.title}, ${formatDay(m.due_date)}`} />; })}</div></div>}
            {p.rows.map((t) => {
              const days = live.id === t.task_id ? live.days : 0;
              const a = Math.max(from, daysFromToday(t.start_date) + days);
              const b = Math.min(to, daysFromToday(t.due_date) + 1 + days);
              return (
                <div className="g-row" key={t.task_id}><span>{t.assignees[0] ? <Avatar name={t.assignees[0].full_name} size={26} /> : <i className="size-6.5 shrink-0 rounded-[34%] bg-sunken" />}{t.task_title}</span>
                  <div>{lines}{b > a ? <button type="button" {...handlers(t)} onClick={() => click(t)} className={`bar ${STATE[t.status]} ${t.is_overdue ? 'is-late' : ''}`} style={{ left: `${at(a)}%`, width: `${at(b) - at(a)}%`, cursor: canLead(t.project_id) ? undefined : 'pointer' }} title={`${t.task_title}, ${formatDay(t.start_date)} to ${formatDay(t.due_date)}, ${t.status}`} aria-label={`${t.task_title}, ${formatDay(t.start_date)} to ${formatDay(t.due_date)}, ${t.status}`}><span>{days ? formatDay(shiftDay(t.due_date, days)) : shortDue(t)}</span></button>
                    : <button type="button" className="relative px-2 text-sm text-muted hover:underline" onClick={() => open(t.task_id)}>{formatDay(t.start_date)} to {formatDay(t.due_date)}</button>}</div></div>
              );
            })}
          </section>
        ))}
      </div></div>
      {undated > 0 && <p className="mt-3 text-[15px] text-muted">{plural(undated, 'task')} without dates {undated === 1 ? 'is' : 'are'} not shown.</p>}
    </>
  );
}
/** One project from its first day to its last. */
export function ProjectTimeline({ project, tasks }) {
  const days = [...tasks.flatMap((t) => [t.start_date, t.due_date]), project.start_date, project.end_date, ...project.milestones.map((m) => m.due_date)].filter(Boolean).map(daysFromToday);
  return <Timeline projects={[{ ...project, tasks }]} from={Math.min(...days, 0) - 1} to={Math.max(...days, 7) + 2} />;
}
