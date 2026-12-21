import { useState } from 'react';
import { api } from '../services/api';
import { emit } from '../services/live';
import { Drawing, PORTRAIT_IDS } from '../components/look';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog, { Form } from '../components/FormDialog';
import { serverAddress } from '../components/project/Settings';
import { Badge, Button, Card, CopyBox, Empty, Loaded, Modal, PageHeader, Table, Tabs, useTab } from '../components/ui';
import { formatDate, timeAgo } from '../utils/format';

const currentPassword = { name: 'password', label: 'Your password', type: 'password', required: true, requiredMessage: 'Enter your password.', autoComplete: 'current-password', wide: true };
const browserName = (agent) => {
  const name = ['Edg', 'OPR', 'Firefox', 'Chrome', 'Safari'].find((b) => agent.includes(b));
  const system = [['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Windows', 'Windows'], ['Mac OS', 'Mac'], ['Linux', 'Linux']].find(([key]) => agent.includes(key))?.[1];
  return name ? `${{ Edg: 'Edge', OPR: 'Opera' }[name] || name}${system ? ` on ${system}` : ''}` : agent.slice(0, 60);
};

function Details() {
  const { user, setUser, isClient } = useAuth();
  const { show } = useFeedback();
  const fields = [{ name: 'full_name', label: 'Full name', required: true }, { name: 'phone', label: 'Phone', optional: true, nullable: true }, ...(isClient ? [] : [{ name: 'job_title', label: 'Job title', optional: true, nullable: true }, { name: 'skills', label: 'Skills', optional: true, nullable: true, hint: 'Separate skills with commas. Task suggestions use them.' }])];
  const { run } = useFeedback();
  const choose = (portrait) => run(async () => { setUser(await api.put('/users/me', { portrait })); emit('workspace'); }, 'Portrait saved.');
  return <div className="grid max-w-2xl gap-4">{!isClient && <Card title="Portrait"><p className="mb-3 text-muted">Colleagues see it next to your tasks and messages.</p><div className="flex flex-wrap gap-2" role="group" aria-label="Portrait">{PORTRAIT_IDS.map((id, i) => <button key={id} type="button" aria-label={`Portrait ${i + 1}`} aria-pressed={user.portrait === id} onClick={() => choose(id)} className="portrait aria-pressed:outline-3 aria-pressed:outline-offset-2 aria-pressed:outline-brand-dark"><Drawing id={id} size={56} /></button>)}<Button kind="quiet" onClick={() => choose(null)}>Use my initials</Button></div></Card>}<Card title="Your details"><Form fields={fields} values={user} submitLabel="Save details" onSubmit={async (d) => { setUser(await api.put('/users/me', d)); show('Details saved.'); }} /></Card></div>;
}

