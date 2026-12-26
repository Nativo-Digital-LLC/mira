import { memo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDateTime, formatNumber, type HistoryEntry } from '../lib/ups';

interface HistoryChartProps {
  title: string;
  entries: HistoryEntry[];
  field: 'bcharge' | 'loadpct' | 'linev' | 'battv' | 'timeleft';
  unit: string;
  isPercent?: boolean;
  isLoading?: boolean;
  /** Limits, drawn as guides when known. Readings outside them stand out */
  low?: number | null;
  high?: number | null;
}

const DAY_MS = 24 * 60 * 60_000;
/** Hourly entries average the hour, and carry its extremes apart */
const EXTREMES = { linev: ['linev_min', 'linev_max'], bcharge: ['bcharge_min', 'bcharge'], loadpct: null, battv: null, timeleft: null } as const;

function getExtremes(entries: HistoryEntry[], field: HistoryChartProps['field']): [number | null, number | null] {
  const read = (key: keyof typeof entries[number]) => entries.map(entry => entry[key] ?? entry[field]).filter(value => typeof value === 'number');
  const [minKey, maxKey] = EXTREMES[field] ?? [field, field];
  const [lows, highs] = [read(minKey), read(maxKey)];
  return lows.length && highs.length ? [Math.min(...lows), Math.max(...highs)] : [null, null];
}

/** Line chart of one reading over time, with its average and extremes. */
export const HistoryChart = memo(function HistoryChart({ title, entries, field, unit, isPercent, isLoading, low = null, high = null }: HistoryChartProps) {
  const values = entries.map(entry => entry[field]).filter(value => value !== null);
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const span = entries.length ? entries[entries.length - 1].timestamp - entries[0].timestamp : 0;
  const formatTick = (timestamp: number) => new Date(timestamp).toLocaleString('es-DO', span > DAY_MS
    ? { day: '2-digit', month: '2-digit', ...(span < 10 * DAY_MS && { hour: '2-digit', minute: '2-digit', hour12: false }) } : { hour: '2-digit', minute: '2-digit', hour12: false });
  const tick = { fill: 'var(--muted-foreground)', fontSize: 14 };
  const getOutOfRange = (entry: HistoryEntry) => {
    const value = entry[field];
    return value !== null && ((low !== null && value < low) || (high !== null && value > high)) ? value : null;
  };
  const [min, max] = getExtremes(entries, field);
  const stats: [string, number | null][] = [['Promedio', average], ['Mínimo', min], ['Máximo', max]];

  return (
    <section className="min-w-0">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="flex flex-wrap figures gap-x-4 text-muted-foreground">
          {stats.map(([label, value]) => <span key={label}>{label} <strong className="font-medium text-foreground">{formatNumber(value)} {value !== null && unit}</strong></span>)}
        </p>
      </div>
      {values.length < 2 ? (
        <p className="flex h-44 items-center justify-center border-y text-center text-muted-foreground">
          {isLoading ? 'Cargando…' : values.length || !entries.length ? 'Aún no hay suficientes datos para este período.' : 'Este UPS no informa este dato.'}
        </p>
      ) : (
        <div role="img" aria-label={`Gráfica de ${title.toLowerCase()}. ${stats.map(([label, value]) => `${label}: ${formatNumber(value)} ${unit}`).join(', ')}`}>
          <ResponsiveContainer width="100%" height={184}>
            <LineChart accessibilityLayer={false} data={entries} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="timestamp" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={formatTick} tick={tick} tickLine={false} axisLine={false} minTickGap={40} />
              <YAxis width={48} domain={isPercent ? [0, 100] : ['auto', 'auto']} tick={tick} tickLine={false} axisLine={false} tickFormatter={value => String(Math.round(value * 10) / 10)} />
              <Tooltip
                isAnimationActive={false}
                contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}
                labelFormatter={label => formatDateTime(Number(label))}
                formatter={value => [`${formatNumber(Number(value))} ${unit}`, title]}
              />
              {[low, high].map(limit => limit !== null && <ReferenceLine key={limit} y={limit} stroke="var(--muted-foreground)" strokeDasharray="5 5" ifOverflow="extendDomain" />)}
              <Line type="linear" dataKey={field} stroke="var(--series)" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="linear" dataKey={getOutOfRange} stroke="var(--warning)" strokeWidth={3} dot={{ r: 1.5, fill: 'var(--warning)' }} activeDot={false} tooltipType="none" isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
});
