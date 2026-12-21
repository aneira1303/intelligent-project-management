import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Form } from '../components/FormDialog';
import { COLORS, Drawing, Logo } from '../components/look';
import { Button } from '../components/ui';

const email = { name: 'email', label: 'Email', type: 'email', required: true, autoComplete: 'email' };
const password = (label, name = 'password') => ({
  name, label, type: 'password', required: true, autoComplete: 'new-password', hint: 'At least 8 characters, with a letter and a number.',
});
const link = 'font-medium text-brand-dark underline';

const BARS = [[6, 44, 0, 'p1'], [28, 56, 1, 'p2'], [14, 30, 2, 'p3'], [48, 46, 3, 'p4'], [20, 40, 1, 'p5'], [58, 34, 0, 'p6'], [8, 62, 2, 'p7'], [36, 38, 3, 'p8']];
function Shell({ title, children, footer }) {
  return (
    <main className="grid min-h-dvh grid-rows-[30dvh_1fr] bg-panel lg:grid-cols-[1.3fr_1fr] lg:grid-rows-1">
      <div className="login-art" aria-hidden="true">{BARS.map(([left, width, color, id], i) => <i key={id} style={{ left: `${left}%`, width: `${width}%`, top: `${5 + i * 12}%`, background: COLORS[color][0] }}><span className="portrait"><Drawing id={id} size={40} /></span></i>)}</div>
      <div className="flex items-center justify-center p-6"><div className="w-full max-w-sm"><p className="mb-8 flex items-center gap-2.5 text-[19px] font-bold tracking-tight"><Logo />IPM Platform</p><h1 className="mb-6 text-[40px] leading-[1.05] font-bold tracking-[-0.03em]">{title}</h1>{children}{footer && <p className="mt-6 text-muted">{footer}</p>}</div></div>
    </main>
  );
}
export function Login() {
  const { login, finishLogin } = useAuth();
  const [ticket, setTicket] = useState(null);
  if (ticket) {
    return (
      <Shell title="Enter your code" footer={<button type="button" className={link} onClick={() => setTicket(null)}>Start again</button>}>
        <Form key="code" grid={false} fields={[{ name: 'code', label: 'Code from your authenticator app', required: true, requiredMessage: 'Enter the code.', autoComplete: 'one-time-code', hint: 'No phone? Use one of your recovery codes.' }]} onSubmit={(d) => finishLogin({ ...d, ticket })} submitLabel="Log in" />
      </Shell>
    );
  }
  return (
    <Shell title="Log in" footer={<>No account yet? <Link className={link} to="/register">Create one</Link></>}>
      <Form key="password" grid={false} fields={[email, { name: 'password', label: 'Password', type: 'password', required: true, autoComplete: 'current-password' }]} onSubmit={async (d) => setTicket(await login(d))} submitLabel="Log in" />
      <p className="mt-4"><Link className={link} to="/forgot-password">Forgot your password?</Link></p>
    </Shell>
  );
}
export function Register() {
  const { register } = useAuth();
  const fields = [{ name: 'full_name', label: 'Full name', required: true, autoComplete: 'name' }, email, password('Password'),
    { name: 'account_type', label: 'I am', type: 'select', options: [{ value: 'Employee', label: 'A team member' }, { value: 'Client', label: 'A client' }], hint: 'An administrator can give you a different role later.' }];
  return <Shell title="Create an account" footer={<>Already registered? <Link className={link} to="/login">Log in</Link></>}><Form grid={false} fields={fields} values={{ account_type: 'Employee' }} onSubmit={register} submitLabel="Create account" /></Shell>;
}
const back = <Link className={link} to="/login">Go to log in</Link>;

export function ForgotPassword() {
  const [sentTo, setSentTo] = useState(null);
  const [note, setNote] = useState(null);
  const [done, setDone] = useState(null);
  const [wait, setWait] = useState(0);
  useEffect(() => { if (!wait) return undefined; const timer = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(timer); }, [wait]);
  const send = async (address) => { const { message } = await api.post('/auth/forgot-password', { email: address }); setNote(message); setSentTo(address); setWait(60); };
  if (done) return <Shell title="Password changed" footer={back}><p role="status">{done}</p></Shell>;
  if (!sentTo) return <Shell title="Reset your password" footer={back}><Form key="ask" grid={false} fields={[email]} submitLabel="Send reset email" onSubmit={(d) => send(d.email)} /></Shell>;
  return (
    <Shell title="Check your email" footer={back}>
      <p className="mb-5" role="status">{note} Use the link in it, or type the code here.</p>
      <Form key="code" grid={false} submitLabel="Change password" fields={[{ name: 'code', label: '6-digit code', required: true, requiredMessage: 'Enter the code from the email.', autoComplete: 'one-time-code' }, password('New password')]}
        onSubmit={async (d) => setDone((await api.post('/auth/reset-password', { ...d, email: sentTo })).message)} />
      <p className="mt-4"><button type="button" className={`${link} disabled:text-muted disabled:no-underline`} disabled={wait > 0} onClick={() => send(sentTo).catch((e) => setNote(errorMessage(e)))}>{wait ? `Send a new code in ${wait} s` : 'Send a new code'}</button></p>
    </Shell>
  );
}
/** Pages that open from a link in an email and ask for a new password. */
function PasswordFromLink({ title, label, action, onDone }) {
  const [params] = useSearchParams();
  const token = params.get('token');
  if (!token) return <Shell title={title} footer={back}><p>This link is not complete. Open it from the email again.</p></Shell>;
  return <Shell title={title} footer={back}><Form grid={false} fields={[password('New password')]} submitLabel={label} onSubmit={async (d) => onDone(await api.post(action, { ...d, token }))} /></Shell>;
}
export function ResetPassword() {
  const [message, setMessage] = useState(null);
  if (message) return <Shell title="Password changed" footer={back}><p role="status">{message}</p></Shell>;
  return <PasswordFromLink title="Choose a new password" label="Save password" action="/auth/reset-password" onDone={(r) => setMessage(r.message)} />;
}
export function AcceptInvite() {
  const { start } = useAuth();
  const navigate = useNavigate();
  return <PasswordFromLink title="Welcome. Choose a password" label="Start" action="/auth/accept-invite" onDone={(session) => { start(session); navigate('/', { replace: true }); }} />;
}
export function VerifyEmail() {
  const [params] = useSearchParams();
  const { user, setUser } = useAuth();
  const [result, setResult] = useState(null);
  const confirm = async () => {
    try {
      setResult((await api.post('/auth/verify-email', { token: params.get('token') || 'missing-token-in-address' })).message);
      if (user) setUser({ ...user, email_verified: true });
    } catch (error) { setResult(errorMessage(error)); }
  };
  return <Shell title="Confirm your email" footer={<Link className={link} to="/">Open IPM Platform</Link>}>{result ? <p role="status">{result}</p> : <Button onClick={confirm}>Confirm my address</Button>}</Shell>;
}
