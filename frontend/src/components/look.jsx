/** Icons, portraits and small marks from the template. */
import { useWorkspace } from '../context/WorkspaceContext';
import { daysFromToday, formatDay } from '../utils/format';

const PATHS = {
  overview: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z', board: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z',
  timeline: 'M4 6h10M9 12h11M6 18h9', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', tasks: 'M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M11 6h9M11 13h9M11 19h9',
  team: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-4 2.5-6 6-6s6 2 6 6M16 4.5a3.5 3.5 0 010 6.5M17.5 14.5c2.5.6 3.5 2.5 3.5 5.5',
  reports: 'M4 20V4M4 20h16M8 16v-4M12 16V7M16 16v-6', assistant: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 16v5M16.5 18.5h5',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', plus: 'M12 5v14M5 12h14', menu: 'M4 7h16M4 12h16M4 17h16', close: 'M6 6l12 12M18 6L6 18',
  next: 'M9 5l7 7-7 7', prev: 'M15 5l-7 7 7 7', check: 'M5 13l4 4L19 7', chat: 'M4 5h16v11H10l-5 4v-4H4z', exit: 'M10 4H4v16h6M9 12h11M16 8l4 4-4 4',
  approvals: 'M4 4h16v16H4zM8 12l3 3 5-6', meetings: 'M3 7h12v10H3zM15 11l6-3v8l-6-3', time: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2', goals: 'M6 21V4h12l-3 4 3 4H6', announcements: 'M4 10v4h3l9 5V5l-9 5zM19 9v6',
  insights: 'M4 17l5-6 4 3 7-8M15 6h5v5', users: 'M12 11a4 4 0 100-8 4 4 0 000 8zM4 21c0-5 3-7 8-7s8 2 8 7', roles: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3', activity: 'M5 6v4h4M5.5 9.5A8 8 0 1112 20M12 8v4l3 2', emails: 'M3 6h18v12H3zM3 7l9 7 9-7',
  projects: 'M3 6h6l2 3h10v10H3z', bell: 'M6 17V11a6 6 0 0112 0v6l2 1H4zM10 21h4', file: 'M8 12l6-6a3 3 0 014 4l-8 8a5 5 0 01-7-7l7-7', steps: 'M4 5h6v6H4zM13 8h7M4 14h6v6H4zM13 17h7',
};
const SOLID = ['overview', 'board'];
export const Icon = ({ name, size, className = '' }) => <svg className={`icon ${SOLID.includes(name) ? 'solid' : ''} ${className}`} style={size ? { width: size, height: size } : undefined} viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
export const Logo = ({ size = 30 }) => <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0"><path d="M3 4h14v6H3z" fill="#ffcf4d" /><path d="M10 13h19v6H10z" fill="#ff8f70" /><path d="M5 22h13v6H5z" fill="#7fdcb0" /></svg>;

export const COLORS = [['#ff8f70', 'Coral'], ['#ffcf4d', 'Yellow'], ['#7cc7ff', 'Sky'], ['#7fdcb0', 'Mint'], ['#f7a8d8', 'Pink'], ['#c9b6ff', 'Lilac']];

// Background, skin, hair, shirt, hair style.
const PORTRAITS = {
  p1: ['#ffcf4d', '#c98a5e', '#2a1a17', '#2340e8', 'long'], p2: ['#7cc7ff', '#b3744a', '#17120f', '#ff8f70', 'short'], p3: ['#f7a8d8', '#d9a077', '#4a2416', '#14162b', 'bun'],
  p4: ['#7fdcb0', '#c48658', '#1d1715', '#ffffff', 'short'], p5: ['#c9b6ff', '#a86b43', '#120d0c', '#ffcf4d', 'long'], p6: ['#ff8f70', '#d29a6c', '#2b1b14', '#14162b', 'short'],
  p7: ['#7fdcb0', '#b97c50', '#1a1210', '#f7a8d8', 'bun'], p8: ['#7cc7ff', '#d6a27a', '#3a1f16', '#7fdcb0', 'long'], p9: ['#ffcf4d', '#a5683f', '#120e0d', '#7cc7ff', 'short'],
  p10: ['#c9b6ff', '#cf9468', '#231713', '#2340e8', 'short'], p11: ['#ff8f70', '#e0ad86', '#57301d', '#ffffff', 'bun'], p12: ['#f7a8d8', '#b87a4d', '#19120f', '#7fdcb0', 'short'],
};
export const PORTRAIT_IDS = Object.keys(PORTRAITS);
const HAIR = {
  long: 'M9 19c0-8 4-12 11-12s11 4 11 12v13h-5V18c-4 0-8-1-10-4-1 3-2 4-2 6v12H9z',
  short: 'M11 18c-1-7 3-11 9-11s10 4 9 11l-2-4c-5 1-9 0-11-2-1 2-3 3-5 6z',
  bun: 'M16 6a4 4 0 118 0c5 1 7 6 5 13l-3-5c-5 1-8 0-9-2-1 3-4 3-6 7-2-7 0-12 5-13z',
};
export function Drawing({ id, size }) {
  const [bg, skin, hair, shirt, style] = PORTRAITS[id];
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" fill={bg} />{style === 'long' && <path d="M9 18h22v15H9z" fill={hair} />}
      <path d="M6 42c0-8 5-11 14-11s14 3 14 11z" fill={shirt} /><path d="M16.5 25h7v7c-2 2-5 2-7 0z" fill={skin} /><ellipse cx="20" cy="20" rx="7.5" ry="8.5" fill={skin} /><path d={HAIR[style]} fill={hair} />
      <path d="M17 24.5c1.5 1.5 4.5 1.5 6 0" fill="none" stroke="#14162b" strokeWidth="1.2" strokeLinecap="round" /><path d="M17 20v.6M23 20v.6" stroke="#14162b" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
const initials = (name) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const colorFor = (name) => COLORS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLORS.length][0];
/** The portrait a person chose in their profile, or their initials. Use "plain" when the name is written next to it. */
export function Avatar({ name, size = 30, plain }) {
  const { portraitOf } = useWorkspace();
  const id = portraitOf(name);
  return <span {...(plain ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name, title: name })} className="portrait" style={{ width: size, height: size, fontSize: size * 0.38, background: colorFor(name) }}>{PORTRAITS[id] ? <Drawing id={id} size={size} /> : initials(name)}</span>;
}

const FILL = { Pending: 0, 'In Progress': 50, 'In Review': 75, Completed: 100 };
export const Ring = ({ status }) => <i className="ring" style={{ '--fill': `${FILL[status]}%` }} />;
export const Status = ({ status }) => <span className="status"><Ring status={status} />{status}</span>;
export const Priority = ({ level }) => <span className={`priority ${level}`}><i /><i /><i />{level}</span>;
export const ProjectTag = ({ id, name }) => { const { colorOf } = useWorkspace(); return <span className="tag" title={name} style={{ '--c': colorOf(id) }}>{name}</span>; };
export function shortDue(task) {
  if (!task.due_date) return 'No date';
  const days = daysFromToday(task.due_date);
  if (task.status === 'Completed') return formatDay(task.due_date);
  return days < 0 ? `${-days}d late` : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : formatDay(task.due_date);
}
export const Due = ({ task }) => <span className={`due ${task.is_overdue ? 'late' : ''}`}>{shortDue(task)}</span>;
