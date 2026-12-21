/** Invoices and change requests. */
import { useState } from 'react';
import { api, download } from '../../services/api';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import FormDialog from '../FormDialog';
import { Badge, Button, Card, Empty, Loaded, Table } from '../ui';
import { formatDate, formatDay, formatMoney, localDay } from '../../utils/format';

const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };

export function Invoices({ project, isClient, canEdit }) {
  const { run, confirm } = useFeedback();
  const base = `/projects/${project.project_id}/invoices`;
  const query = useApi(base);
  const [creating, setCreating] = useState(false);
  const act = (action, success) => run(action, success).then(query.reload);
  const status = (i, value, success) => act(() => api.patch(`${base}/${i.invoice_id}`, { status: value }), success);
  return (
    <Card title="Invoices" flush action={canEdit && <Button small onClick={() => setCreating(true)}>New invoice</Button>}>
      <Loaded query={query}>{({ invoices, rate }) => (<>
        {invoices.length ? <Table columns={['Number', 'Work period', 'Due', 'Total', 'Status', '']}>{invoices.map((i) => <tr key={i.invoice_id}><td className="table-cell font-medium whitespace-nowrap">{i.invoice_number}</td><td className="table-cell whitespace-nowrap">{formatDay(i.from_date)} to {formatDay(i.to_date)}</td><td className="table-cell whitespace-nowrap">{formatDate(i.due_date)}</td><td className="table-cell tabular-nums">{formatMoney(i.total)}</td><td className="table-cell"><Badge>{i.status}</Badge></td>
          <td className="table-cell"><span className="flex flex-wrap justify-end gap-1"><Button small kind="quiet" onClick={() => run(() => download(`${base}/${i.invoice_id}/pdf`))}>PDF</Button>{canEdit && i.status === 'Draft' && <><Button small onClick={() => status(i, 'Sent', project.client_id ? 'The client can see this invoice now.' : 'Marked as sent.')}>Send</Button><Button small kind="quiet" onClick={async () => { if (await confirm({ title: `Delete ${i.invoice_number}?`, text: 'Its hours can be billed again.', action: 'Delete invoice' })) act(() => api.delete(`${base}/${i.invoice_id}`)); }}>Delete</Button></>}{canEdit && i.status === 'Sent' && <Button small kind="outline" onClick={() => status(i, 'Paid', 'Marked as paid.')}>Mark as paid</Button>}</span></td></tr>)}</Table> : <Empty>{isClient ? 'No invoices yet.' : 'Create an invoice from the hours logged in this project.'}</Empty>}
        {creating && <FormDialog title="New invoice" submitLabel="Create draft" onClose={() => setCreating(false)} values={{ from_date: project.start_date, to_date: localDay(), due_date: inDays(30), rate: rate || '', tax_percent: 18 }} onSubmit={async (d) => { await api.post(base, d); setCreating(false); query.reload(); }}
          fields={[{ name: 'from_date', label: 'Work from', type: 'date', required: true }, { name: 'to_date', label: 'Work to', type: 'date', required: true, hint: 'Hours on earlier invoices are left out.' }, { name: 'rate', label: 'Rate per hour, in rupees', type: 'number', min: 0, step: 'any', required: true, requiredMessage: 'Enter an hourly rate.' }, { name: 'tax_percent', label: 'Tax, in percent', type: 'number', min: 0, max: 100, step: 'any', required: true, requiredMessage: 'Enter 0 if there is no tax.', hint: 'Ask your accountant which rate applies.' }, { name: 'due_date', label: 'Payment due', type: 'date', required: true }]} />}</>)}</Loaded>
    </Card>
  );
}

export function Changes({ project, canEdit }) {
  const { can } = useAuth();
  const base = `/projects/${project.project_id}/changes`;
  const query = useApi(base);
  const [creating, setCreating] = useState(false);
  return (
    <Card title="Change requests" action={canEdit && <Button small onClick={() => setCreating(true)}>Request a change</Button>}>
      <p className="mb-3 text-muted">Ask for a new end date or budget. An administrator decides, and an approved change updates the project.</p>
      <Loaded query={query}>{(list) => (list.length ? <ul className="divide-y divide-line">{list.map((c) => <li key={c.change_id} className="py-3"><div className="flex items-start justify-between gap-3"><p className="font-medium">{c.title}</p><Badge tone={c.status === 'Pending' ? 'warn' : undefined}>{c.status}</Badge></div><p>{c.reason}</p><p className="text-sm text-muted">{[c.new_end_date && `New end date ${formatDate(c.new_end_date)}`, Number(c.budget_change) ? `Budget ${c.budget_change > 0 ? '+' : ''}${formatMoney(c.budget_change)}` : null, `asked by ${c.requested_by_name}`].filter(Boolean).join(', ')}{c.decided_by_name && `. ${c.status} by ${c.decided_by_name}${c.decision_note ? `: ${c.decision_note}` : ''}`}</p></li>)}</ul> : <Empty>No changes were requested.</Empty>)}</Loaded>
      {creating && <FormDialog title="Request a change" submitLabel="Send request" onClose={() => setCreating(false)} onSubmit={async (d) => { await api.post(base, d); setCreating(false); query.reload(); }}
        fields={[{ name: 'title', label: 'Title', required: true, wide: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }, { name: 'new_end_date', label: 'New end date', type: 'date', optional: true, nullable: true }, ...(can('budget.view') ? [{ name: 'budget_change', label: 'Budget change, in rupees', type: 'number', step: 'any', optional: true, hint: 'Use a minus sign to lower it.' }] : [])]} />}
    </Card>
  );
}
