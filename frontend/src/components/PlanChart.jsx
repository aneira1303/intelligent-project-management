import { useEffect, useRef, useState } from 'react';
import { formatDay, localDay } from '../utils/format';

/** Open hours on each day, compared with an even pace. The days come from finished tasks. */
export default function PlanChart({ plan, height = 300 }) {
  const box = useRef(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState(null);
  useEffect(() => { const seen = new ResizeObserver(([e]) => setW(e.contentRect.width)); seen.observe(box.current); return () => seen.disconnect(); }, []);
  const { history, total, left } = plan;
  const time = (day) => Date.parse(day);
  const start = time(history[0].day);
  const span = time(history.at(-1).day) - start || 1;
  const x = (day) => ((time(day) - start) / span) * w;
  const y = (hours) => 24 + (1 - hours / Math.max(total, 1)) * (height - 54);
  const past = history.filter((p) => p.remaining !== null);
  const path = (list, key) => list.map((p) => `${x(p.day)} ${y(p[key])}`).join('L');
  const now = past.at(-1);
  const nx = x(now.day);
  const move = (e) => { const at = e.clientX - box.current.getBoundingClientRect().left; setHover(history.reduce((best, p) => (Math.abs(x(p.day) - at) < Math.abs(x(best.day) - at) ? p : best))); };
  return (
    <div ref={box} className="relative" onMouseMove={move} onMouseLeave={() => setHover(null)}>
      <svg className="burn" width={w} height={height} role="img" aria-label={`Open hours over time. ${left} of ${total} hours are open today.`}>
        <path className="area" d={`M${x(past[0].day)} ${y(0)}L${path(past, 'remaining')}L${nx} ${y(0)}Z`} /><path className="plan" d={`M${path(history, 'planned')}`} /><path className="base" d={`M0 ${y(0)}H${w}`} /><path className="actual" d={`M${path(past, 'remaining')}`} />
        {hover && <path d={`M${x(hover.day)} 10V${y(0)}`} stroke="var(--quiet)" />}
        <circle cx={nx} cy={y(now.remaining)} r="7" /><text x={nx > w * 0.75 ? nx - 12 : nx + 12} y={y(now.remaining) - 10} textAnchor={nx > w * 0.75 ? 'end' : 'start'} className="now">{left}h open</text>
        <text x={x(history[Math.floor(history.length * 0.3)].day)} y={y(history[Math.floor(history.length * 0.3)].planned) + 24} textAnchor="end">Plan</text>
        <text x="0" y={height - 6}>{formatDay(history[0].day)}</text>{now.day === localDay() && nx > 70 && nx < w - 70 && <text x={nx} y={height - 6} textAnchor="middle">Today</text>}<text x={w} y={height - 6} textAnchor="end">{formatDay(history.at(-1).day)}</text>
      </svg>
      {hover && <div className="pointer-events-none absolute top-0 z-10 rounded-md bg-ink px-3 py-2 text-sm whitespace-nowrap text-panel" style={x(hover.day) > w / 2 ? { right: w - x(hover.day) + 10 } : { left: x(hover.day) + 10 }}><p className="font-semibold">{formatDay(hover.day)}</p>{hover.remaining !== null && <p>{hover.remaining}h open</p>}<p>Plan {hover.planned}h</p></div>}
    </div>
  );
}
