/** Chat, discussions, documents, client feedback and activity of a project. */
import { useEffect, useRef, useState } from 'react';
import { api, download } from '../../services/api';
import { on, sayTyping } from '../../services/live';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { describe } from '../../pages/Activity';
import FormDialog, { Form } from '../FormDialog';
import MentionInput from '../MentionInput';
import { UploadButton } from '../TaskDrawer';
import { Avatar, Button, Card, Empty, Loaded, Table } from '../ui';
import { formatDateTime, formatSize, plural, timeAgo } from '../../utils/format';

export function Chat({ project }) {
  const { user } = useAuth();
  const { run } = useFeedback();
  const base = `/projects/${project.project_id}/messages`;
  const query = useApi(base);
  const [text, setText] = useState('');
  const [more, setMore] = useState(true);
  const [typing, setTyping] = useState(null);
  const told = useRef(0);
  useEffect(() => { let timer; const stop = on('typing', (d) => { if (d.project_id !== project.project_id) return; setTyping(d.full_name); clearTimeout(timer); timer = setTimeout(() => setTyping(null), 3000); }); return () => { stop(); clearTimeout(timer); }; }, [project.project_id]);
  const write = (value) => { setText(value); if (value && Date.now() - told.current > 1500) { told.current = Date.now(); sayTyping(project.project_id); } };
  const list = useRef(null);
  const atEnd = useRef(true);
  const { setData } = query;
  // A message can arrive both from the reply to "send" and from the live connection.
  const add = (message) => setData((all) => (!all || all.some((m) => m.message_id === message.message_id) ? all : [...all, message].sort((a, b) => a.message_id - b.message_id)));
  useEffect(() => on('message', (message) => { if (message.project_id === project.project_id) add(message); }), [project.project_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [query.data]);
  const send = () => { const body = text.trim(); if (!body) return; atEnd.current = true; setText(''); run(async () => add(await api.post(base, { body }))).then((ok) => { if (!ok) setText(body); }); };
  const older = () => run(async () => { const rows = await api.get(base, { before: query.data[0].message_id }); atEnd.current = false; setMore(rows.length === 50); setData((all) => [...rows, ...all]); });
  return (
    <section className="card flex h-[min(38rem,70dvh)] flex-col" aria-label="Team chat">
      <Loaded query={query}>{(messages) => (
        <ul ref={list} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite" onScroll={(e) => { atEnd.current = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 60; }}>
          {messages.length >= 50 && more && <li className="text-center"><Button small kind="quiet" onClick={older}>Load older messages</Button></li>}
          {messages.map((m) => <li key={m.message_id} className={`flex gap-2 ${m.user_id === user.user_id ? 'flex-row-reverse' : ''}`}><Avatar name={m.full_name} /><div className={`max-w-[75%] rounded-lg px-3 py-2 ${m.user_id === user.user_id ? 'bg-tint' : 'bg-canvas'}`}><p className="text-sm"><span className="font-semibold">{m.full_name}</span> <span className="text-muted">{formatDateTime(m.created_at)}</span></p><p className="break-words whitespace-pre-wrap">{m.body}</p></div></li>)}
          {!messages.length && <Empty>No messages yet. Say hello to the team.</Empty>}
        </ul>)}</Loaded>
      <p className="h-5 px-4 text-sm text-muted" aria-live="polite">{typing && `${typing} is typing…`}</p>
      <div className="flex items-end gap-2 border-t border-line p-3"><MentionInput label="Message" rows={1} placeholder="Write a message. Use @ to mention someone." people={project.members} value={text} onChange={write} onEnter={send} /><Button onClick={send} disabled={!text.trim()}>Send</Button></div>
    </section>
  );
}

function Thread({ base, item, project }) {
  const query = useApi(`${base}/${item.discussion_id}/replies`);
  const { run } = useFeedback();
  const [text, setText] = useState('');
  const send = () => text.trim() && run(async () => { await api.post(`${base}/${item.discussion_id}/replies`, { body: text }); setText(''); query.reload(); });
  return (
    <div className="mt-3 border-t border-line pt-3"><Loaded query={query}>{(replies) => <ul className="space-y-3">{replies.map((r) => <li key={r.reply_id} className="flex gap-2"><Avatar name={r.full_name} /><div><p className="text-sm"><span className="font-semibold">{r.full_name}</span> <span className="text-muted">{timeAgo(r.created_at)}</span></p><p className="whitespace-pre-wrap">{r.body}</p></div></li>)}</ul>}</Loaded>
      <div className="mt-3 flex items-end gap-2"><MentionInput label="Reply" rows={1} placeholder="Write a reply" people={project.members} value={text} onChange={setText} onEnter={send} /><Button small disabled={!text.trim()} onClick={send}>Reply</Button></div></div>
  );
}
export function Discussions({ project, canEdit }) {
  const { user } = useAuth();
  const { run, confirm } = useFeedback();
  const base = `/projects/${project.project_id}/discussions`;
  const query = useApi(base);
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const remove = async (d) => { if (await confirm({ title: 'Delete this discussion?', text: 'All replies are deleted too.', action: 'Delete' }) && await run(() => api.delete(`${base}/${d.discussion_id}`))) query.reload(); };
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3"><p className="text-muted">For questions and decisions that should be easy to find later.</p><Button small onClick={() => setCreating(true)}>Start a discussion</Button></div>
      <Loaded query={query}>{(items) => (items.length ? <ul className="space-y-3">{items.map((d) => (
        <li key={d.discussion_id} className="card p-4"><h2 className="font-semibold">{d.title}</h2><p className="text-sm text-muted">{d.full_name}, {timeAgo(d.created_at)}</p><p className="mt-2 whitespace-pre-wrap">{d.body}</p>
          <div className="mt-2 flex gap-1"><Button small kind="quiet" aria-expanded={open === d.discussion_id} onClick={() => setOpen(open === d.discussion_id ? null : d.discussion_id)}>{open === d.discussion_id ? 'Hide replies' : d.reply_count ? plural(d.reply_count, 'reply', 'replies') : 'Reply'}</Button>{(canEdit || d.user_id === user.user_id) && <Button small kind="quiet" onClick={() => remove(d)}>Delete</Button>}</div>
          {open === d.discussion_id && <Thread base={base} item={d} project={project} />}</li>))}</ul> : <div className="card"><Empty>No discussions yet.</Empty></div>)}</Loaded>
      {creating && <FormDialog title="New discussion" submitLabel="Post" onClose={() => setCreating(false)} fields={[{ name: 'title', label: 'Title', required: true, wide: true }, { name: 'body', label: 'Message', type: 'textarea', rows: 5, required: true }]} onSubmit={async (d) => { await api.post(base, d); setCreating(false); query.reload(); }} />}
    </>
  );
}

