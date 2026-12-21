import { useRef, useState } from 'react';

/** Text box that suggests names after an @. Enter sends when "onEnter" is given. Shift+Enter adds a line. */
export default function MentionInput({ value, onChange, people = [], onEnter, label, rows = 2, placeholder }) {
  const box = useRef(null);
  const [query, setQuery] = useState(null);
  const [active, setActive] = useState(0);
  const matches = query === null ? [] : people.filter((p) => p.full_name.toLowerCase().includes(query.toLowerCase())).slice(0, 5);

  const change = (event) => {
    onChange(event.target.value);
    const found = event.target.value.slice(0, event.target.selectionStart).match(/(?:^|\s)@([\p{L} ]{0,30})$/u);
    setQuery(found ? found[1] : null);
    setActive(0);
  };
  const choose = (person) => {
    const end = box.current.selectionStart;
    const start = value.lastIndexOf('@', end - 1);
    onChange(`${value.slice(0, start)}@${person.full_name} ${value.slice(end)}`);
    setQuery(null);
    box.current.focus();
  };
  const keyDown = (event) => {
    if (matches.length) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive((a) => (a + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length); return; }
      if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); choose(matches[active]); return; }
      if (event.key === 'Escape') { event.stopPropagation(); setQuery(null); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && onEnter && !event.nativeEvent.isComposing) { event.preventDefault(); onEnter(); }
  };
  return (
    <div className="relative flex-1">
      <textarea ref={box} rows={rows} className="input resize-y" aria-label={label} placeholder={placeholder} value={value} onChange={change} onKeyDown={keyDown} onBlur={() => setTimeout(() => setQuery(null), 150)} />
      {matches.length > 0 && (
        <ul className="absolute bottom-full left-0 z-20 mb-1 w-64 rounded-md border border-line bg-panel py-1 shadow-lg" role="listbox" aria-label="People">
          {matches.map((p, i) => <li key={p.user_id} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); choose(p); }} className={`cursor-pointer px-3 py-1.5 ${i === active ? 'bg-tint' : ''}`}>{p.full_name}</li>)}
        </ul>
      )}
    </div>
  );
}
