import { useState } from 'react';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog from '../components/FormDialog';
import { Badge, Button, Empty, Loaded, PageHeader, Table } from '../components/ui';
import { timeAgo } from '../utils/format';

export default function Users() {
  const { user: me, can } = useAuth();
  const { run, confirm } = useFeedback();
  const query = useApi('/users');
  const roles = useApi('/roles');
  const [editing, setEditing] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [filter, setFilter] = useState({ text: '', role: '' });
  const roleOptions = (roles.data?.roles || []).map((r) => ({ value: r.role_id, label: r.role_name }));
  const isNew = editing && !editing.user_id;
  const fields = [
    { name: 'full_name', label: 'Full name', required: true }, ...(isNew ? [{ name: 'email', label: 'Email', type: 'email', required: true }, { name: 'password', label: 'First password', type: 'password', required: true, autoComplete: 'new-password', hint: 'At least 8 characters, with a letter and a number. Ask them to change it.' }] : [{ name: 'email', label: 'Email', type: 'email', required: true, hint: 'They log in with it, and notifications go there.' }]),
    ...(isNew || can('roles.manage') ? [{ name: 'role_id', label: 'Role', type: 'select', number: true, required: true, options: roleOptions }] : []), { name: 'job_title', label: 'Job title', optional: true, nullable: true }, { name: 'phone', label: 'Phone', optional: true, nullable: true },
    { name: 'experience_years', label: 'Years of experience', type: 'number', min: 0, step: 'any' }, { name: 'weekly_capacity_hours', label: 'Working hours a week', type: 'number', min: 0, step: 'any' }, { name: 'skills', label: 'Skills', optional: true, nullable: true, wide: true, hint: 'Separate skills with commas. Task suggestions use them.' },
  ];
  const save = async (data) => { await (isNew ? api.post('/users', data) : api.put(`/users/${editing.user_id}`, data)); setEditing(null); query.reload(); };
  const toggle = async (u) => {
    if (u.is_active && !await confirm({ title: `Deactivate ${u.full_name}?`, text: 'They are signed out at once and cannot log in. Their work stays. You can activate them again later.', action: 'Deactivate' })) return;
    if (await run(() => api.put(`/users/${u.user_id}`, { is_active: !u.is_active }))) query.reload();
  };
  return (
    <>
      <PageHeader title="Users"><Button kind="outline" onClick={() => setInviting(true)}>Invite by email</Button><Button onClick={() => setEditing({ role_id: roleOptions.find((r) => r.label === 'Employee')?.value, weekly_capacity_hours: 40, experience_years: 0 })}>New user</Button></PageHeader>
      <div className="mb-4 flex flex-wrap gap-2"><input type="search" className="input max-w-64" aria-label="Search users" placeholder="Search name, email or skill" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} /><select className="input w-auto" aria-label="Role" value={filter.role} onChange={(e) => setFilter({ ...filter, role: e.target.value })}><option value="">All roles</option>{roleOptions.map((r) => <option key={r.value}>{r.label}</option>)}</select></div>
      <div className="card"><Loaded query={query}>{(users) => { const shown = users.filter((u) => `${u.full_name} ${u.email} ${u.skills}`.toLowerCase().includes(filter.text.toLowerCase()) && (!filter.role || u.role === filter.role)); return shown.length ? (
        <Table columns={['Name', 'Role', 'Skills', 'Availability', 'Last login', '']}>{shown.map((u) => <tr key={u.user_id} className={u.is_active ? '' : 'opacity-65'}><td className="table-cell"><p className="font-medium">{u.full_name}</p><p className="text-sm text-muted">{u.email}</p></td><td className="table-cell whitespace-nowrap">{u.role}<p className="text-sm text-muted">{u.job_title}</p></td><td className="table-cell min-w-44 text-sm">{u.skills || '-'}</td><td className="table-cell">{u.is_active ? <Badge>{u.availability_status}</Badge> : <Badge tone="bad">Deactivated</Badge>}</td><td className="table-cell whitespace-nowrap text-sm">{u.last_login_at ? timeAgo(u.last_login_at) : 'Never'}</td><td className="table-cell text-right whitespace-nowrap"><Button small kind="quiet" onClick={() => setEditing(u)}>Edit</Button>{u.user_id !== me.user_id && u.is_active ? <Button small kind="quiet" onClick={() => run(() => api.post(`/users/${u.user_id}/send-reset`), `Sent to ${u.email}.`)}>Send password email</Button> : null}{u.user_id !== me.user_id && <Button small kind="quiet" onClick={() => toggle(u)}>{u.is_active ? 'Deactivate' : 'Activate'}</Button>}</td></tr>)}</Table>) : <Empty>No users match.</Empty>; }}</Loaded></div>
      {inviting && roles.data && <FormDialog title="Invite a person" submitLabel="Send invitation" onClose={() => setInviting(false)} values={{ role_id: roleOptions.find((r) => r.label === 'Employee')?.value }}
        fields={[{ name: 'full_name', label: 'Full name', required: true }, { name: 'email', label: 'Email', type: 'email', required: true, hint: 'They get a link to choose their own password.' }, { name: 'role_id', label: 'Role', type: 'select', number: true, options: roleOptions }, { name: 'job_title', label: 'Job title', optional: true, nullable: true }]}
        onSubmit={async (d) => { await api.post('/users/invite', d); setInviting(false); query.reload(); }} />}
      {editing && roles.data && <FormDialog title={isNew ? 'New user' : `Edit ${editing.full_name}`} fields={fields} values={editing} submitLabel={isNew ? 'Create user' : 'Save user'} onClose={() => setEditing(null)} onSubmit={save} />}
    </>
  );
}