export function Documents({ project, canEdit, isClient }) {
  const { user } = useAuth();
  const { run, confirm } = useFeedback();
  const base = `/projects/${project.project_id}/documents`;
  const query = useApi(base);
  const remove = async (f) => { if (await confirm({ title: `Delete ${f.original_name}?`, text: 'This cannot be undone.', action: 'Delete file' }) && await run(() => api.delete(`/files/${f.attachment_id}`))) query.reload(); };
  return (
    <Card title="Documents" flush action={!isClient && <UploadButton url={base} onDone={query.reload} />}>
      <Loaded query={query}>{(files) => (files.length ? (
        <Table columns={['File', 'Added by', 'Size', ...(canEdit ? ['Client can see it'] : []), '']}>{files.map((f) => <tr key={f.attachment_id}><td className="table-cell"><button type="button" className="text-left font-medium text-brand-dark underline" onClick={() => run(() => download(`/files/${f.attachment_id}`))}>{f.original_name}</button>{f.task_title && !isClient && <p className="text-sm text-muted">From task: {f.task_title}</p>}</td><td className="table-cell whitespace-nowrap">{f.full_name}<p className="text-sm text-muted">{timeAgo(f.created_at)}</p></td><td className="table-cell whitespace-nowrap">{formatSize(f.size_bytes)}</td>
          {canEdit && <td className="table-cell"><input type="checkbox" className="check" aria-label={`Client can see ${f.original_name}`} checked={Boolean(f.client_visible)} onChange={(e) => run(() => api.patch(`/files/${f.attachment_id}`, { client_visible: e.target.checked })).then(query.reload)} /></td>}<td className="table-cell text-right">{!isClient && (canEdit || f.uploaded_by === user.user_id) && <Button small kind="quiet" onClick={() => remove(f)}>Delete</Button>}</td></tr>)}</Table>) : <Empty>{isClient ? 'No documents are shared with you yet.' : 'No documents yet. Files can be up to 10 MB.'}</Empty>)}</Loaded>
    </Card>
  );
}

export function Updates({ project, isClient }) {
  const base = `/projects/${project.project_id}/feedback`;
  const query = useApi(base);
  const { show } = useFeedback();
  const [sent, setSent] = useState(0);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {isClient && <Card title="Send feedback"><Form key={sent} submitLabel="Send feedback" values={{ rating: '' }} onSubmit={async (d) => { await api.post(base, d); show('Feedback sent to the project manager.'); setSent(sent + 1); query.reload(); }}
        fields={[{ name: 'message', label: 'Your feedback', type: 'textarea', rows: 4, required: true, requiredMessage: 'Write your feedback.' }, { name: 'rating', label: 'Rating', type: 'select', number: true, empty: 'No rating', options: [5, 4, 3, 2, 1].map((n) => ({ value: n, label: `${n} of 5` })), optional: true, wide: true }]} /></Card>}
      <Card title="Feedback"><Loaded query={query}>{(items) => (items.length ? <ul className="space-y-4">{items.map((f) => <li key={f.feedback_id}><p className="text-sm text-muted">{f.full_name}, {timeAgo(f.created_at)}{f.rating && `, rated ${f.rating} of 5`}</p><p className="whitespace-pre-wrap">{f.message}</p></li>)}</ul> : <p className="text-muted">No feedback yet.</p>)}</Loaded></Card>
    </div>
  );
}

export function ProjectActivity({ project }) {
  const query = useApi(`/projects/${project.project_id}/activity`);
  return <Card title="Activity"><Loaded query={query}>{(items) => (items.length ? <ul className="space-y-2">{items.map((a) => <li key={a.activity_id} className="flex justify-between gap-3"><span>{describe(a)}</span><span className="text-sm whitespace-nowrap text-muted">{timeAgo(a.created_at)}</span></li>)}</ul> : <Empty>Nothing has happened yet.</Empty>)}</Loaded></Card>;
}
