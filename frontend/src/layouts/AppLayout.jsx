import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Badge as CountBadge, Drawer, IconButton, Popover } from '@mui/material';
import Search from '../components/Search';
import { api } from '../services/api';
import { emit, on } from '../services/live';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { useWorkspace, WorkspaceProvider } from '../context/WorkspaceContext';
import TaskDialog from '../components/TaskDialog';
import TaskDrawer, { useOpenTask } from '../components/TaskDrawer';
import { Avatar, Icon, Logo } from '../components/look';
import { Button, Loading } from '../components/ui';
import { AVAILABILITY } from '../utils/options';
import { getTheme, setTheme } from '../utils/theme';
import { timeAgo } from '../utils/format';

/** The menu. On medium screens it shrinks to icons, and on phones it opens from the side (full). */
function Navigation({ onNavigate, full }) {
  const { can, isClient } = useAuth();
  const { projects } = useWorkspace();
  const staff = !isClient;
  const label = full ? '' : 'hidden lg:inline';
  const groups = [
    [null, [['/', 'Overview', 'overview', true], ['/board', 'Board', 'board', staff], ['/timeline', 'Timeline', 'timeline', staff], ['/calendar', 'Calendar', 'calendar', staff], ['/tasks', 'Tasks', 'tasks', staff],
      ['/team', 'Team', 'team', can('ai.insights')], ['/reports', 'Reports', 'reports', can('reports.view')], ['/assistant', 'Assistant', 'assistant', staff && can('ai.use')]]],
    ['projects'],
    ['More', [['/approvals', 'Approvals', 'approvals', staff && (can('projects.approve') || can('ai.insights') || can('projects.create'))], ['/meetings', 'Meetings', 'meetings', staff], ['/time', 'Time and leave', 'time', staff], ['/goals', 'Goals', 'goals', staff],
      ['/announcements', isClient ? 'Project updates' : 'Announcements', 'announcements', true], ['/ai-analytics', 'AI analytics', 'insights', can('ai.insights')]]],
    ['Administration', [['/users', 'Users', 'users', can('users.manage')], ['/roles', 'Roles', 'roles', can('roles.manage') && can('users.manage')], ['/activity', 'Activity log', 'activity', can('activity.view')], ['/emails', 'Email log', 'emails', can('emails.manage')]]],
  ];
  const item = ({ isActive }) => `flex min-h-11 shrink-0 items-center gap-3 rounded-md font-medium whitespace-nowrap ${full ? 'px-3' : 'justify-center lg:justify-start lg:px-3'} ${isActive ? 'bg-white text-[#14162b]' : 'hover:bg-white/12'}`;
  const heading = `${full ? 'flex' : 'hidden lg:flex'} min-h-11 items-center justify-between pl-3 text-[15px] font-semibold`;
  const active = projects.filter((p) => ['Active', 'Pending', 'On Hold'].includes(p.status));
  const shown = (active.length ? active : projects).slice(0, 6);
  return (
    <div className="flex h-full flex-col bg-(--side) text-white">
      <Link to="/" onClick={onNavigate} aria-label="IPM Platform" className={`flex items-center gap-2.5 py-5 text-[19px] font-bold tracking-tight whitespace-nowrap ${full ? 'px-6' : 'justify-center lg:justify-start lg:px-6'}`}><Logo /><span className={label}>IPM Platform</span></Link>
      <div className="flex-1 overflow-y-auto px-3.5 pb-4 [scrollbar-width:none]">
        {groups.map(([title, links]) => {
          if (title === 'projects') {
            return (
              <nav key="projects" aria-label="Projects" className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-0.5">
                <div className={heading}><span>Projects</span>{can('projects.create') && <Link to="/projects?new=1" onClick={onNavigate} aria-label="New project" title="New project" className="grid size-11 place-items-center rounded-md hover:bg-white/12"><Icon name="plus" /></Link>}</div>
                {shown.map((p) => <NavLink key={p.project_id} to={`/projects/${p.project_id}`} onClick={onNavigate} title={p.project_name} aria-label={p.project_name} className={item}><i className="swatch mx-[3px]" style={{ '--c': p.color }} /><span className={`truncate ${label}`}>{p.project_name}</span></NavLink>)}
                <NavLink to="/projects" end onClick={onNavigate} title="All projects" aria-label="All projects" className={item}><Icon name="projects" /><span className={label}>All projects</span></NavLink>
              </nav>
            );
          }
          const allowed = links.filter((l) => l[3]);
          return allowed.length > 0 && (
            <nav key={title || 'main'} aria-label={title || 'Main'} className={`grid grid-cols-[minmax(0,1fr)] gap-0.5 ${title ? 'mt-3' : ''}`}>
              {title && <p className={heading}>{title}</p>}
              {allowed.map(([to, name, icon]) => <NavLink key={to} to={to} end={to === '/'} onClick={onNavigate} title={name} aria-label={name} className={item}><Icon name={icon} /><span className={label}>{name}</span></NavLink>)}
            </nav>
          );
        })}
      </div>
      <Account full={full} />
    </div>
  );
}

