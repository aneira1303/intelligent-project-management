import { api } from '../services/api';
import { emit } from '../services/live';
import { useFeedback } from '../context/FeedbackContext';
import { Avatar, Icon } from './look';
import { Button } from './ui';

const first = (name) => name.split(' ')[0];
/** Suggests giving one task of an overloaded person to a colleague with the right skills and free hours. */
export default function MoveCard({ move, onDone }) {
  const { run } = useFeedback();
  const { task, from, to } = move;
  const give = async () => {
    const send = (person) => api.put(`/tasks/${task.task_id}`, { assignee_ids: [person.user_id] });
    const after = () => { emit('tasks'); onDone?.(); };
    if (await run(() => send(to), `${task.task_title} moved to ${to.full_name}.`, async () => { await send(from); after(); })) after();
  };
  return (
    <div className="move"><div><Avatar name={from.full_name} size={48} /><Icon name="next" /><Avatar name={to.full_name} size={48} /></div>
      <p><b>Give “{task.task_title}” to {first(to.full_name)}</b>In the next two weeks, {first(from.full_name)} has {from.over}h too much work. {first(to.full_name)} has {to.spare}h free, and the task takes {task.hours}h.</p><Button onClick={give}>Reassign task</Button></div>
  );
}
