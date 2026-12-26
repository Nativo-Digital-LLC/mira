import type { ReactNode } from 'react';
import { usePageTitle } from '../hooks/usePageTitle';
import { TONES, type Tone } from '../lib/tone';

/** Page title, with optional controls on the right. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  usePageTitle(title);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
      <h1 className="text-3xl font-semibold md:text-4xl">{title}</h1>
      {children}
    </div>
  );
}

interface ReadingProps {
  label: string;
  value: string;
  unit?: string;
  detail?: ReactNode;
  tone?: Tone;
}

/** A large number with its label. The unit is hidden when there is no value. */
export function Reading({ label, value, unit, detail, tone = 'normal' }: ReadingProps) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`figures mt-1 text-4xl font-semibold ${value === '—' ? 'text-muted-foreground' : TONES[tone]}`}>
        {value}{unit && value !== '—' && <span className="ml-1 text-xl font-medium">{unit}</span>}
      </dd>
      {detail && <dd className="text-muted-foreground">{detail}</dd>}
    </div>
  );
}

/** Row of readings between two lines. */
export function ReadingRow({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-8 gap-y-6 border-y py-6 lg:grid-cols-4">{children}</dl>;
}

/** Titled list of label and value pairs. Missing values show a dash. */
export function DataList({ title, items }: { title: string; items: [label: string, value: string | undefined][] }) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      <dl className="divide-y border-t">
        {items.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-6 py-2.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="figures break-words text-right font-medium">{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