function Notifications() {
  const query = useApi('/notifications');
  const [anchor, setAnchor] = useState(null);
  const navigate = useNavigate();
  const { show } = useFeedback();
  const { setData, reload } = query;
  useEffect(() => on('notification', (item) => {
    setData((d) => ({ items: [item, ...(d?.items || [])], unread: (d?.unread || 0) + 1 }));
    show(item.body ? `${item.title}: ${item.body}`.slice(0, 160) : item.title, 'info');
  }), [setData, show]);
  const openItem = async (item) => {
    setAnchor(null);
    if (!item.is_read) api.post(`/notifications/${item.notification_id}/read`).then(reload, () => {});
    if (item.link) navigate(item.link);
  };
  const { items = [], unread = 0 } = query.data || {};
  return (
    <>
      <IconButton aria-label={`Notifications, ${unread} unread`} onClick={(e) => setAnchor(e.currentTarget)}><CountBadge badgeContent={unread} color="error" max={99}><Icon name="bell" size={24} /></CountBadge></IconButton>
      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <div className="w-[min(92vw,23rem)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><h2 className="text-[19px] font-semibold">Notifications</h2>{unread > 0 && <Button small kind="quiet" onClick={() => api.post('/notifications/read').then(reload)}>Mark all as read</Button>}</div>
          <ul className="max-h-96 overflow-y-auto">
            {items.map((n) => (
              <li key={n.notification_id}><button type="button" onClick={() => openItem(n)} className={`block w-full border-b border-line px-4 py-2.5 text-left hover:bg-canvas ${n.is_read ? '' : 'bg-tint'}`}>
                <span className="block font-medium">{n.title}{!n.is_read && <span className="sr-only"> (unread)</span>}</span>{n.body && <span className="line-clamp-2 text-sm">{n.body}</span>}<span className="block text-sm text-muted">{timeAgo(n.created_at)}</span>
              </button></li>
            ))}
            {!items.length && <li className="px-4 py-8 text-center text-muted">You have no notifications.</li>}
          </ul>
        </div>
      </Popover>
    </>
  );
}

function Timer() {
  const { data } = useApi('/timer', { reloadOn: 'timer' });
  const [, tick] = useState(0);
  const { run } = useFeedback();
  const open = useOpenTask();
  useEffect(() => { if (!data) return undefined; const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, [data]);
  if (!data) return null;
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(data.started_at)) / 1000));
  const clock = [seconds / 3600, (seconds / 60) % 60, seconds % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-md bg-panel py-1 pr-1 pl-4 text-[15px]">
      <button type="button" className="hidden max-w-36 truncate font-medium hover:underline xl:block" onClick={() => open(data.task_id)}>{data.task_title}</button><span className="tabular-nums">{clock}</span>
      <Button small onClick={() => run(() => api.post('/timer/stop'), 'Timer stopped and time saved.').then(() => { emit('timer'); emit('tasks'); })}>Stop</Button>
    </div>
  );
}

