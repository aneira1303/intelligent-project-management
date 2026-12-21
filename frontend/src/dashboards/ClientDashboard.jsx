import { download } from '../services/api';
import { useFeedback } from '../context/FeedbackContext';
import { Card, Empty } from '../components/ui';
import { formatDay } from '../utils/format';
import { Tiles } from './Hero';
import { Grid, MilestoneList } from './shared';

export default function ClientDashboard({ data }) {
  const { run } = useFeedback();
  return (
    <>
      {data.projects.length ? <Tiles projects={data.projects} /> : <div className="card mb-4"><Empty>Your projects appear here when a project manager links them to your account.</Empty></div>}
      <Grid>
        <Card title="Project updates">{data.updates.length ? <ul className="space-y-3">{data.updates.map((u) => <li key={u.announcement_id}><p className="font-medium">{u.title}</p><p>{u.body}</p><p className="text-sm text-muted">{u.project_name}, {formatDay(u.created_at)}</p></li>)}</ul> : <p className="text-muted">No updates yet.</p>}</Card>
        <div className="grid gap-4"><MilestoneList title="Approved milestones" milestones={data.milestones} empty="No milestones are approved yet." />
          <Card title="Documents">{data.documents.length ? <ul className="space-y-1.5">{data.documents.map((d) => <li key={d.attachment_id}><button type="button" className="text-brand-dark underline" onClick={() => run(() => download(`/files/${d.attachment_id}`))}>{d.original_name}</button> <span className="text-sm text-muted">{d.project_name}</span></li>)}</ul> : <p className="text-muted">No shared documents yet.</p>}</Card></div>
      </Grid>
    </>
  );
}
