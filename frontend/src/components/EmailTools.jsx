/** Email controls for the task and meeting screens. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import FormDialog from './FormDialog';
import { Avatar, Icon } from './look';
import { Button, Modal } from './ui';

const KINDS = {
  tasks: { label: 'Email me about tasks', about: 'New tasks, changes, comments, files, reviews, deadlines and overdue tasks', categories: ['task', 'activity', 'review', 'comment', 'mention', 'deadline'] },
  meetings: { label: 'Email me about meetings', about: 'Invitations, changes, cancellations and reminders', categories: ['meeting'] },
};
/** A switch for the emails of this screen, with the reason if they cannot arrive. */
export function EmailBar({ kind }) {
  const { label, about, categories } = KINDS[kind];
  const { can } = useAuth();
  const { run } = useFeedback();
  const { data, setData } = useApi('/account/emails');
  if (!data) return null;
  const on = data.email_notifications && categories.every((c) => data.categories[c]);
  const change = async (event) => {
    const value = event.target.checked;
    const chosen = Object.fromEntries(categories.map((c) => [c, value]));
    const before = data;
    setData({ ...data, email_notifications: value || data.email_notifications, categories: { ...data.categories, ...chosen } });
    if (!await run(() => api.put('/account/emails', { ...(value ? { email_notifications: true } : {}), categories: chosen }), value ? 'Emails are on.' : 'Emails are off.')) setData(before);
  };
  const problem = data.provider === 'print' ? <>No email goes out yet, because email is not set up on the server. {can('emails.manage') && <Link className="font-semibold underline" to="/emails">Open Email log</Link>}</>
    : !data.has_mailbox ? <>{data.address} is a demo address without a mailbox. {can('users.manage') ? <Link className="font-semibold underline" to="/users">Change it under Users</Link> : 'Ask an administrator to change it under Users.'}</>
      : !data.email_verified ? 'Confirm your email address first. Use the link we sent you.' : null;
  return (
    <section className="card mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5" aria-label="Email notifications">
      <label className="flex items-center gap-3"><input type="checkbox" className="check" checked={on} onChange={change} /><span><span className="font-semibold">{label}</span><span className="block text-sm text-muted">{about}{!problem && on && `, sent to ${data.address}`}</span></span></label>
      <Link to="/profile?tab=emails" className="ml-auto text-[15px] font-semibold text-brand-dark">More email settings</Link>
      {problem && <p className="w-full rounded-md bg-amber-tint px-3.5 py-2 text-[15px] text-amber">{problem}</p>}
    </section>
  );
}

/** Sends an email to chosen people, then shows who got it. */
export function EmailDialog({ title, url, people, chosen, withNotes, onClose }) {
  const [results, setResults] = useState(null);
  if (results) {
    const sent = results.filter((r) => r.sent).length;
    return (
      <Modal title={sent === results.length ? 'Email sent' : `Sent to ${sent} of ${results.length}`} onClose={onClose}>
        <ul className="grid gap-3">{results.map((r) => <li key={r.user_id} className="flex items-center gap-3"><Avatar name={r.full_name} size={36} plain /><span className="min-w-0 flex-1"><span className="font-semibold">{r.full_name}</span><span className={`block text-sm ${r.sent ? 'text-good' : 'text-danger'}`}>{r.sent ? 'Sent' : r.reason}</span></span></li>)}</ul>
        <div className="mt-6 flex justify-end"><Button onClick={onClose}>Done</Button></div>
      </Modal>
    );
  }
  const fields = [
    { name: 'user_ids', label: 'Send to', type: 'people', faces: true, required: true, requiredMessage: 'Choose at least one person.', options: people.map((p) => ({ value: p.user_id, label: p.full_name })), emptyText: 'Add people first.' },
    { name: 'message', label: 'Message', type: 'textarea', optional: true, nullable: true, hint: 'The details are added below your message.' },
    ...(withNotes ? [{ name: 'include_notes', label: 'Include the notes and summary', type: 'checkbox' }] : []),
  ];
  return <FormDialog title={title} fields={fields} values={{ user_ids: chosen, include_notes: withNotes }} submitLabel="Send email" onClose={onClose} onSubmit={async (data) => setResults((await api.post(url, data)).results)} />;
}
/** Opens the dialog for one task. The people come from its project. */
export function EmailTaskButton({ task, small = true }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {small ? <button type="button" aria-label={`Email people about ${task.task_title}`} title="Email people" onClick={() => setOpen(true)} className="grid size-10 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink"><Icon name="emails" size={20} /></button>
        : <Button small kind="outline" onClick={() => setOpen(true)}><Icon name="emails" size={18} />Email people</Button>}
      {open && <TaskEmail task={task} onClose={() => setOpen(false)} />}
    </>
  );
}
function TaskEmail({ task, onClose }) {
  const full = useApi(task.people ? null : `/tasks/${task.task_id}`);
  const people = task.people || full.data?.people;
  return people ? <EmailDialog title={`Email about ${task.task_title}`} url={`/tasks/${task.task_id}/email`} people={people} chosen={task.assignees.map((a) => a.user_id)} onClose={onClose} /> : null;
}
export const SEND_FIELD = { name: 'send_email', label: 'Send email notifications', type: 'checkbox', hint: 'If you turn this off, people still see it under the bell.' };
