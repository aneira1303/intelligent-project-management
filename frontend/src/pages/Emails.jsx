import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { Form } from '../components/FormDialog';
import { Badge, Button, Card, Empty, Loaded, PageHeader, Table } from '../components/ui';
import { formatDateTime } from '../utils/format';

const PROVIDERS = { brevo: 'Emails are sent through Brevo.', smtp: 'Emails are sent through your SMTP server.', print: 'No email provider is set up, so emails are only printed in the backend terminal. Set BREVO_API_KEY or the SMTP values in backend/.env.' };

export default function Emails() {
  const { user } = useAuth();
  const { run, show } = useFeedback();
  const query = useApi('/emails');
  return (
    <>
      <PageHeader title="Email log" text="The last 200 emails. The text is not kept, because it can hold reset codes.">{<Button kind="outline" onClick={query.reload}>Refresh</Button>}</PageHeader>
      <Loaded query={query}>{({ provider, emails }) => (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_20rem]">
          <Card title="Emails" flush>{emails.length ? <Table columns={['When', 'To', 'Subject', 'Status', '']}>{emails.map((e) => <tr key={e.email_id}><td className="table-cell text-sm whitespace-nowrap">{formatDateTime(e.created_at)}</td><td className="table-cell">{e.to_email}</td><td className="table-cell min-w-44">{e.subject}{e.last_error && <p className="text-sm text-danger">{e.last_error}</p>}</td><td className="table-cell"><Badge>{e.status}</Badge>{e.attempts > 1 && <p className="text-sm text-muted">{e.attempts} tries</p>}</td><td className="table-cell">{e.status === 'Failed' && <Button small kind="outline" onClick={() => run(() => api.post(`/emails/${e.email_id}/retry`)).then(query.reload)}>Send again</Button>}</td></tr>)}</Table> : <Empty>No emails yet.</Empty>}</Card>
          <Card title="Test"><p className={`mb-4 ${provider === 'print' ? 'rounded-md bg-amber-tint px-3 py-2 text-amber' : 'text-muted'}`}>{PROVIDERS[provider]}</p><Form grid={false} submitLabel="Send test email" values={{ to: user.email }} fields={[{ name: 'to', label: 'Send to', type: 'email', required: true }]} onSubmit={async (d) => { const r = await api.post('/emails/test', d); show(r.status === 'Sent' ? 'Sent. Check the inbox and the spam folder.' : r.status === 'Printed' ? 'Printed in the backend terminal.' : `Not sent: ${r.last_error}`, r.last_error ? 'error' : 'success'); query.reload(); }} /></Card>
        </div>)}</Loaded>
    </>
  );
}
