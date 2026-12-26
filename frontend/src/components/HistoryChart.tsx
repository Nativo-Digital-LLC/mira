import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDateTime, formatNumber, type HistoryEntry } from '../lib/ups';
import { chartColors } from '../theme';

interface HistoryChartProps {
  title: string;
  entries: HistoryEntry[];
  field: 'bcharge' | 'loadpct' | 'linev' | 'battv' | 'timeleft';
  color: string;
  unit: string;
  isPercent?: boolean;
  /** Horizontal guides, drawn only when known and in range */
  limits?: (number | null)[];
}

const DAY_MS = 24 * 60 * 60_000;

/** Line chart of one reading over time, with its average and extremes. */
export function HistoryChart({ title, entries, field, color, unit, isPercent, limits = [] }: HistoryChartProps) {
  const values = entries.map(entry => entry[field]).filter(value => value !== null);
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const span = entries.length ? entries[entries.length - 1].timestamp - entries[0].timestamp : 0;
  const formatTick = (timestamp: number) => new Date(timestamp).toLocaleString('es-DO', span > DAY_MS
    ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit', hour12: false });
  const tick = { fill: chartColors.axis, fontSize: 12 };
  const stats: [string, number | null][] = [
    ['Promedio', average], ['Mínimo', values.length ? Math.min(...values) : null], ['Máximo', values.length ? Math.max(...values) : null],
  ];

  return (
    <section className="min-w-0 rounded border border-surface-container-highest bg-surface-container-low p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-sm font-medium">{title}</h2>
        <p className="flex flex-wrap gap-x-4 text-xs tabular-nums text-muted">
          {stats.map(([label, value]) => <span key={label}>{label} <strong className="font-medium text-on-surface">{formatNumber(value)} {value !== null && unit}</strong></span>)}
        </p>
      </div>
      {values.length < 2 ? (
        <p className="flex h-44 items-center justify-center text-center text-sm text-muted">
          {values.length || !entries.length ? 'Aún no hay suficientes datos para este período.' : 'Este UPS no informa este dato.'}
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={176}>
          <LineChart data={entries} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={chartColors.grid} vertical={false} />
            <XAxis dataKey="timestamp" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={formatTick} tick={tick} tickLine={false} axisLine={false} minTickGap={40} />
            <YAxis width={44} domain={isPercent ? [0, 100] : ['auto', 'auto']} tick={tick} tickLine={false} axisLine={false} tickFormatter={value => String(Math.round(value * 10) / 10)} />
            <Tooltip
              isAnimationActive={false}
              contentStyle={{ background: chartColors.tooltip, border: `1px solid ${chartColors.grid}`, borderRadius: 4 }}
              labelFormatter={label => formatDateTime(Number(label))}
              formatter={value => [`${formatNumber(Number(value))} ${unit}`, title]}
            />
            {limits.map(limit => limit !== null && <ReferenceLine key={limit} y={limit} stroke={chartColors.limit} strokeDasharray="4 3" />)}
            <Line type="monotone" dataKey={field} stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </section>
  );
}
