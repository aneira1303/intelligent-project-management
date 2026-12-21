import { useState } from 'react';
import Markdown from 'react-markdown';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import FormDialog from '../FormDialog';
import { Button, Card, Empty, Loaded, SourceNote } from '../ui';
import { formatDateTime, timeAgo } from '../../utils/format';

// Raw HTML in a page is shown as text, and links with unsafe addresses are dropped by react-markdown.
const Text = ({ children }) => <div className="wiki"><Markdown components={{ a: ({ href, children: label }) => <a href={href} target="_blank" rel="noreferrer">{label}</a>, img: ({ alt }) => <span>{alt}</span> }}>{children}</Markdown></div>;

function Ask({ project, onOpen }) {
  const { run } = useFeedback();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const ask = async (e) => { e.preventDefault(); setBusy(true); await run(async () => setAnswer(await api.post(`/ai/projects/${project.project_id}/ask`, { question }))); setBusy(false); };
  return (
    <Card title="Ask the wiki" className="mb-4"><form className="flex gap-2" onSubmit={ask}><input className="input" aria-label="Question about this project" placeholder="How late can a patient cancel?" value={question} onChange={(e) => setQuestion(e.target.value)} /><Button type="submit" busy={busy} disabled={busy || question.trim().length < 3}>Ask</Button></form>
      {answer && <div className="mt-3" role="status"><p className="whitespace-pre-wrap">{answer.answer}</p>{answer.pages.length > 0 && <p className="mt-2 text-sm">From: {answer.pages.map((p) => <button key={p.page_id} type="button" className="mr-2 text-brand-dark underline" onClick={() => onOpen(p.page_id)}>{p.title}</button>)}</p>}{answer.pages.length > 0 && <SourceNote source={answer.source} />}</div>}</Card>
  );
}

function Page({ base, id, canDelete, onGone, onSaved }) {
  const query = useApi(`${base}/${id}`);
  const { run, confirm } = useFeedback();
  const [editing, setEditing] = useState(null);
  const [old, setOld] = useState(null);
  const fields = [{ name: 'title', label: 'Title', required: true, wide: true }, { name: 'body', label: 'Text', type: 'textarea', rows: 16, required: true, requiredMessage: 'Write something first.', hint: 'Markdown works: ## Heading, - list, **bold**, [link](https://…)' }];
  return (
    <Loaded query={query}>{(page) => (
      <Card title={old ? `${old.title}, version ${old.version}` : page.title} action={old ? <span className="flex gap-1"><Button small onClick={() => { setEditing({ title: old.title, body: old.body }); setOld(null); }}>Use this version</Button><Button small kind="quiet" onClick={() => setOld(null)}>Back to the latest</Button></span> : <span className="flex gap-1"><Button small kind="outline" onClick={() => setEditing(page)}>Edit</Button>{canDelete && <Button small kind="quiet" onClick={async () => { if (await confirm({ title: `Delete ${page.title}?`, text: 'All versions are deleted too. This cannot be undone.', action: 'Delete page' }) && await run(() => api.delete(`${base}/${id}`))) onGone(); }}>Delete</Button>}</span>}>
        <Text>{(old || page).body}</Text>
        <details className="mt-6 border-t border-line pt-3"><summary className="cursor-pointer text-sm text-muted">Version {page.version}, saved {timeAgo(page.updated_at)}. Show all versions</summary><ul className="mt-2 text-sm">{page.versions.map((v) => <li key={v.version} className="py-0.5"><button type="button" className="text-brand-dark underline" onClick={() => run(async () => setOld(v.version === page.version ? null : await api.get(`${base}/${id}/versions/${v.version}`)))}>Version {v.version}</button> <span className="text-muted">{formatDateTime(v.updated_at)}, {v.full_name || 'someone'}</span></li>)}</ul></details>
        {editing && <FormDialog title="Edit page" fields={fields} values={editing} submitLabel="Save page" onClose={() => setEditing(null)} onSubmit={async (d) => { await api.put(`${base}/${id}`, { ...d, version: page.version }); setEditing(null); query.reload(); onSaved(); }} />}
      </Card>)}</Loaded>
  );
}

export default function Wiki({ project, canDelete }) {
  const { can } = useAuth();
  const base = `/projects/${project.project_id}/wiki`;
  const query = useApi(base);
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const openPage = (id) => setParams((now) => { const next = new URLSearchParams(now); if (id) next.set('page', id); else next.delete('page'); return next; });
  return (
    <Loaded query={query}>{(pages) => {
      const current = Number(params.get('page')) || pages[0]?.page_id;
      return (
        <>{can('ai.use') && pages.length > 0 && <Ask project={project} onOpen={openPage} />}
          <div className="grid items-start gap-4 md:grid-cols-[14rem_1fr]">
            <Card title="Pages" action={<Button small onClick={() => setCreating(true)}>New</Button>}><ul className="-mx-2">{pages.map((p) => <li key={p.page_id}><button type="button" aria-current={p.page_id === current ? 'page' : undefined} className={`w-full rounded-md px-2 py-1.5 text-left ${p.page_id === current ? 'bg-tint font-medium' : 'hover:bg-canvas'}`} onClick={() => openPage(p.page_id)}>{p.title}</button></li>)}{!pages.length && <li className="px-2 text-muted">No pages yet.</li>}</ul></Card>
            {current ? <Page key={current} base={base} id={current} canDelete={canDelete} onSaved={query.reload} onGone={() => { openPage(null); query.reload(); }} /> : <div className="card"><Empty>Write down rules, decisions and how-tos, so the team can find them later.</Empty></div>}
          </div>
          {creating && <FormDialog title="New page" submitLabel="Create page" onClose={() => setCreating(false)} fields={[{ name: 'title', label: 'Title', required: true, wide: true }, { name: 'body', label: 'Text', type: 'textarea', rows: 12, required: true, requiredMessage: 'Write something first.', hint: 'Markdown works: ## Heading, - list, **bold**, [link](https://…)' }]} onSubmit={async (d) => { const made = await api.post(base, d); setCreating(false); await query.reload(); openPage(made.page_id); }} />}</>);
    }}</Loaded>
  );
}
