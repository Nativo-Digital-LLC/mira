import { DataList, PageHeader, Reading, ReadingRow } from '../components/Reading';
import { formatDuration, formatNumber, getProgramName, parseNumber, type Ups, type UpsVariables } from '../lib/ups';

const withUnit = (value: string | undefined, unit: string) => value && `${formatNumber(parseNumber(value))} ${unit}`;

/** Input power quality and transfer history of the UPS. */
export function PowerPage({ ups, data }: { ups: Ups | null; data: UpsVariables | null }) {
  const program = getProgramName(ups);
  const voltage = parseNumber(data?.LINEV);
  const low = parseNumber(data?.LOTRANS);
  const high = parseNumber(data?.HITRANS);
  const hasLimits = low !== null && high !== null && high > low;
  const isOutOfRange = voltage !== null && hasLimits && (voltage < low || voltage > high);
  const position = voltage !== null && hasLimits ? Math.max(0, Math.min(100, ((voltage - low) / (high - low)) * 100)) : null;
  return (
    <>
      <PageHeader title="Energía" />
      <ReadingRow>
        <Reading label="Voltaje de entrada" value={formatNumber(voltage)} unit="V" tone={isOutOfRange ? 'warning' : 'normal'} detail={data?.NOMINV && `Nominal ${withUnit(data.NOMINV, 'V')}`} />
        <Reading label="Frecuencia" value={formatNumber(parseNumber(data?.LINEFREQ))} unit="Hz" />
        <Reading label="Transferencias a batería" value={formatNumber(parseNumber(data?.NUMXFERS), 0)} detail={`Desde que inició ${program}`} />
        <Reading label="Sensibilidad" value={data?.SENSE || '—'} />
      </ReadingRow>
      {position !== null && (
        <section aria-labelledby="range-title">
          <h2 id="range-title" className="mb-4 text-xl font-semibold">Voltaje dentro de los límites del UPS</h2>
          <div
            role="meter" aria-label="Voltaje de entrada" aria-valuemin={low!} aria-valuemax={high!} aria-valuenow={voltage!}
            className="relative h-3 rounded-sm bg-series-off"
          >
            <div className={`absolute -inset-y-1.5 w-1 -translate-x-1/2 rounded-sm ${isOutOfRange ? 'bg-warning' : 'bg-success'}`} style={{ left: `${position}%` }} />
          </div>
          <p className="figures mt-3 flex justify-between text-muted-foreground"><span>Mínimo {low} V</span><span>Máximo {high} V</span></p>
        </section>
      )}
      <DataList title="Transferencias a batería" items={[
        ['Motivo de la última', data?.LASTXFER],
        ['Último regreso de la red', data?.XOFFBATT],
        ['Tiempo en batería ahora', data?.TONBATT && formatDuration(data.TONBATT)],
        ['Tiempo acumulado en batería', data?.CUMONBATT && formatDuration(data.CUMONBATT)],
        [`${program} inició`, data?.STARTTIME],
      ]} />
    </>
  );
}
