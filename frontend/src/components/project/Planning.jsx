/** Milestones, budget, risks and team of a project. */
import { useState } from 'react';
import { api } from '../../services/api';
import useApi from '../../hooks/useApi';
import { useFeedback } from '../../context/FeedbackContext';
import { BudgetBars } from '../charts';
import FormDialog from '../FormDialog';
import { Avatar, Badge, Button, Card, Empty, Loaded, Stat, Table } from '../ui';
import { formatDate, formatMoney } from '../../utils/format';

/** Dialog state plus delete-with-confirmation, shared by the lists below. */
function useEditor(base, reload) {
  const [item, setItem] = useState(null);
  const { run, confirm } = useFeedback();
  return {
    item, edit: setItem, close: () => setItem(null), run: async (action, success) => { if (await run(action, success)) reload(); },
    save: async (data, id) => { await (id ? api.put(`${base}/${id}`, data) : api.post(base, data)); setItem(null); reload(); },
    remove: async (id, title) => { if (await confirm({ title, text: 'This cannot be undone.', action: 'Delete' }) && await run(() => api.delete(`${base}/${id}`))) reload(); },
  };
}
const Row = ({ children }) => <span className="flex flex-wrap justify-end gap-1">{children}</span>;

export function Milestones({ project, reload, canEdit, canApprove }) {
  const base = `/projects/${project.project_id}/milestones`;
  const editor = useEditor(base, reload);
  const status = (m, value) => editor.run(() => api.patch(`${base}/${m.milestone_id}/status`, { status: value }));
  return (
    <Card title="Milestones" flush action={canEdit && <Button small onClick={() => editor.edit({})}>Add milestone</Button>}>
      {project.milestones.length ? (
        <Table columns={['Milestone', 'Due', 'Status', '']}>{project.milestones.map((m) => (
          <tr key={m.milestone_id}><td className="table-cell"><p className="font-medium">{m.title}</p>{m.description && <p className="text-sm text-muted">{m.description}</p>}</td><td className="table-cell whitespace-nowrap">{formatDate(m.due_date)}</td><td className="table-cell"><Badge>{m.status}</Badge></td>
            <td className="table-cell">{canEdit && <Row>{m.status === 'Pending' && <Button small kind="outline" onClick={() => status(m, 'Completed')}>Mark as completed</Button>}{m.status === 'Completed' && canApprove && <Button small onClick={() => status(m, 'Approved')}>Approve</Button>}{m.status !== 'Pending' && <Button small kind="quiet" onClick={() => status(m, 'Pending')}>Reopen</Button>}<Button small kind="quiet" onClick={() => editor.edit(m)}>Edit</Button><Button small kind="quiet" onClick={() => editor.remove(m.milestone_id, `Delete ${m.title}?`)}>Delete</Button></Row>}</td></tr>
        ))}</Table>) : <Empty>No milestones yet.</Empty>}
      <p className="border-t border-line px-4 py-3 text-sm text-muted">The client sees a milestone after the project manager approves it.</p>
      {editor.item && <FormDialog title={editor.item.milestone_id ? 'Edit milestone' : 'New milestone'} values={editor.item} onClose={editor.close} submitLabel="Save milestone" onSubmit={(d) => editor.save(d, editor.item.milestone_id)}
        fields={[{ name: 'title', label: 'Title', required: true, wide: true }, { name: 'due_date', label: 'Due date', type: 'date', nullable: true }, { name: 'description', label: 'Description', type: 'textarea', optional: true, nullable: true }]} />}
    </Card>
  );
}

export function Budget({ project, canEdit, reload }) {
  const base = `/projects/${project.project_id}/budget`;
  const query = useApi(base);
  const editor = useEditor(base, () => { query.reload(); reload(); });
  return (
    <Loaded query={query}>{({ budget, lines }) => {
      const total = (key) => lines.reduce((s, l) => s + Number(l[key]), 0);
      const spent = total('spent_amount');
      return (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3"><Stat label="Budget" value={formatMoney(budget)} note={`${formatMoney(total('allocated_amount'))} allocated`} /><Stat label="Spent" value={formatMoney(spent)} note={budget > 0 ? `${Math.round((spent / budget) * 100)}% of the budget` : undefined} bad={spent > budget} /><Stat label="Left" value={formatMoney(budget - spent)} bad={spent > budget} /></div>
          {total('allocated_amount') > budget && <p className="mb-4 rounded-md bg-amber-tint px-4 py-3 text-amber">The categories add up to more than the project budget.</p>}
          <Card title="Budget by category" flush action={canEdit && <Button small onClick={() => editor.edit({ allocated_amount: 0, spent_amount: 0 })}>Add category</Button>}>
            {lines.length ? <><div className="px-4"><BudgetBars lines={lines} /></div>
              <Table columns={['Category', 'Allocated', 'Spent', 'Left', '']}>{lines.map((l) => <tr key={l.budget_id}><td className="table-cell"><p className="font-medium">{l.category}</p>{l.note && <p className="text-sm text-muted">{l.note}</p>}</td><td className="table-cell tabular-nums">{formatMoney(l.allocated_amount)}</td><td className="table-cell tabular-nums">{formatMoney(l.spent_amount)}</td><td className={`table-cell tabular-nums ${l.spent_amount > l.allocated_amount ? 'font-medium text-danger' : ''}`}>{formatMoney(l.allocated_amount - l.spent_amount)}</td><td className="table-cell">{canEdit && <Row><Button small kind="quiet" onClick={() => editor.edit(l)}>Edit</Button><Button small kind="quiet" onClick={() => editor.remove(l.budget_id, `Delete ${l.category}?`)}>Delete</Button></Row>}</td></tr>)}</Table></> : <Empty>Add categories to plan and track spending.</Empty>}
          </Card>
          {editor.item && <FormDialog title={editor.item.budget_id ? 'Edit category' : 'New category'} values={editor.item} onClose={editor.close} submitLabel="Save category" onSubmit={(d) => editor.save(d, editor.item.budget_id)}
            fields={[{ name: 'category', label: 'Category', required: true, wide: true }, { name: 'allocated_amount', label: 'Allocated, in rupees', type: 'number', min: 0, step: 'any' }, { name: 'spent_amount', label: 'Spent, in rupees', type: 'number', min: 0, step: 'any' }, { name: 'note', label: 'Note', optional: true, nullable: true, wide: true }]} />}
        </>);
    }}</Loaded>
  );
}

