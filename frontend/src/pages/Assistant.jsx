import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../services/api';
import useApi from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { Avatar, Icon } from '../components/look';
import MoveCard from '../components/MoveCard';
import { Button, PageTitle } from '../components/ui';

const QUESTIONS = ['What is the current project status?', 'Which tasks are overdue?', 'What are the upcoming deadlines?', 'Which tasks are blocked?'];
const MANAGER_QUESTIONS = ['Who has the highest workload?', 'Which projects have high risk?'];

/** Voice input and spoken answers use the browser itself. Chrome and Edge support both. */
const Recognition = typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition;
function useVoice(onText) {
  const [listening, setListening] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [problem, setProblem] = useState(null);
  const active = useRef(null);
  useEffect(() => () => { active.current?.abort(); window.speechSynthesis?.cancel(); }, []);
  const listen = () => {
    if (listening) { active.current?.stop(); return; }
    const recognition = new Recognition();
    recognition.lang = 'en-IN';
    recognition.onresult = (event) => onText(event.results[0][0].transcript);
    recognition.onerror = (event) => setProblem(event.error === 'not-allowed' ? 'Allow the microphone in your browser first.' : event.error === 'no-speech' ? 'Nothing was heard. Try again.' : 'Voice input does not work right now.');
    recognition.onend = () => setListening(false);
    active.current = recognition;
    setProblem(null);
    setListening(true);
    recognition.start();
  };
  const speak = (text) => { if (!aloud || !window.speechSynthesis) return; window.speechSynthesis.cancel(); window.speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text.replace(/^- /gm, '').slice(0, 1200)), { lang: 'en-IN' })); };
  const toggleAloud = () => { if (aloud) window.speechSynthesis?.cancel(); setAloud(!aloud); };
  return { listening, aloud, problem, listen, speak, toggleAloud, canListen: Boolean(Recognition), canSpeak: typeof window !== 'undefined' && 'speechSynthesis' in window };
}

/** Shows plain text, with lines that start with "- " as a list. */
function Answer({ text }) {
  const blocks = [];
  text.split('\n').forEach((line) => {
    const item = line.match(/^\s*[-*•]\s+(.*)/);
    if (item && Array.isArray(blocks.at(-1))) blocks.at(-1).push(item[1]);
    else if (item) blocks.push([item[1]]);
    else if (line.trim()) blocks.push(line);
  });
  const plain = (s) => s.replaceAll('**', '');
  return <div className="space-y-1.5">{blocks.map((b, i) => (Array.isArray(b) ? <ul key={i} className="list-disc space-y-0.5 pl-5">{b.map((t, j) => <li key={j}>{plain(t)}</li>)}</ul> : <p key={i}>{plain(b)}</p>))}</div>;
}

export default function Assistant() {
  const { can, user } = useAuth();
  const status = useApi('/ai/status');
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const voice = useVoice((heard) => ask(heard));
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages, busy]);
  const ask = async (question) => {
    const content = question.trim();
    if (!content || busy) return;
    const history = [...messages.filter((m) => !m.error), { role: 'user', content }];
    setMessages((all) => [...all, { role: 'user', content }]);
    setText('');
    setBusy(true);
    try {
      const reply = await api.post('/ai/chat', { messages: history.slice(-11).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })) });
      // A question about who is busy also gets a suggestion that can be used at once.
      const team = can('ai.insights') && /workload|overload|busy|balance/i.test(content) ? await api.get('/team').catch(() => null) : null;
      setMessages((all) => [...all, { role: 'assistant', content: reply.answer, source: reply.source, move: team?.move }]);
      voice.speak(reply.answer);
    } catch (error) {
      setMessages((all) => [...all, { role: 'assistant', content: errorMessage(error), error: true }]);
    }
    setBusy(false);
  };
  return (
    <div className="flex h-[calc(100dvh-7.5rem)] flex-col max-sm:h-[calc(100dvh-10rem)]">
      <PageTitle>Assistant</PageTitle>
      {status.data?.running && !status.data.language_model && <p className="mb-3 rounded-md bg-amber-tint px-4 py-2 text-amber">No Groq key is set, so the assistant answers common questions with built-in rules.</p>}
      <div className="card flex min-h-0 flex-1 flex-col gap-3.5 p-5">
        <div className="flex flex-1 flex-col gap-4.5 overflow-y-auto" aria-live="polite">
          <div className="msg"><span className="bot"><Icon name="assistant" /></span><div><p>Ask about projects, tasks and deadlines. I only know what you are allowed to see.</p></div></div>
          {messages.map((m, i) => (m.role === 'user' ? <div key={i} className="msg me"><Avatar name={user.full_name} size={36} /><div><p className="break-words whitespace-pre-wrap">{m.content}</p></div></div>
            : <div key={i} className="msg"><span className="bot"><Icon name="assistant" /></span><div className={`min-w-0 ${m.error ? 'text-danger' : ''}`}><Answer text={m.content} />{m.source === 'rules' && status.data?.language_model && <p className="mt-1 text-sm text-muted">Answered with built-in rules, because Groq was not available.</p>}{m.move && <MoveCard move={m.move} onDone={() => setMessages((all) => all.map((x) => (x === m ? { ...m, move: null } : x)))} />}</div></div>))}
          {busy && <p className="text-muted" role="status">Thinking…</p>}<div ref={end} />
        </div>
        <div className="flex flex-wrap gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto">{[...QUESTIONS, ...(can('ai.insights') ? MANAGER_QUESTIONS : [])].map((q) => <button type="button" key={q} disabled={busy} onClick={() => ask(q)} className="min-h-11 shrink-0 rounded-md bg-canvas px-4 text-[15px] font-medium hover:bg-sunken">{q}</button>)}</div>
        {voice.problem && <p className="text-sm text-danger" role="alert">{voice.problem}</p>}
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); ask(text); }}><input className="input min-w-48 flex-1" aria-label="Your question" placeholder="Ask about your projects" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />{voice.canListen && <Button kind="outline" aria-pressed={voice.listening} onClick={voice.listen}>{voice.listening ? 'Listening…' : 'Speak'}</Button>}{voice.canSpeak && <Button kind="outline" aria-pressed={voice.aloud} onClick={voice.toggleAloud}>{voice.aloud ? 'Read aloud: on' : 'Read aloud: off'}</Button>}<Button type="submit" disabled={busy || !text.trim()}>Ask</Button></form>
      </div>
    </div>
  );
}