function TwoFactor() {
  const { user, setUser } = useAuth();
  const { show } = useFeedback();
  const [step, setStep] = useState(null);
  const on = () => setUser({ ...user, two_factor: true });
  return (
    <Card title="Two-factor login" action={<Badge tone={user.two_factor ? 'good' : 'plain'}>{user.two_factor ? 'On' : 'Off'}</Badge>}>
      <p className="mb-4 text-muted">Asks for a code from your phone after the password, so a stolen password is not enough.</p>
      {user.two_factor ? <Button kind="outline" onClick={() => setStep({ kind: 'off' })}>Turn off</Button> : <Button onClick={() => setStep({ kind: 'password' })}>Turn on</Button>}
      {step?.kind === 'password' && <FormDialog title="Turn on two-factor login" submitLabel="Continue" onClose={() => setStep(null)} fields={[currentPassword]} onSubmit={async (d) => setStep({ kind: 'scan', ...(await api.post('/account/two-factor/setup', d)) })} />}
      {step?.kind === 'scan' && <Modal title="Connect your phone" onClose={() => setStep(null)}><p>Scan this with an authenticator app, such as Google Authenticator or Microsoft Authenticator.</p><img src={step.qr} alt="QR code for the authenticator app" width="220" height="220" className="mx-auto my-3" /><CopyBox label="Or type this key" value={step.secret} /><div className="mt-5"><Form grid={false} submitLabel="Turn on" fields={[{ name: 'code', label: '6-digit code from the app', required: true, requiredMessage: 'Enter the code.', autoComplete: 'one-time-code' }]} onSubmit={async (d) => { const { recovery_codes: codes } = await api.post('/account/two-factor/enable', d); setStep({ kind: 'codes', codes }); on(); }} /></div></Modal>}
      {step?.kind === 'codes' && <Modal title="Save your recovery codes" onClose={() => setStep(null)}><p>Each code works once if you lose your phone. Store them somewhere safe. They are shown only now.</p><CopyBox label="Recovery codes" value={step.codes.join('  ')} /><div className="mt-5 flex justify-end"><Button onClick={() => setStep(null)}>I saved them</Button></div></Modal>}
      {step?.kind === 'off' && <FormDialog title="Turn off two-factor login" submitLabel="Turn off" onClose={() => setStep(null)} fields={[currentPassword, { name: 'code', label: 'Code from your app, or a recovery code', required: true, requiredMessage: 'Enter a code.', wide: true }]} onSubmit={async (d) => { await api.post('/account/two-factor/disable', d); setStep(null); setUser({ ...user, two_factor: false }); show('Two-factor login is off.'); }} />}
    </Card>
  );
}
function Security() {
  const { start } = useAuth();
  const { run, show } = useFeedback();
  const [changed, setChanged] = useState(0);
  const sessions = useApi('/account/sessions');
  const end = (id, success) => run(() => api.delete(`/account/sessions/${id}`), success).then(sessions.reload);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Password"><Form key={changed} grid={false} submitLabel="Change password" fields={[{ name: 'current_password', label: 'Current password', type: 'password', required: true, autoComplete: 'current-password' }, { name: 'new_password', label: 'New password', type: 'password', required: true, autoComplete: 'new-password', hint: 'At least 8 characters, with a letter and a number.' }]} onSubmit={async (d) => { start(await api.post('/auth/change-password', d)); setChanged(changed + 1); show('Password changed. Your other devices are signed out.'); sessions.reload(); }} /></Card>
      <TwoFactor />
      <Card title="Devices" flush className="lg:col-span-2" action={sessions.data?.length > 1 && <Button small kind="outline" onClick={() => end('others', 'Other devices are signed out.')}>Sign out all others</Button>}><Loaded query={sessions}>{(list) => <Table columns={['Device', 'Address', 'Last used', '']}>{list.map((s) => <tr key={s.session_id}><td className="table-cell font-medium" title={s.user_agent}>{browserName(s.user_agent)} {s.current && <Badge tone="good">This device</Badge>}</td><td className="table-cell">{s.ip_address}</td><td className="table-cell whitespace-nowrap">{timeAgo(s.last_seen_at)}</td><td className="table-cell text-right">{!s.current && <Button small kind="quiet" onClick={() => end(s.session_id, 'Signed out.')}>Sign out</Button>}</td></tr>)}</Table>}</Loaded></Card>
    </div>
  );
}
function EmailSettings() {
  const { show } = useFeedback();
  const query = useApi('/account/emails');
  return (
    <Loaded query={query}>{(s) => <Card title="Email notifications" className="max-w-2xl"><p className="mb-4 text-muted">Emails go out as soon as something happens. They also cover tasks you watch, tasks you created and tasks in projects you manage. Your own changes are not emailed to you. You see everything under the bell. Security emails are always sent.</p>
      <Form submitLabel="Save" values={{ email_notifications: s.email_notifications, daily_digest: s.daily_digest, ...s.categories }} onSubmit={async ({ email_notifications, daily_digest, ...categories }) => { await api.put('/account/emails', { email_notifications, daily_digest, categories }); show('Saved.'); }}
        fields={[{ name: 'email_notifications', label: 'Send me emails', type: 'checkbox', hint: 'Turn this off to stop all of the emails below.' }, ...Object.entries(s.labels).map(([name, label]) => ({ name, label, type: 'checkbox' })), { name: 'daily_digest', label: 'Daily summary at 8:30', type: 'checkbox', hint: 'Overdue tasks, tasks due soon and unread notifications in one email.' }]} /></Card>}</Loaded>
  );
}
function Connections() {
  const { run, confirm } = useFeedback();
  const tokens = useApi('/account/tokens');
  const [link, setLink] = useState(null);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState(null);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Calendar link"><p className="mb-4 text-muted">Shows your tasks, meetings, milestones and leave in Google Calendar, Outlook or Apple Calendar. Anyone with the link can read these dates, so keep it private.</p><div className="flex gap-2"><Button kind="outline" onClick={async () => { if (await confirm({ title: 'Make a calendar link?', text: 'If you made one before, the old link stops working.', action: 'Make link' })) run(async () => setLink((await api.post('/account/calendar')).path)); }}>Make a link</Button><Button kind="quiet" onClick={() => run(() => api.delete('/account/calendar'), 'The calendar link is off.').then(() => setLink(null))}>Turn off</Button></div>{link && <><CopyBox label="Your calendar link" value={serverAddress(link)} /><p className="mt-2 text-sm text-muted">In Google Calendar, choose Other calendars, From URL. It works when the app is online, not on localhost.</p></>}</Card>
      <Card title="API tokens" action={<Button small onClick={() => setCreating(true)}>New token</Button>}><p className="mb-3 text-muted">For your own scripts. A token can reach what you can see in projects, but never accounts or settings.</p><Loaded query={tokens}>{(list) => (list.length ? <ul className="divide-y divide-line">{list.map((t) => <li key={t.api_token_id} className="flex items-center justify-between gap-3 py-2"><span><span className="font-medium">{t.name}</span><span className="block text-sm text-muted">{t.read_only ? 'Read only' : 'Read and write'}, until {formatDate(t.expires_at)}, {t.last_used_at ? `used ${timeAgo(t.last_used_at).toLowerCase()}` : 'never used'}</span></span><Button small kind="quiet" onClick={() => run(() => api.delete(`/account/tokens/${t.api_token_id}`), 'Token deleted.').then(tokens.reload)}>Delete</Button></li>)}</ul> : <Empty>No tokens yet.</Empty>)}</Loaded></Card>
      {creating && <FormDialog title="New API token" submitLabel="Create token" onClose={() => setCreating(false)} values={{ read_only: true, days: 30 }} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'days', label: 'Works for, in days', type: 'number', min: 1, max: 365 }, { name: 'read_only', label: 'Read only', type: 'checkbox' }]} onSubmit={async (d) => { setMade((await api.post('/account/tokens', d)).token); setCreating(false); tokens.reload(); }} />}
      {made && <Modal title="Copy your token" onClose={() => setMade(null)}><p>It is shown only now. Send it in the header Authorization: Bearer.</p><CopyBox label="Token" value={made} /></Modal>}
    </div>
  );
}
export default function Profile() {
  const { user, isClient } = useAuth();
  const tabs = [{ id: 'details', label: 'Details' }, { id: 'security', label: 'Password and security' }, { id: 'emails', label: 'Email notifications' }, ...(isClient ? [] : [{ id: 'connections', label: 'Calendar and API' }])];
  const tab = useTab(tabs);
  return <><PageHeader title="Profile" text={`${user.email}, ${user.role}`} /><Tabs tabs={tabs} active={tab} base="/profile" />{{ details: <Details />, security: <Security />, emails: <EmailSettings />, connections: <Connections /> }[tab]}</>;
}
