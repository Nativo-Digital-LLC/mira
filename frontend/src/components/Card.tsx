import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description: string;
}

/** Title block shared by every page. */
export function PageHeader({ title, description }: PageHeaderProps) {
  return (
    <header className="border-b border-surface-container-highest pb-4">
      <h1 className="font-headline text-2xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted">{description}</p>
    </header>
  );
}

interface CardProps {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Titled surface that groups related content. */
export function Card({ title, extra, children, className = '' }: CardProps) {
  return (
    <section className={`min-w-0 rounded border border-surface-container-highest bg-surface-container-low p-5 ${className}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-muted">{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  );
}

interface ReadingProps {
  value: string;
  unit?: string;
  tone?: 'normal' | 'good' | 'warning' | 'bad';
}

const TONES = { normal: 'text-on-surface', good: 'text-primary', warning: 'text-tertiary', bad: 'text-error' };

/** A large number with its unit. The unit is hidden when there is no value. */
export function Reading({ value, unit, tone = 'normal' }: ReadingProps) {
  return (
    <p className={`font-headline text-4xl font-semibold tabular-nums ${TONES[tone]}`}>
      {value}{unit && value !== '—' && <span className="ml-1 text-lg font-normal text-muted">{unit}</span>}
    </p>
  );
}

interface MeterProps {
  label: string;
  value: number | null;
  min?: number;
  max?: number;
  tone?: 'good' | 'warning' | 'bad';
}

const METER_TONES = { good: 'bg-primary', warning: 'bg-tertiary', bad: 'bg-error' };

/** Horizontal bar for a value within a range. Empty when the value is unknown. */
export function Meter({ label, value, min = 0, max = 100, tone = 'good' }: MeterProps) {
  const percent = value === null || max <= min ? 0 : Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return (
    <div
      role="meter" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value ?? min}
      aria-valuetext={value === null ? 'Sin datos' : undefined}
      className="mt-4 h-1.5 overflow-hidden rounded-sm bg-surface-container-highest"
    >
      <div className={`h-full ${METER_TONES[tone]}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Label and value pairs. Missing values show a dash. */
export function DataList({ items }: { items: [label: string, value: string | undefined][] }) {
  return (
    <dl className="divide-y divide-surface-container-highest">
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm">
          <dt className="text-muted">{label}</dt>
          <dd className="break-words text-right font-medium">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
