import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { Icon } from './look';

/** Search across projects, tasks, wiki pages, discussions and people. Opens with Ctrl+K or Cmd+K. */
export default function Search() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [results, setResults] = useState(null);
  const [active, setActive] = useState(0);
  const latest = useRef(0);
  const navigate = useNavigate();
  useEffect(() => {
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    const id = ++latest.current;
    if (text.trim().length < 2) { setResults(null); return undefined; }
    const timer = setTimeout(() => api.get('/search', { q: text }).then((found) => { if (id === latest.current) { setResults(found); setActive(0); } }, () => { if (id === latest.current) setResults([]); }), 200);
    return () => clearTimeout(timer);
  }, [text]);
  const close = () => { setOpen(false); setText(''); setResults(null); };
  const go = (item) => { if (item?.link) { navigate(item.link); close(); } };
  const key = (e) => {
    if (!results?.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length); }
    if (e.key === 'Enter') go(results[active]);
  };
  return (
    <>
      <button type="button" aria-label="Search" onClick={() => setOpen(true)} className="flex min-h-11.5 min-w-0 items-center gap-2.5 rounded-md bg-panel px-3 text-muted hover:text-ink xl:w-70 xl:px-3.5"><Icon name="search" /><span className="hidden xl:inline">Search or jump to</span><kbd className="ml-auto hidden rounded-md bg-sunken px-2 py-0.5 font-sans text-[13px] font-medium text-ink xl:inline">Ctrl K</kbd></button>
      <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-label="Search" sx={{ '& .MuiDialog-container': { alignItems: 'flex-start' } }}>
        <input className="m-2.5 min-h-14 rounded-md bg-canvas px-4 text-lg outline-none" role="combobox" aria-expanded={Boolean(results?.length)} aria-controls="search-results" aria-activedescendant={results?.length ? `result-${active}` : undefined} aria-label="Search" placeholder="Search tasks, projects, wiki and people" autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} />
        <ul id="search-results" role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto p-2">
          {results?.map((r, i) => <li key={`${r.kind}-${r.id}`} id={`result-${i}`} role="option" aria-selected={i === active} aria-disabled={!r.link} onMouseMove={() => setActive(i)} onClick={() => go(r)} className={`flex items-baseline gap-3 rounded-md px-3.5 py-2.5 ${r.link ? 'cursor-pointer' : ''} ${i === active ? 'bg-brand text-white' : ''}`}><span className="w-20 shrink-0 text-sm opacity-80">{r.kind}</span><span className="min-w-0"><span className="font-medium">{r.title}</span>{r.note && <span className="block text-sm opacity-80">{r.note}</span>}</span></li>)}
          {results && !results.length && <li className="px-3 py-6 text-center text-muted">Nothing found.</li>}
          {!results && <li className="px-3 py-6 text-center text-muted">Type at least two letters, or a task number such as T-12.</li>}
        </ul>
      </Dialog>
    </>
  );
}
