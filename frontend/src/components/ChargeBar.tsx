import type { Tone } from '../lib/tone';

const SEGMENTS = 50;
const FILLS: Record<Tone, string> = { normal: 'bg-series', good: 'bg-success', warning: 'bg-warning', bad: 'bg-destructive' };

/** Battery charge in segments, from 0 % on the left to 100 % on the right. */
export function ChargeBar({ charge, tone = 'normal' }: { charge: number | null; tone?: Tone }) {
  const lit = charge ? Math.max(1, Math.round((charge / 100) * SEGMENTS)) : 0;
  return (
    <div
      role="meter" aria-label="Carga de la batería" aria-valuemin={0} aria-valuemax={100} aria-valuenow={charge ?? 0}
      aria-valuetext={charge === null ? 'Desconocida' : `${charge.toFixed(0)} %`}
      className="flex h-10 gap-0.5 md:h-14 md:gap-1"
    >
      {Array.from({ length: SEGMENTS }, (_, index) => <div key={index} className={`flex-1 rounded-[1px] ${index < lit ? FILLS[tone] : 'bg-series-off'}`} />)}
    </div>
  );
}
