/** Charts. Colors are fixed per meaning, so a status looks the same on every page. */
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { formatDay } from '../utils/format';

export const SERIES = { blue: 'var(--chart-blue)', orange: 'var(--chart-orange)', aqua: 'var(--chart-green)', grey: 'var(--chart-grey)', red: 'var(--late)' };
const STATUS = { Pending: SERIES.grey, 'In Progress': SERIES.blue, 'In Review': SERIES.orange, Completed: SERIES.aqua };
const tick = { fill: 'var(--quiet)', fontSize: 13 };
const axis = { tick, tickLine: false, axisLine: { stroke: 'var(--line)' } };
const tooltip = { contentStyle: { borderRadius: 12, background: 'var(--panel)', color: 'var(--ink)', border: '1px solid var(--line)', fontSize: 14 }, itemStyle: { color: 'var(--ink)' }, cursor: { fill: 'var(--ground)' } };
const Frame = ({ height, label, children }) => <div style={{ height }} role="img" aria-label={label}><ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 500, height }}>{children}</ResponsiveContainer></div>;

/** Horizontal bars with one number each. Pass "limit" to mark a threshold. */
export function BarList({ data, unit = '', limit, label, max }) {
  return (
    <Frame height={Math.max(120, data.length * 36 + 40)} label={label}>
      <BarChart data={data} layout="vertical" margin={{ left: 0, right: 48, top: 16 }}>
        <XAxis type="number" hide domain={[0, max || 'auto']} />
        <YAxis type="category" dataKey="name" width={138} {...axis} axisLine={false} />
        <Tooltip {...tooltip} formatter={(value) => [`${value}${unit}`, label]} />
        <Bar dataKey="value" barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.name} fill={limit && d.value > limit ? SERIES.red : SERIES.blue} />)}
          <LabelList dataKey="value" position="right" formatter={(v) => `${v}${unit}`} fill="var(--ink)" fontSize={13} />
        </Bar>
        {limit && <ReferenceLine x={limit} stroke="var(--quiet)" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: `Limit ${limit}${unit}`, position: 'top', fill: 'var(--quiet)', fontSize: 12 }} />}
      </BarChart>
    </Frame>
  );
}
export function TaskStack({ data }) {
  return (
    <Frame height={Math.max(160, data.length * 36 + 70)} label="Tasks per person by status">
      <BarChart data={data} layout="vertical" margin={{ right: 16 }}>
        <CartesianGrid horizontal={false} stroke="var(--line)" />
        <XAxis type="number" allowDecimals={false} {...axis} />
        <YAxis type="category" dataKey="name" width={138} {...axis} axisLine={false} />
        <Tooltip {...tooltip} />
        <Legend formatter={(v) => <span style={{ color: 'var(--quiet)' }}>{v}</span>} iconType="square" iconSize={10} itemSorter={null} />
        {Object.entries(STATUS).map(([name, color]) => <Bar key={name} dataKey={name} stackId="a" fill={color} stroke="var(--panel)" strokeWidth={2} barSize={18} isAnimationActive={false} />)}
      </BarChart>
    </Frame>
  );
}
export function Burndown({ data, name = 'Open tasks' }) {
  return (
    <Frame height={260} label={`${name} over time compared with an even pace`}>
      <ComposedChart data={data} margin={{ right: 12, left: -18, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="day" tickFormatter={formatDay} minTickGap={36} {...axis} />
        <YAxis allowDecimals={false} {...axis} axisLine={false} />
        <Tooltip {...tooltip} labelFormatter={formatDay} />
        <Legend formatter={(v) => <span style={{ color: 'var(--quiet)' }}>{v}</span>} iconType="plainline" itemSorter={null} />
        <Area name={name} dataKey="remaining" stroke={SERIES.blue} strokeWidth={2} fill={SERIES.blue} fillOpacity={0.1} isAnimationActive={false} />
        <Line name="Even pace" dataKey="planned" stroke="var(--quiet)" strokeWidth={1.5} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </Frame>
  );
}
/** Share of simulated runs that finish on each day. Days after the planned end are red. */
export function FinishChart({ data, endDate }) {
  return (
    <Frame height={220} label="Chance of finishing on each day">
      <BarChart data={data} margin={{ left: -18, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="day" tickFormatter={formatDay} minTickGap={24} {...axis} /><YAxis unit="%" {...axis} axisLine={false} />
        <Tooltip {...tooltip} labelFormatter={formatDay} formatter={(v) => [`${v}%`, 'Chance']} />
        <Bar dataKey="share" maxBarSize={26} radius={[4, 4, 0, 0]} isAnimationActive={false}>{data.map((d) => <Cell key={d.day} fill={endDate && d.day > endDate ? SERIES.red : SERIES.blue} />)}</Bar>
      </BarChart>
    </Frame>
  );
}
export function Columns({ data, label, unit = '' }) {
  return (
    <Frame height={200} label={label}>
      <BarChart data={data} margin={{ left: -22, top: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="name" minTickGap={16} {...axis} /><YAxis {...axis} axisLine={false} />
        <Tooltip {...tooltip} formatter={(v) => [`${v}${unit}`, label]} />
        <Bar dataKey="value" fill={SERIES.blue} maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </Frame>
  );
}
export function BudgetBars({ lines }) {
  return (
    <Frame height={lines.length * 58 + 60} label="Allocated and spent amount per category">
      <BarChart data={lines} layout="vertical" barGap={2} margin={{ right: 16 }}>
        <CartesianGrid horizontal={false} stroke="var(--line)" />
        <XAxis type="number" tickFormatter={(v) => (v >= 100000 ? `${v / 100000}L` : v.toLocaleString('en-IN'))} {...axis} />
        <YAxis type="category" dataKey="category" width={120} {...axis} axisLine={false} />
        <Tooltip {...tooltip} formatter={(v) => `₹${v.toLocaleString('en-IN')}`} />
        <Legend formatter={(v) => <span style={{ color: 'var(--quiet)' }}>{v}</span>} iconType="square" iconSize={10} itemSorter={null} />
        <Bar name="Allocated" dataKey="allocated_amount" fill={SERIES.blue} barSize={14} radius={[0, 4, 4, 0]} isAnimationActive={false} />
        <Bar name="Spent" dataKey="spent_amount" fill={SERIES.orange} barSize={14} radius={[0, 4, 4, 0]} isAnimationActive={false} />
      </BarChart>
    </Frame>
  );
}
