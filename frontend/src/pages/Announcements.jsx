import { useState } from 'react';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog from '../components/FormDialog';
import { Badge, Button, Empty, Loaded, PageHeader } from '../components/ui';
import { timeAgo } from '../utils/format';

export default function Announcements() {
  const { user, can, isClient } = useAuth();
  const { run, confirm } = useFeedback();
  const query = useApi('/announcements', { reloadOn: 'notification' });
  const canPost = !isClient && (can('announcements.org') || can('projects.create') || can('ai.insights'));
  const projects = useApi(canPost ? '/projects' : null);
  const [creating, setCreating] = useState(false);
  const organization = can('announcements.org');
  const fields = [
    { name: 'project_id', label: 'Who is it for?', type: 'select', number: true, nullable: true, wide: true, empty: organization ? 'Everyone in the organization' : 'Choose a project', required: !organization, requiredMessage: 'Choose a project.', options: (projects.data || []).map((p) => ({ value: p.project_id, label: `${p.project_name} team` })) },
    { name: 'title', label: 'Title', required: true, wide: true }, { name: 'body', label: 'Message', type: 'textarea', rows: 5, required: true }, { name: 'client_visible', label: 'Also show this to the client', type: 'checkbox', hint: 'Works only when you choose a project.' },
  ];
  const remove = async (a) => { if (await confirm({ title: 'Delete this announcement?', text: 'This cannot be undone.', action: 'Delete' }) && await run(() => api.delete(`/announcements/${a.announcement_id}`))) query.reload(); };
  return (
    <>
      <PageHeader title={isClient ? 'Project updates' : 'Announcements'}>{canPost && <Button onClick={() => setCreating(true)}>New announcement</Button>}</PageHeader>
      <Loaded query={query}>{(items) => (items.length ? <ul className="max-w-3xl space-y-3">{items.map((a) => <li key={a.announcement_id} className="card p-4"><div className="flex items-start justify-between gap-3"><h2 className="font-semibold">{a.title}</h2>{!isClient && (a.user_id === user.user_id || organization) && <Button small kind="quiet" onClick={() => remove(a)}>Delete</Button>}</div><p className="text-sm text-muted">{a.full_name}, {timeAgo(a.created_at)}. For {a.project_name || 'everyone'}.{' '}{!isClient && a.client_visible ? <Badge tone="info">Client can see this</Badge> : null}</p><p className="mt-2 whitespace-pre-wrap">{a.body}</p></li>)}</ul> : <div className="card"><Empty>Nothing has been posted yet.</Empty></div>)}</Loaded>
      {creating && projects.data && <FormDialog title="New announcement" submitLabel="Post announcement" fields={fields} onClose={() => setCreating(false)} onSubmit={async (d) => { await api.post('/announcements', d); setCreating(false); query.reload(); }} />}
    </>
  );
}