export const riskFields = [
  { name: 'title', label: 'Risk', required: true, requiredMessage: 'Describe the risk.', wide: true }, { name: 'description', label: 'Details', type: 'textarea', optional: true, nullable: true },
  { name: 'level', label: 'Level', type: 'select', options: ['Low', 'Medium', 'High'] }, { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Mitigated', 'Closed'] }, { name: 'mitigation', label: 'What will reduce it', type: 'textarea', optional: true, nullable: true },
];
export function Risks({ project, canEdit }) {
  const base = `/projects/${project.project_id}/risks`;
  const query = useApi(base);
  const editor = useEditor(base, query.reload);
  return (
    <Card title="Risk list" flush action={canEdit && <Button small onClick={() => editor.edit({ level: 'Medium', status: 'Open' })}>Add risk</Button>}>
      <Loaded query={query}>{(risks) => (risks.length ? (
        <Table columns={['Risk', 'Level', 'Status', 'What will reduce it', '']}>{risks.map((r) => <tr key={r.risk_id}><td className="table-cell min-w-52"><p className="font-medium">{r.title}</p>{r.description && <p className="text-sm text-muted">{r.description}</p>}{r.source === 'AI' && <Badge tone="info">Found by AI</Badge>}</td><td className="table-cell"><Badge tone={{ High: 'bad', Medium: 'warn' }[r.level]}>{r.level}</Badge></td><td className="table-cell"><Badge>{r.status}</Badge></td><td className="table-cell min-w-52">{r.mitigation || <span className="text-muted">Not decided</span>}</td><td className="table-cell">{canEdit && <Row><Button small kind="quiet" onClick={() => editor.edit(r)}>Edit</Button><Button small kind="quiet" onClick={() => editor.remove(r.risk_id, 'Delete this risk?')}>Delete</Button></Row>}</td></tr>)}</Table>) : <Empty>No risks are recorded.</Empty>)}</Loaded>
      {editor.item && <FormDialog title={editor.item.risk_id ? 'Edit risk' : 'New risk'} fields={riskFields} values={editor.item} onClose={editor.close} submitLabel="Save risk" onSubmit={(d) => editor.save(d, editor.item.risk_id)} />}
    </Card>
  );
}

export function Team({ project, reload, canEdit }) {
  const base = `/projects/${project.project_id}/members`;
  const users = useApi(canEdit ? '/users' : null);
  const [adding, setAdding] = useState(false);
  const { run, confirm } = useFeedback();
  const inTeam = new Set(project.members.map((m) => m.user_id));
  const free = (users.data || []).filter((u) => !inTeam.has(u.user_id) && !['Client', 'Administrator'].includes(u.role) && u.is_active !== 0);
  const change = async (m, role) => { if (await run(() => api.post(base, { user_id: m.user_id, project_role: role }))) reload(); };
  const remove = async (m) => { if (await confirm({ title: `Remove ${m.full_name} from this project?`, text: 'Their open tasks here become unassigned.', action: 'Remove' }) && await run(() => api.delete(`${base}/${m.user_id}`))) reload(); };
  return (
    <Card title={`Team (${project.members.length})`} flush action={canEdit && <Button small onClick={() => setAdding(true)}>Add person</Button>}>
      <Table columns={['Name', 'Role here', 'Skills', 'Availability', '']}>{project.members.map((m) => (
        <tr key={m.user_id}><td className="table-cell"><div className="flex items-center gap-2"><Avatar name={m.full_name} /><div><p className="font-medium whitespace-nowrap">{m.full_name}</p><p className="text-sm text-muted">{m.job_title}</p></div></div></td>
          <td className="table-cell">{canEdit && m.project_role !== 'Manager' ? <select className="input w-auto py-1" aria-label={`Role of ${m.full_name}`} value={m.project_role} onChange={(e) => change(m, e.target.value)}><option>Member</option><option>Team Leader</option></select> : m.project_role}</td>
          <td className="table-cell min-w-44 text-sm">{m.skills || '-'}</td><td className="table-cell"><Badge>{m.availability_status}</Badge></td><td className="table-cell text-right">{canEdit && m.project_role !== 'Manager' && <Button small kind="quiet" onClick={() => remove(m)}>Remove</Button>}</td></tr>
      ))}</Table>
      {adding && users.data && <FormDialog title="Add a person" onClose={() => setAdding(false)} submitLabel="Add to project" values={{ project_role: 'Member' }} onSubmit={async (d) => { await api.post(base, d); setAdding(false); reload(); }}
        fields={[{ name: 'user_id', label: 'Person', type: 'select', number: true, required: true, requiredMessage: 'Choose a person.', empty: 'Choose a person', wide: true, options: free.map((u) => ({ value: u.user_id, label: `${u.full_name}${u.job_title ? `, ${u.job_title}` : ''} (${u.availability_status})` })) }, { name: 'project_role', label: 'Role here', type: 'select', options: ['Member', 'Team Leader'], hint: 'Team leaders assign and review tasks in this project.', wide: true }]} />}
    </Card>
  );
}
