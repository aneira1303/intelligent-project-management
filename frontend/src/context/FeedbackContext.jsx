/** Short messages and "are you sure?" questions, available everywhere. */
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Dialog, Snackbar } from '@mui/material';
import { errorMessage } from '../services/api';
import { Icon } from '../components/look';
import { Button } from '../components/ui';

const FeedbackContext = createContext(null);
export const useFeedback = () => useContext(FeedbackContext);

export function FeedbackProvider({ children }) {
  const [message, setMessage] = useState(null);
  const [question, setQuestion] = useState(null);
  const show = useCallback((text, severity = 'success', undo = null) => setMessage({ text, severity, undo, key: Date.now() }), []);
  const confirm = useCallback((options) => new Promise((resolve) => { setQuestion({ ...options, resolve }); }), []);
  /** Runs an action and shows its error, if any. Returns true when it worked. */
  const run = useCallback(async (action, success, undo) => {
    try {
      await action();
      if (success) show(success, 'success', undo);
      return true;
    } catch (error) {
      show(errorMessage(error), 'error');
      return false;
    }
  }, [show]);
  const answer = (value) => { question.resolve(value); setQuestion(null); };
  const value = useMemo(() => ({ show, confirm, run }), [show, confirm, run]);

  return (
    <FeedbackContext value={value}>
      {children}
      <Dialog open={Boolean(question)} onClose={() => answer(false)} maxWidth="xs" fullWidth aria-labelledby="confirm-title">
        {question && (
          <div className="p-6">
            <h2 id="confirm-title" className="text-xl font-bold">{question.title}</h2>
            {question.text && <p className="mt-2 text-muted">{question.text}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button kind="quiet" onClick={() => answer(false)}>Cancel</Button>
              <Button kind="danger" onClick={() => answer(true)}>{question.action}</Button>
            </div>
          </div>
        )}
      </Dialog>
      <Snackbar key={message?.key} open={Boolean(message)} autoHideDuration={message?.severity === 'error' || message?.undo ? 8000 : 4500}
        onClose={(event, reason) => reason !== 'clickaway' && setMessage(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <div role={message?.severity === 'error' ? 'alert' : 'status'} className="flex max-w-[min(36rem,calc(100vw-2rem))] items-center gap-3 rounded-[14px] bg-[#14162b] py-2 pr-2 pl-5 text-white shadow-xl ring-1 ring-white/15">
          {message?.severity === 'error' && <span className="size-2.5 shrink-0 rounded-full bg-[#ff8f70]" aria-hidden="true" />}<span className="min-w-0 py-1.5">{message?.text}</span>
          {message?.undo ? <button type="button" className="min-h-10 shrink-0 rounded-[10px] bg-[#ffcf4d] px-4 font-semibold text-[#14162b]" onClick={() => { const { undo } = message; setMessage(null); run(undo, 'Undone.'); }}>Undo</button>
            : <button type="button" aria-label="Close message" className="grid size-10 shrink-0 place-items-center rounded-[10px] hover:bg-white/15" onClick={() => setMessage(null)}><Icon name="close" size={18} /></button>}
        </div>
      </Snackbar>
    </FeedbackContext>
  );
}