function Account({ full }) {
  const { user, setUser, logout, isClient } = useAuth();
  const { run } = useFeedback();
  const [anchor, setAnchor] = useState(null);
  const [look, setLook] = useState(getTheme);
  const setStatus = (event) => {
    const availability_status = event.target.value;
    run(async () => { await api.patch('/users/me/availability', { availability_status }); setUser({ ...user, availability_status }); }, `Your status is ${availability_status}.`);
  };
  return (
    <>
      <div className={`flex items-center gap-2.5 py-4 ${full ? 'px-5' : 'justify-center lg:justify-start lg:px-5'}`}>
        <button type="button" aria-label="Your account" onClick={(e) => setAnchor(e.currentTarget)} className="rounded-[14px]"><Avatar name={user.full_name} size={42} /></button>
        <span className={`min-w-0 text-[15px] leading-tight ${full ? '' : 'hidden lg:block'}`}><button type="button" className="block max-w-full truncate font-semibold hover:underline" onClick={(e) => setAnchor(e.currentTarget)}>{user.full_name}</button><button type="button" onClick={logout} className="text-sm underline underline-offset-3">Log out</button></span>
      </div>
      <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
        <div className="w-72 p-4">
          <p className="font-semibold">{user.full_name}</p><p className="mb-3 text-[15px] text-muted">{user.role}</p>
          {!isClient && <label className="mb-3 block text-[15px] font-medium">Availability<select className="input mt-1" value={user.availability_status} onChange={setStatus}>{AVAILABILITY.map((a) => <option key={a}>{a}</option>)}</select></label>}
          <label className="mb-3 block text-[15px] font-medium">Look<select className="input mt-1" value={look} onChange={(e) => { setLook(e.target.value); setTheme(e.target.value); }}><option value="auto">Same as this device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <Link to="/profile" onClick={() => setAnchor(null)} className="block rounded-md px-3 py-2.5 hover:bg-canvas">Profile and password</Link>
          <button type="button" onClick={logout} className="block w-full rounded-md px-3 py-2.5 text-left hover:bg-canvas">Log out</button>
        </div>
      </Popover>
    </>
  );
}

function VerifyBanner() {
  const { user } = useAuth();
  const { run } = useFeedback();
  if (user.email_verified) return null;
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-amber-tint px-4 py-3 text-amber"><p>Confirm your email address to get notifications by email. We sent a link to {user.email}.</p><Button small kind="outline" onClick={() => run(() => api.post('/account/resend-verification'), 'Sent. Check your inbox and spam folder.')}>Send it again</Button></div>;
}

function Shell() {
  const [menu, setMenu] = useState(false);
  const { isClient } = useAuth();
  const { projects, setTitleSlot, creating, createTask } = useWorkspace();
  const { pathname } = useLocation();
  const main = useRef(null);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);
  // On a project page, the new task belongs to that project.
  const here = Number(pathname.match(/^\/projects\/(\d+)$/)?.[1]) || undefined;
  const closed = projects.some((p) => p.project_id === here && ['Completed', 'Cancelled'].includes(p.status));
  return (
    <div className="flex h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-panel focus:p-2">Skip to content</a>
      <aside className="hidden w-18 shrink-0 sm:block lg:w-58"><Navigation /></aside>
      <Drawer open={menu} onClose={() => setMenu(false)}><div className="h-full w-68"><Navigation full onNavigate={() => setMenu(false)} /></div></Drawer>
      <main id="main" ref={main} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[90rem] px-4 pt-5 pb-8 sm:px-6 lg:px-8">
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" aria-label="Open menu" onClick={() => setMenu(true)} className="grid size-11.5 place-items-center rounded-md bg-panel sm:hidden"><Icon name="menu" /></button>
            <div ref={setTitleSlot} className="min-w-0 flex-1 max-sm:order-last max-sm:basis-full" />
            <div className="flex items-center gap-2 max-sm:ml-auto">
              {!isClient && <Timer />}<Search /><Notifications />
              {!isClient && <button type="button" aria-label="New task" onClick={() => createTask({ projectId: closed ? undefined : here })} className="inline-flex min-h-11.5 items-center justify-center gap-2 rounded-md bg-brand px-3 font-semibold whitespace-nowrap text-white hover:bg-[#1529b0] md:px-5"><Icon name="plus" /><span className="hidden md:inline">New task</span></button>}
            </div>
          </div>
          <VerifyBanner /><Suspense fallback={<Loading />}><Outlet /></Suspense>
        </div>
      </main>
      {!isClient && <TaskDrawer />}
      {creating && <TaskDialog projectId={creating.projectId} preset={creating.preset} onClose={() => createTask(null)} />}
    </div>
  );
}
export default function AppLayout() {
  return <WorkspaceProvider><Shell /></WorkspaceProvider>;
}
