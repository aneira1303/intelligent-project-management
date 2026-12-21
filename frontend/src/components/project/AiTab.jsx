/** AI insights for one project: forecast, risk, advice, resource suggestions, summary and report. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { emit } from '../../services/live';
import useApi from '../../hooks/useApi';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { useOpenTask } from '../TaskDrawer';
import FormDialog from '../FormDialog';
import { riskFields } from './Planning';
import { Badge, Button, Card, Empty, Loaded, RiskBadge, SourceNote } from '../ui';
import { formatDate, formatDay, plural, timeAgo } from '../../utils/format';

export const SyntheticNote = () => {
  const { data } = useApi('/ai/status');
  if (data?.running === false) return <p className="mb-4 rounded-md bg-danger-tint px-4 py-3 text-danger">The AI service is not running. Start it to use these features.</p>;
  return data?.synthetic_data ? <p className="mb-4 rounded-md bg-amber-tint px-4 py-3 text-amber">These models were trained on simulated data, so treat the forecasts as a demonstration until you train them on real projects.</p> : null;
};

export function Forecast({ analysis: { deadline: d, risk } }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div><p className="text-sm text-muted">Likely finish</p><p className="text-2xl font-semibold">{formatDate(d.predicted_finish)}</p>
        <p className={d.delay_days > 0 ? 'font-medium text-danger' : 'text-brand-dark'}>{d.delay_days > 0 ? `${plural(d.delay_days, 'day')} after the planned date` : d.delay_days === 0 ? 'On the planned date' : `${plural(-d.delay_days, 'day')} before the planned date`}</p>
        <p className="mt-1 text-sm text-muted">Most likely between {formatDay(d.earliest_finish)} and {formatDay(d.latest_finish)}. Planned for {formatDay(d.planned_finish)}.</p></div>
      <div><p className="mb-1 text-sm text-muted">Risk level</p><RiskBadge level={risk.level} /><span className="ml-2 text-sm text-muted">{Math.round(risk.probabilities[risk.level] * 100)}% model probability</span>
        <ul className="mt-2 list-disc space-y-0.5 pl-5">{risk.factors.map((f) => <li key={f.text}>{f.text}</li>)}{!risk.factors.length && <li>No single figure stands out.</li>}</ul></div>
    </div>
  );
}

function Resources({ project }) {
  const query = useApi(`/ai/projects/${project.project_id}/resources`);
  const { run } = useFeedback();
  const apply = (m) => run(() => api.put(`/tasks/${m.task_id}`, { assignee_ids: [m.to.user_id] }), `${m.to.full_name} now has this task.`).then((ok) => { if (ok) { query.reload(); emit('tasks'); } });
  return (
    <Card title="Resource suggestions"><Loaded query={query}>{(moves) => (moves.length ? <ul className="divide-y divide-line">{moves.map((m) => <li key={m.task_id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><div><p className="font-medium">Give {m.task_title} to {m.to.full_name}</p><p className="text-sm text-muted">Now with {m.from.join(', ') || 'nobody'}. {m.reasons.join('. ')}.</p></div><Button small kind="outline" onClick={() => apply(m)}>Assign</Button></li>)}</ul> : <p className="text-muted">No changes would improve the balance. Only unassigned tasks and tasks of overloaded people are considered.</p>)}</Loaded></Card>
  );
}

export default function AiTab({ project }) {
  const { can } = useAuth();
  const { run, show } = useFeedback();
  const navigate = useNavigate();
  const openTask = useOpenTask();
  const base = `/ai/projects/${project.project_id}`;
  const query = useApi(`${base}/analysis`);
  const [busy, setBusy] = useState(null);
  const [summary, setSummary] = useState(null);
  const [risk, setRisk] = useState(null);
  const work = (name, action) => async () => { setBusy(name); await run(action); setBusy(null); };
  const analyse = work('analysis', async () => query.setData(await api.post(`${base}/analysis`)));
  return (
    <>
      <SyntheticNote />
      <div className="mb-4 flex flex-wrap gap-2"><Button busy={busy === 'analysis'} onClick={analyse}>{query.data ? 'Update analysis' : 'Analyze this project'}</Button>{can('ai.use') && <Button kind="outline" busy={busy === 'summary'} onClick={work('summary', async () => setSummary(await api.post(`${base}/summary`)))}>Summarize project</Button>}
        {can('ai.use') && can('reports.view') && <Button kind="outline" busy={busy === 'report'} onClick={work('report', async () => { await api.post(`${base}/report`); show('Report saved.'); navigate('/reports?tab=saved'); })}>Write status report</Button>}</div>
      {summary && <Card title="Summary" className="mb-4"><p>{summary.overview}</p><div className="mt-3 grid gap-4 md:grid-cols-3">{[['Highlights', summary.highlights], ['Concerns', summary.concerns], ['Next steps', summary.next_steps]].map(([title, items]) => <div key={title}><h3 className="font-semibold">{title}</h3><ul className="list-disc pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}</div><div className="mt-3"><SourceNote source={summary.source} /></div></Card>}
      <Loaded query={query}>{(a) => (!a ? <div className="card"><Empty>Run an analysis to see the likely finish date, the risk level and advice.</Empty></div> : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card title="Forecast" className="lg:col-span-2" action={<span className="text-sm text-muted">{timeAgo(a.generated_at)}</span>}><Forecast analysis={a} /></Card>
          <Card title="Recommended actions"><ul className="divide-y divide-line">{a.recommendations.map((r) => <li key={r.title} className="py-2.5 first:pt-0"><div className="flex items-start justify-between gap-3"><p className="font-medium">{r.title}</p><Badge tone={{ High: 'bad', Medium: 'warn' }[r.level]}>{r.level}</Badge></div><p className="text-sm text-muted">{r.detail}</p>{r.level !== 'Low' && <button type="button" className="mt-1 text-sm font-medium text-brand-dark underline" onClick={() => setRisk({ title: r.title, description: r.detail, level: r.level, status: 'Open' })}>Add to risk list</button>}</li>)}</ul></Card>
          <Card title="Tasks likely to finish late">{a.tasks_at_risk.length ? <ul className="space-y-2">{a.tasks_at_risk.map((t) => <li key={t.task_id} className="flex items-center justify-between gap-3"><button type="button" className="text-left hover:underline" onClick={() => openTask(t.task_id)}>{t.task_title}<span className="block text-sm text-muted">{t.assignees.join(', ') || 'Nobody assigned'}</span></button><Badge tone={t.delay_chance >= 0.7 ? 'bad' : 'warn'}>{t.overdue ? 'Overdue' : `${Math.round(t.delay_chance * 100)}% chance`}</Badge></li>)}</ul> : <p className="text-muted">No open task has a high chance of delay.</p>}</Card>
          <div className="lg:col-span-2"><Resources project={project} /></div>
        </div>))}</Loaded>
      {risk && <FormDialog title="Add to risk list" fields={riskFields} values={risk} submitLabel="Save risk" onClose={() => setRisk(null)} onSubmit={async (d) => { await api.post(`/projects/${project.project_id}/risks`, { ...d, source: 'AI' }); setRisk(null); show('Added to the risk list.'); }} />}
    </>
  );
}
