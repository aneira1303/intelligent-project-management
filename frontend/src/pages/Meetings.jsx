import { useState } from 'react';
import { api } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useFeedback } from '../context/FeedbackContext';
import { EmailBar, EmailDialog, SEND_FIELD } from '../components/EmailTools';
import { Icon } from '../components/look';
import FormDialog from '../components/FormDialog';
import { Button, Card, Empty, Loaded, Modal, PageHeader, People, SourceNote } from '../components/ui';
import { formatDateTime, formatDay, formatTime, toLocalInput } from '../utils/format';

function MeetingDialog({ meeting, onClose, onSaved }) {
  const projects = useApi('/projects');
  const [projectId, setProjectId] = useState(meeting?.project_id || null);
  const project = useApi(projectId ? `/projects/${projectId}` : null);
  if (!projects.data || (meeting && !project.data)) return null;
  const fields = [
    { name: 'title', label: 'Title', required: true, wide: true },
    ...(meeting ? [] : [{ name: 'project_id', label: 'Project', type: 'select', number: true, required: true, requiredMessage: 'Choose a project.', empty: 'Choose a project', wide: true, options: projects.data.filter((p) => ['Active', 'Pending'].includes(p.status)).map((p) => ({ value: p.project_id, label: p.project_name })), rules: { onChange: (e) => setProjectId(Number(e.target.value) || null) } }]),
    { name: 'start_time', label: 'Starts', type: 'datetime-local', required: true, requiredMessage: 'Choose a start time.' }, { name: 'end_time', label: 'Ends', type: 'datetime-local', required: true, requiredMessage: 'Choose an end time.' },
    { name: 'participant_ids', label: 'People', type: 'people', required: true, requiredMessage: 'Choose at least one person.', options: (project.data?.members || []).map((m) => ({ value: m.user_id, label: m.full_name })), emptyText: 'Choose a project first.' },
    { name: 'location', label: 'Place or link', optional: true, nullable: true, wide: true }, { name: 'agenda', label: 'Agenda', type: 'textarea', optional: true, nullable: true }, SEND_FIELD,
  ];
  const values = meeting && { ...meeting, send_email: true, start_time: toLocalInput(meeting.start_time), end_time: toLocalInput(meeting.end_time), participant_ids: meeting.participants.map((p) => p.user_id) };
  return <FormDialog title={meeting ? 'Edit meeting' : 'New meeting'} fields={fields} values={values || { send_email: true }} submitLabel={meeting ? 'Save meeting' : 'Schedule meeting'} onClose={onClose} onSubmit={async (d) => { await (meeting ? api.put(`/meetings/${meeting.meeting_id}`, { ...d, project_id: meeting.project_id }) : api.post('/meetings', d)); onSaved(); onClose(); }} />;
}

function Notes({ meeting, onClose, onSaved }) {
  const { can } = useAuth();
  const { run } = useFeedback();
  const [notes, setNotes] = useState(meeting.notes || '');
  const [summary, setSummary] = useState(meeting.summary);
  const [busy, setBusy] = useState(null);
  const work = (name, action, done) => async () => { setBusy(name); if (await run(action, done)) onSaved(); setBusy(null); };
  return (
    <Modal title={meeting.title} onClose={onClose} wide>
      <label htmlFor="notes" className="mb-1 block font-medium">Notes or transcript</label><textarea id="notes" className="input" rows={9} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Paste a transcript, or write what was said and decided." />
      <div className="mt-3 flex flex-wrap gap-2"><Button kind="outline" busy={busy === 'save'} onClick={work('save', () => api.put(`/meetings/${meeting.meeting_id}/notes`, { notes }), 'Notes saved.')}>Save notes</Button>{can('ai.use') && <Button busy={busy === 'ai'} disabled={busy !== null || notes.trim().length < 40} onClick={work('ai', async () => setSummary(await api.post(`/ai/meetings/${meeting.meeting_id}/summary`, { notes })))}>Summarize</Button>}</div>
      {summary && <div className="mt-5 border-t border-line pt-4"><h3 className="font-semibold">Summary</h3><p>{summary.summary}</p>
        {summary.decisions.length > 0 && <><h3 className="mt-4 font-semibold">Decisions</h3><ul className="list-disc pl-5">{summary.decisions.map((d) => <li key={d}>{d}</li>)}</ul></>}
        {summary.action_items.length > 0 && <><h3 className="mt-4 font-semibold">Actions</h3><ul className="list-disc pl-5">{summary.action_items.map((a) => <li key={a.task}>{a.task}{(a.owner || a.due_date) && <span className="text-muted"> ({[a.owner, a.due_date && `due ${formatDay(a.due_date)}`].filter(Boolean).join(', ')})</span>}</li>)}</ul></>}<div className="mt-3"><SourceNote source={summary.source} /></div></div>}
    </Modal>
  );
}

