/** Project settings: labels, fields, board limits, automations, webhooks, GitHub, import and templates. */
import { useRef, useState } from 'react';
import { api, API_URL, download } from '../../services/api';
import { emit } from '../../services/live';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import FormDialog, { Form } from '../FormDialog';
import { Badge, Button, Card, CopyBox, LabelChip, Loaded, Modal, Table } from '../ui';
import { PRIORITIES, TASK_STATUSES } from '../../utils/options';
import { formatDateTime, formatDay, plural } from '../../utils/format';

const EVENTS = { 'task.created': 'A task is created', 'task.in_review': 'A task goes to review', 'task.completed': 'A task is completed', 'task.overdue': 'A task becomes overdue' };
const ACTIONS = { set_priority: 'Set the priority', add_label: 'Add a label', assign: 'Assign a person', comment: 'Add a comment', notify_manager: 'Notify the manager' };
const COLORS = [['#1757ac', 'Blue'], ['#1a6f61', 'Green'], ['#8a5a00', 'Amber'], ['#b42f30', 'Red'], ['#6d3fb2', 'Purple'], ['#596763', 'Grey']];
export const serverAddress = (path) => `${API_URL || window.location.origin}${path}`;

function AutomationDialog({ project, labels, onClose, onSave }) {
  const [rule, setRule] = useState({ name: '', trigger_event: 'task.created', condition_priority: '', action: 'set_priority', action_value: '' });
  const { run } = useFeedback();
  const set = (key, extra = {}) => (e) => setRule({ ...rule, ...extra, [key]: e.target.value });
  const choices = { set_priority: PRIORITIES.map((p) => [p, p]), add_label: labels.map((l) => [l.label_id, l.name]), assign: project.members.map((m) => [m.user_id, m.full_name]) }[rule.action];
  return (
    <Modal title="New automation" onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); run(() => onSave({ ...rule, condition_priority: rule.condition_priority || null })); }}>
        <label className="text-sm font-medium">Name<input className="input mt-1" required maxLength={120} value={rule.name} onChange={set('name')} /></label>
        <label className="text-sm font-medium">When<select className="input mt-1" value={rule.trigger_event} onChange={set('trigger_event')}>{Object.entries(EVENTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-sm font-medium">Only for<select className="input mt-1" value={rule.condition_priority} onChange={set('condition_priority')}><option value="">All tasks</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p} priority</option>)}</select></label>
        <label className="text-sm font-medium">Then<select className="input mt-1" value={rule.action} onChange={set('action', { action_value: '' })}>{Object.entries(ACTIONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-sm font-medium">{choices ? 'Which one' : 'Message'}{choices ? <select className="input mt-1" required value={rule.action_value} onChange={set('action_value')}><option value="">Choose</option>{choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> : <input className="input mt-1" required maxLength={rule.action === 'comment' ? 500 : 200} value={rule.action_value} onChange={set('action_value')} />}</label>
        <div className="flex justify-end gap-2"><Button kind="quiet" onClick={onClose}>Cancel</Button><Button type="submit">Create automation</Button></div>
      </form>
    </Modal>
  );
}

function Csv({ project }) {
  const { run, show } = useFeedback();
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const base = `/projects/${project.project_id}`;
  const choose = async (e) => { const [f] = e.target.files; e.target.value = ''; if (!f) return; const csv = await f.text(); await run(async () => setFile({ csv, name: f.name, ...(await api.post(`${base}/import`, { csv, confirm: false })) })); };
  const save = () => run(async () => { const { created } = await api.post(`${base}/import`, { csv: file.csv, confirm: true }); setFile(null); show(`${plural(created, 'task')} created.`); emit('tasks'); });
  return (
    <Card title="Import and export"><p className="text-muted">Bring tasks in from Excel or Google Sheets. Save the sheet as CSV first. Only the Title column is needed.</p><p className="mt-1 text-sm text-muted">Columns: Title, Description, Priority, Assigned to, Start date, Due date, Estimated hours, Skills, Labels. Dates look like 2026-12-31.</p>
      <div className="mt-4 flex flex-wrap gap-2"><input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-hidden="true" tabIndex={-1} onChange={choose} /><Button kind="outline" onClick={() => input.current.click()}>Import tasks</Button><Button kind="outline" onClick={() => run(() => download(`${base}/export.csv`))}>Export tasks</Button></div>
      {file && <Modal title={`Import ${file.name}`} onClose={() => setFile(null)} wide>{file.problems.length > 0 ? <div className="mb-4 rounded-md bg-danger-tint px-4 py-3 text-danger"><p className="font-medium">Fix these lines in the file, then import it again.</p><ul className="mt-1 list-disc pl-5">{file.problems.slice(0, 15).map((p) => <li key={p.line}>Line {p.line}: {p.text}</li>)}</ul></div> : <p className="mb-4">{plural(file.total, 'task')} found. Nothing is saved yet.</p>}
        <Table columns={['Title', 'People', 'Priority', 'Due']}>{file.preview.map((r, i) => <tr key={i}><td className="table-cell font-medium">{r.task_title}</td><td className="table-cell">{r.people || 'Nobody'}</td><td className="table-cell">{r.priority || '-'}</td><td className="table-cell whitespace-nowrap">{formatDay(r.due_date)}</td></tr>)}</Table>
        <div className="mt-5 flex justify-end gap-2"><Button kind="quiet" onClick={() => setFile(null)}>Cancel</Button><Button disabled={file.problems.length > 0 || !file.total} onClick={save}>Create {plural(file.total, 'task')}</Button></div></Modal>}
    </Card>
  );
}

export default function Settings({ project, canManage, reload }) {
  const { can } = useAuth();
  const { run, confirm, show } = useFeedback();
  const base = `/projects/${project.project_id}`;
  const query = useApi(`${base}/settings`);
  const [dialog, setDialog] = useState(null);
  const [secret, setSecret] = useState(null);
  const close = () => setDialog(null);
  const act = (action, success) => run(action, success).then(query.reload);
  const post = (path) => async (d) => { await api.post(`${base}/${path}`, d); close(); query.reload(); };
  const remove = (path, id, title, text) => async () => { if (await confirm({ title, text, action: 'Delete' })) act(() => api.delete(`${base}/${path}/${id}`)); };
  const limits = TASK_STATUSES.slice(0, 3).map((s) => ({ name: s.replace(' ', '_'), label: s, type: 'number', min: 0, hint: s === 'Pending' ? 'Leave a box empty for no limit.' : undefined }));
  return (
    <Loaded query={query}>{(s) => (
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Labels" action={<Button small onClick={() => setDialog('label')}>Add label</Button>}>{s.labels.length ? <ul className="space-y-1.5">{s.labels.map((l) => <li key={l.label_id} className="flex items-center justify-between"><LabelChip label={l} /><Button small kind="quiet" onClick={remove('labels', l.label_id, `Delete the label ${l.name}?`, 'It is removed from every task.')}>Delete</Button></li>)}</ul> : <p className="text-muted">Labels group tasks across sprints and milestones.</p>}</Card>
        <Card title="Extra fields" action={<Button small onClick={() => setDialog('field')}>Add field</Button>}>{s.fields.length ? <ul className="space-y-1.5">{s.fields.map((f) => <li key={f.field_id} className="flex items-center justify-between gap-3"><span>{f.name} <span className="text-sm text-muted">{f.field_type}{f.options && `: ${f.options.join(', ')}`}</span></span><Button small kind="quiet" onClick={remove('fields', f.field_id, `Delete the field ${f.name}?`, 'Its values are deleted from every task.')}>Delete</Button></li>)}</ul> : <p className="text-muted">Add your own details to tasks, such as a severity or a ticket number.</p>}</Card>
        <Card title="Board limits"><p className="mb-3 text-muted">Limit how many tasks can be in a column, so work gets finished before new work starts.</p><Form submitLabel="Save limits" fields={limits} values={Object.fromEntries(TASK_STATUSES.map((x) => [x.replace(' ', '_'), s.wip_limits[x]]))} onSubmit={async (d) => { await api.put(`${base}/wip-limits`, { limits: Object.fromEntries(Object.entries(d).map(([k, v]) => [k.replace('_', ' '), v])) }); show('Limits saved.'); reload(); }} /></Card>
        <Card title="Automations" action={<Button small onClick={() => setDialog('automation')}>Add automation</Button>}>{s.automations.length ? <ul className="space-y-3">{s.automations.map((a) => <li key={a.automation_id} className="flex items-start justify-between gap-3"><label className="flex items-start gap-2"><input type="checkbox" className="check" aria-label={`${a.name} is on`} checked={a.is_active} onChange={(e) => act(() => api.patch(`${base}/automations/${a.automation_id}`, { is_active: e.target.checked }))} /><span><span className="font-medium">{a.name}</span><span className="block text-sm text-muted">{EVENTS[a.trigger_event]}{a.condition_priority && ` (${a.condition_priority} priority)`}: {ACTIONS[a.action].toLowerCase()}. Ran {plural(a.run_count, 'time')}.</span></span></label><Button small kind="quiet" onClick={remove('automations', a.automation_id, `Delete ${a.name}?`, 'This cannot be undone.')}>Delete</Button></li>)}</ul> : <p className="text-muted">Let the project do routine steps, such as labelling critical tasks.</p>}</Card>
        {canManage && <Card title="Slack, Teams and Discord" action={<Button small onClick={() => setDialog('webhook')}>Add connection</Button>}>{s.webhooks.length ? <ul className="space-y-3">{s.webhooks.map((w) => <li key={w.webhook_id}><div className="flex items-start justify-between gap-3"><label className="flex items-start gap-2"><input type="checkbox" className="check" aria-label={`${w.name} is on`} checked={w.is_active} onChange={(e) => act(() => api.patch(`${base}/webhooks/${w.webhook_id}`, { is_active: e.target.checked }))} /><span><span className="font-medium">{w.name}</span> <Badge>{w.format}</Badge><span className="block text-sm text-muted">{w.host}. {w.events.map((e) => EVENTS[e]).join(', ')}.</span>{w.last_result && <span className={`block text-sm ${w.last_result.startsWith('Failed') ? 'text-danger' : 'text-muted'}`}>{w.last_result}, {formatDateTime(w.last_sent_at)}</span>}</span></label><span className="flex"><Button small kind="quiet" onClick={() => run(async () => { const { result } = await api.post(`${base}/webhooks/${w.webhook_id}/test`); show(result, result.startsWith('Failed') ? 'error' : 'success'); query.reload(); })}>Test</Button><Button small kind="quiet" onClick={remove('webhooks', w.webhook_id, `Delete ${w.name}?`, 'Messages stop at once.')}>Delete</Button></span></div></li>)}</ul> : <p className="text-muted">Post task news to a channel. Create an incoming webhook in the other app, and paste its address here.</p>}</Card>}
        {canManage && <Card title="GitHub"><p className="text-muted">Write a task number in a commit message, such as “T-12”, to link the commit. “Fixes T-12” also sends the task for review.</p>{!secret && <Button className="mt-4" kind="outline" onClick={async () => { if (s.github_ready && !await confirm({ title: 'Make a new secret?', text: 'The old one stops working at once.', action: 'Make a new secret' })) return; run(async () => { setSecret(await api.post(`${base}/github`)); query.reload(); }); }}>{s.github_ready ? 'Make a new secret' : 'Connect a repository'}</Button>}
          {secret && <div><p className="mt-4">In GitHub, open the repository, then Settings, Webhooks, Add webhook. Choose the content type application/json and the push event.</p><CopyBox label="Payload URL" value={serverAddress(secret.path)} /><CopyBox label="Secret, shown only now" value={secret.secret} /></div>}</Card>}
        <Csv project={project} />
        {canManage && can('projects.create') && <Card title="Template"><p className="mb-4 text-muted">Save the tasks, subtasks, milestones and their order for the next project. People, budget and comments are left out.</p><Button kind="outline" onClick={() => setDialog('template')}>Save as template</Button></Card>}

        {dialog === 'label' && <FormDialog title="New label" submitLabel="Add label" onClose={close} values={{ color: COLORS[0][0] }} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'color', label: 'Color', type: 'select', options: COLORS.map(([value, label]) => ({ value, label })) }]} onSubmit={post('labels')} />}
        {dialog === 'field' && <FormDialog title="New field" submitLabel="Add field" onClose={close} values={{ field_type: 'Text' }} fields={[{ name: 'name', label: 'Name', required: true }, { name: 'field_type', label: 'Type', type: 'select', options: ['Text', 'Number', 'Date', 'Choice'] }, { name: 'options', label: 'Choices', optional: true, wide: true, hint: 'Only for the type Choice. Separate them with commas.' }]} onSubmit={({ options, ...d }) => post('fields')({ ...d, options: options ? options.split(',').map((o) => o.trim()).filter(Boolean) : null })} />}
        {dialog === 'automation' && <AutomationDialog project={project} labels={s.labels} onClose={close} onSave={post('automations')} />}
        {dialog === 'webhook' && <WebhookDialog onClose={close} onSave={async (d) => { const made = await api.post(`${base}/webhooks`, d); query.reload(); if (d.format === 'JSON') setDialog({ webhook: made.secret }); else close(); }} />}
        {dialog?.webhook && <Modal title="Connection added" onClose={close}><p>Each message is signed, so your program can check that it comes from here. The header X-Signature-256 holds an HMAC-SHA256 of the body.</p><CopyBox label="Signing secret, shown only now" value={dialog.webhook} /></Modal>}
        {dialog === 'template' && <FormDialog title="Save as template" submitLabel="Save template" onClose={close} values={{ name: project.project_name }} fields={[{ name: 'name', label: 'Template name', required: true, wide: true }]} onSubmit={async (d) => { await api.post(`${base}/template`, d); close(); show('Template saved. Use it on the Projects page.'); }} />}
      </div>)}</Loaded>
  );
}
function WebhookDialog({ onClose, onSave }) {
  return <FormDialog title="New connection" submitLabel="Add connection" onClose={onClose} values={{ format: 'Slack', task_created: true, task_completed: true, task_overdue: true }} onSubmit={(d) => onSave({ name: d.name, url: d.url, format: d.format, events: Object.keys(EVENTS).filter((e) => d[e.replace('.', '_')]) })}
    fields={[{ name: 'name', label: 'Name', required: true }, { name: 'format', label: 'App', type: 'select', options: ['Slack', 'Teams', 'Discord', { value: 'JSON', label: 'Other (JSON)' }] }, { name: 'url', label: 'Webhook address', required: true, requiredMessage: 'Paste the address.', wide: true, hint: 'Starts with https://. It is stored encrypted.' }, ...Object.entries(EVENTS).map(([e, label]) => ({ name: e.replace('.', '_'), label, type: 'checkbox' }))]} />;
}
