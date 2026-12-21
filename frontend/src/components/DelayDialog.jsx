import { api } from '../services/api';
import { emit } from '../services/live';
import { useFeedback } from '../context/FeedbackContext';
import { localDay } from '../utils/format';
import FormDialog from './FormDialog';

/** Asks why a task is late. The answer becomes a comment and goes to the leaders by email. */
export default function DelayDialog({ task, onClose }) {
  const { show } = useFeedback();
  const fields = [
    { name: 'reason', label: 'Why is it late?', type: 'textarea', required: true, requiredMessage: 'Explain in a few words.', hint: 'Your manager and team leader get this by email. It is also saved as a comment.' },
    { name: 'new_due_date', label: 'New due date you suggest', type: 'date', optional: true, nullable: true, min: localDay() },
  ];
  return <FormDialog title={`Explain the delay of ${task.task_title}`} fields={fields} values={{}} submitLabel="Send" onClose={onClose}
    onSubmit={async (data) => { await api.post(`/tasks/${task.task_id}/delay`, data); show('Sent to your manager and team leader.'); emit('tasks'); onClose(); }} />;
}