export default function Meetings() {
  const { user, can } = useAuth();
  const { run, confirm } = useFeedback();
  const query = useApi('/meetings');
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const cancel = async (m) => { if (await confirm({ title: `Delete ${m.title}?`, text: 'Everyone invited to an upcoming meeting is told that it is cancelled.', action: 'Delete meeting' }) && await run(() => api.delete(`/meetings/${m.meeting_id}`))) query.reload(); };
  const list = (items, empty) => (items.length ? <ul className="divide-y divide-line">{items.map((m) => (
    <li key={m.meeting_id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0"><div className="min-w-0"><p className="font-medium">{m.title}</p><p className="text-sm">{formatDateTime(m.start_time)} to {formatTime(m.end_time)}</p><p className="text-sm text-muted">{m.project_name}</p>{m.location && <p className="text-sm break-words">{/^https?:\/\//.test(m.location) ? <a className="text-brand-dark underline" href={m.location} target="_blank" rel="noreferrer">Join online</a> : m.location}</p>}{m.agenda && <p className="mt-1 text-sm whitespace-pre-wrap text-muted">{m.agenda}</p>}</div>
      <div className="flex flex-wrap items-center gap-2"><People people={m.participants} />{(m.participants.some((p) => p.user_id === user.user_id) || m.organizer_id === user.user_id || can('projects.view_all')) && <Button small kind="outline" onClick={() => setDialog({ kind: 'email', meeting: m })}><Icon name="emails" size={18} />Email people</Button>}<Button small kind="outline" onClick={() => setDialog({ kind: 'notes', meeting: m })}>{m.summary ? 'Notes and summary' : 'Notes'}</Button>{(m.organizer_id === user.user_id || can('projects.view_all')) && <><Button small kind="quiet" onClick={() => setDialog({ kind: 'edit', meeting: m })}>Edit</Button><Button small kind="quiet" onClick={() => cancel(m)}>Delete</Button></>}</div></li>))}</ul> : <Empty>{empty}</Empty>);
  return (
    <>
      <PageHeader title="Meetings" text="Everyone invited gets an email with a calendar file, and a reminder 30 minutes before the start."><Button onClick={() => setDialog({ kind: 'edit' })}>New meeting</Button></PageHeader>
      <EmailBar kind="meetings" />
      <Loaded query={query}>{(all) => { const now = new Date().toISOString(); return <div className="grid gap-4"><Card title="Upcoming">{list(all.filter((m) => m.end_time >= now), 'No meetings are planned.')}</Card><Card title="Past">{list(all.filter((m) => m.end_time < now).reverse(), 'No past meetings.')}</Card></div>; }}</Loaded>
      {dialog?.kind === 'edit' && <MeetingDialog meeting={dialog.meeting} onClose={close} onSaved={query.reload} />}{dialog?.kind === 'email' && <EmailDialog title={`Email about ${dialog.meeting.title}`} url={`/meetings/${dialog.meeting.meeting_id}/email`} people={dialog.meeting.participants} chosen={dialog.meeting.participants.map((p) => p.user_id).filter((id) => id !== user.user_id)} withNotes={Boolean(dialog.meeting.notes || dialog.meeting.summary)} onClose={close} />}{dialog?.kind === 'notes' && <Notes meeting={dialog.meeting} onClose={close} onSaved={query.reload} />}
    </>
  );
}
