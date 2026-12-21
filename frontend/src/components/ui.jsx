/** Small building blocks shared by every page. */
import { useId, useState } from 'react';
import { Dialog, IconButton, Tooltip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { createPortal } from 'react-dom';
import { NavLink, useSearchParams } from 'react-router-dom';
import { useWorkspace } from '../context/WorkspaceContext';
import { Avatar } from './look';

export { Avatar };

const BUTTONS = {
  primary: 'bg-brand text-white hover:bg-[#1529b0]',
  outline: 'bg-sunken text-ink hover:bg-line',
  quiet: 'text-brand-dark hover:bg-tint',
  danger: 'bg-[#c81e3a] text-white hover:bg-[#a3152d]',
};
export function Button({ kind = 'primary', small, busy, className = '', children, ...props }) {
  return (
    <button type="button" disabled={busy} {...props}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-semibold transition-colors disabled:opacity-55 ${small ? 'min-h-9 px-3 py-1 text-[15px]' : 'min-h-11.5 px-5 py-2'} ${BUTTONS[kind]} ${className}`}>
      {busy ? 'Please wait…' : children}
    </button>
  );
}
export const IconAction = ({ label, children, ...props }) => (
  <Tooltip title={label}><IconButton size="small" aria-label={label} {...props}>{children}</IconButton></Tooltip>
);

/** The page title goes into the top bar. The text and buttons stay above the content. */
export function PageTitle({ children }) {
  const { titleSlot } = useWorkspace();
  const heading = <h1 className="truncate text-[26px] leading-tight font-bold tracking-[-0.03em] sm:text-[34px]">{children}</h1>;
  return titleSlot ? createPortal(heading, titleSlot) : heading;
}
export function PageHeader({ title, text, children }) {
  return (
    <>
      <PageTitle>{title}</PageTitle>
      {(text || children) && <header className="mb-4 flex flex-wrap items-center justify-between gap-3">{text ? <p className="max-w-prose min-w-0 text-muted">{text}</p> : <span />}{children && <div className="flex flex-wrap gap-2">{children}</div>}</header>}
    </>
  );
}
export function Card({ title, action, children, className = '', flush }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {title && <div className="flex min-h-12 items-center justify-between gap-3 px-5 pt-4"><h2 className="text-[19px] leading-tight font-semibold">{title}</h2>{action}</div>}
      <div className={flush ? 'pt-3' : 'p-5'}>{children}</div>
    </section>
  );
}
export const Empty = ({ children, action }) => <div className="px-4 py-8 text-center text-muted"><p>{children}</p>{action && <div className="mt-3">{action}</div>}</div>;
export const Loading = () => <p className="p-6 text-muted" role="status">Loading…</p>;
export const Problem = ({ children, onRetry }) => (
  <div className="rounded-md bg-danger-tint px-4 py-3 text-danger" role="alert">{children}{onRetry && <button className="ml-3 font-semibold underline" type="button" onClick={onRetry}>Try again</button>}</div>
);
/** Shows loading and error states, then the content. */
export function Loaded({ query, children }) {
  if (query.loading) return <Loading />;
  if (query.error && !query.data) return <Problem onRetry={query.reload}>{query.error}</Problem>;
  return children(query.data);
}

const TONES = {
  good: 'bg-good-tint text-good', warn: 'bg-amber-tint text-amber', bad: 'bg-danger-tint text-danger', info: 'bg-tint text-brand-dark', plain: 'bg-sunken text-ink',
};
const TONE_OF = {
  Completed: 'good', Approved: 'good', Available: 'good', Low: 'plain', Balanced: 'good', 'Has room': 'info', Mitigated: 'good',
  Active: 'info', Sent: 'info', Paid: 'good', Printed: 'plain', Failed: 'bad', Queued: 'warn', Returned: 'bad', Planned: 'plain', 'In Progress': 'info', Submitted: 'warn', 'In Review': 'warn', 'On Hold': 'warn', Busy: 'warn', High: 'warn', Medium: 'plain',
  Critical: 'bad', Cancelled: 'bad', Rejected: 'bad', 'Changes Requested': 'bad', Overloaded: 'bad', 'On Leave': 'warn',
};
export const Badge = ({ children, tone }) => (
  <span className={`inline-flex items-center rounded-[7px] px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap ${TONES[tone || TONE_OF[children] || 'plain']}`}>{children}</span>
);
export const RiskBadge = ({ level }) => <Badge tone={{ High: 'bad', Medium: 'warn', Low: 'good' }[level]}>{level} risk</Badge>;

export function Progress({ value, label, tone }) {
  const shown = Math.min(100, Math.max(0, value));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 min-w-12 flex-1 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={shown} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`h-full rounded-full ${tone === 'bad' ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${shown}%` }} />
      </div>
      <span className="w-10 text-right text-sm tabular-nums">{Math.round(value)}%</span>
    </div>
  );
}
export function Stat({ label, value, note, bad }) {
  return (
    <div className="card px-5 py-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={`text-[34px] leading-tight font-bold tracking-[-0.04em] ${bad ? 'text-danger' : ''}`}>{value}</p>
      {note && <p className="text-sm text-muted">{note}</p>}
    </div>
  );
}
export const People = ({ people, size = 28 }) => (people.length
  ? <span className="faces items-center">{people.slice(0, 5).map((p) => <Avatar key={p.user_id} name={p.full_name} size={size} />)}{people.length > 5 && <span className="pl-2 text-sm">+{people.length - 5}</span>}</span>
  : <span className="text-sm text-muted">Nobody</span>);

/** Tabs kept in the address, so a link can open one directly. */
export function useTab(tabs) {
  const [params] = useSearchParams();
  const asked = params.get('tab');
  return tabs.some((t) => t.id === asked) ? asked : tabs[0]?.id;
}
const tabClass = (on) => `flex min-h-11 shrink-0 items-center rounded-md px-4 font-medium whitespace-nowrap ${on ? 'bg-ink text-panel' : 'hover:bg-sunken'}`;
export function Tabs({ tabs, active, base }) {
  return (
    <nav className="-mx-1 mb-4 flex gap-1 overflow-x-auto p-1" aria-label="Sections">
      {tabs.map((tab) => <NavLink key={tab.id} to={`${base}?tab=${tab.id}`} replace aria-current={active === tab.id ? 'page' : undefined} className={tabClass(active === tab.id)}>{tab.label}</NavLink>)}
    </nav>
  );
}
/** Tabs in groups: the first row shows groups, and the second row shows the pages of the open group. */
export function GroupTabs({ groups, active, base }) {
  const shown = groups.map((g) => ({ ...g, tabs: g.tabs.filter(Boolean) })).filter((g) => g.tabs.length);
  const current = shown.find((g) => g.tabs.some((t) => t.id === active));
  return (
    <div className="mb-4">
      <nav className="-mx-1 flex gap-1 overflow-x-auto p-1" aria-label="Project sections">
        {shown.map((g) => <NavLink key={g.label} to={`${base}?tab=${g.tabs[0].id}`} replace aria-current={g === current ? 'true' : undefined} className={tabClass(g === current)}>{g.label}</NavLink>)}
      </nav>
      {current?.tabs.length > 1 && <nav className="-mx-1 flex gap-1 overflow-x-auto p-1" aria-label={current.label}>
        {current.tabs.map((t) => <NavLink key={t.id} to={`${base}?tab=${t.id}`} replace aria-current={t.id === active ? 'page' : undefined} className={`flex min-h-10 shrink-0 items-center rounded-md px-4 text-[15px] font-medium whitespace-nowrap ${t.id === active ? 'bg-panel text-brand-dark' : 'text-muted hover:bg-sunken hover:text-ink'}`}>{t.label}</NavLink>)}
      </nav>}
    </div>
  );
}
export const LabelChip = ({ label }) => <span className="inline-flex items-center gap-1 rounded-[7px] border border-line px-2 py-0.5 text-[13px] whitespace-nowrap"><span className="size-2 rounded-full" style={{ background: label.color }} />{label.name}</span>;
/** A value that is shown once, with a copy button. */
export function CopyBox({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setCopied(true); } catch { setCopied(false); } };
  return <div className="mt-3"><p className="text-sm font-medium">{label}</p><div className="flex items-center gap-2"><code className="min-w-0 flex-1 rounded bg-canvas px-2 py-1.5 text-sm break-all">{value}</code><Button small kind="outline" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button></div></div>;
}
export function Modal({ title, onClose, children, wide }) {
  const id = useId();
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={wide ? 'md' : 'sm'} aria-labelledby={id}>
      <div className="flex items-center justify-between gap-3 pt-5 pr-4 pl-6">
        <h2 id={id} className="text-[26px] leading-tight font-bold">{title}</h2>
        <IconAction label="Close" onClick={onClose}><CloseIcon fontSize="small" /></IconAction>
      </div>
      <div className="overflow-y-auto p-6 pt-4">{children}</div>
    </Dialog>
  );
}
/** Says whether text came from Groq or from the built-in rules. */
export const SourceNote = ({ source }) => (
  <p className="text-sm text-muted">{source === 'groq' ? 'Written by an AI model. Check it before you rely on it.' : 'Made with built-in rules, because the Groq model was not available.'}</p>
);
export const Table = ({ columns, children }) => (
  <div className="overflow-x-auto"><table className="w-full"><thead><tr>{columns.map((c) => <th key={c} scope="col" className="table-head">{c}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
);
