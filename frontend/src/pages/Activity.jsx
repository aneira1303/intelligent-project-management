import { useState } from 'react';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useFeedback } from '../context/FeedbackContext';
import { Button, Empty, Loaded, PageHeader, Table } from '../components/ui';
import { formatDateTime } from '../utils/format';

const TEXT = {
  'user.registered': 'registered', 'user.logged_in': 'logged in', 'user.password_reset': 'reset their password', 'user.password_changed': 'changed their password', 'user.availability': 'set availability to', 'user.created': 'created the user', 'user.updated': 'updated the user', 'role.updated': 'changed permissions of',
  'user.invited': 'invited', 'user.joined': 'accepted an invitation', 'user.reset_sent': 'sent a password reset to', 'user.two_factor_on': 'turned on two-factor login', 'user.two_factor_off': 'turned off two-factor login', 'user.api_token': 'created the API token',
  'sprint.started': 'started', 'sprint.completed': 'completed', 'change.requested': 'requested the change', 'change.approved': 'approved the change', 'change.rejected': 'rejected the change', 'automation.created': 'added the automation', 'webhook.created': 'added the webhook', 'invoice.created': 'created the invoice', 'invoice.status': 'updated the invoice', 'wiki.saved': 'saved the wiki page', 'task.bulk': 'changed several tasks:', 'task.imported': 'imported',
  'project.created': 'created the project', 'project.updated': 'edited the project', 'project.deleted': 'deleted the project', 'project.status': 'changed the status of', 'project.submitted': 'submitted for approval:', 'project.approved': 'approved the project', 'project.rejected': 'rejected the project', 'project.member_set': 'set team member', 'project.member_removed': 'removed a team member:',
  'milestone.status': 'updated the milestone', 'budget.added': 'added the budget category', 'budget.updated': 'changed the budget category', 'risk.added': 'added the risk', 'task.created': 'created the task', 'task.updated': 'edited the task', 'task.deleted': 'deleted the task', 'task.status': 'moved the task', 'task.approved': 'approved the task', 'task.changes_requested': 'asked for changes to',
  'task.emailed': 'sent an email about', 'meeting.emailed': 'sent an email about the meeting', 'file.uploaded': 'uploaded', 'announcement.posted': 'posted the announcement', 'report.exported': 'exported the report', 'report.written': 'wrote the report', 'ai.analysis': 'ran an AI analysis of',
};
const OWN = ['user.registered', 'user.logged_in', 'user.password_reset', 'user.password_changed', 'user.joined', 'user.two_factor_on', 'user.two_factor_off']; // The details only repeat the name.
export const describe = (a) => `${a.full_name || 'Someone'} ${TEXT[a.action] || a.action}${a.details && !OWN.includes(a.action) ? ` ${a.details}` : ''}`;

export default function Activity() {
  const query = useApi('/activity');
  const { run } = useFeedback();
  const [end, setEnd] = useState(false);
  const more = () => run(async () => { const rows = await api.get('/activity', { before: query.data.at(-1).activity_id }); setEnd(rows.length < 100); query.setData((all) => [...all, ...rows]); });
  return <><PageHeader title="Activity log" /><div className="card"><Loaded query={query}>{(items) => (items.length ? <><Table columns={['When', 'What happened', 'Project', 'IP address']}>{items.map((a) => <tr key={a.activity_id}><td className="table-cell whitespace-nowrap">{formatDateTime(a.created_at)}</td><td className="table-cell min-w-64">{describe(a)}</td><td className="table-cell">{a.project_name || '-'}</td><td className="table-cell text-sm text-muted">{a.ip_address}</td></tr>)}</Table>{items.length >= 100 && !end && <div className="border-t border-line p-3 text-center"><Button small kind="quiet" onClick={more}>Load more</Button></div>}</> : <Empty>Nothing has happened yet.</Empty>)}</Loaded></div></>;
}
