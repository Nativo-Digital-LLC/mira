import { Card, DataList, Meter, PageHeader, Reading } from '../components/Card';
import { formatDuration, formatNumber, parseNumber, type UpsVariables } from '../lib/ups';

const withUnit = (value: string | undefined, unit: string) => value && `${formatNumber(parseNumber(value))} ${unit}`;

/** Input power quality and transfer history of the UPS. */
export function PowerPage({ data }: { data: UpsVariables | null }) {
  const voltage = parseNumber(data?.LINEV);
  const low = parseNumber(data?.LOTRANS);
  const high = parseNumber(data?.HITRANS);
  const hasLimits = low !== null && high !== null;
  const isOutOfRange = voltage !== null && hasLimits && (voltage < low || voltage > high);
  return (
    <>
      <PageHeader title="Energía" description="Calidad de la entrada y transferencias a batería" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Voltaje de entrada">
          <Reading value={formatNumber(voltage)} unit="V" tone={isOutOfRange ? 'bad' : 'normal'} />
          {hasLimits && (
            <>
              <Meter label="Voltaje de entrada" value={voltage} min={low} max={high} tone={isOutOfRange ? 'bad' : 'good'} />
              <p className="mt-2 flex justify-between text-sm text-muted"><span>Mínimo {low} V</span><span>Máximo {high} V</span></p>
            </>
          )}
          <div className="mt-4">
            <DataList items={[
              ['Voltaje nominal', withUnit(data?.NOMINV, 'V')],
              ['Frecuencia', withUnit(data?.LINEFREQ, 'Hz')],
              ['Sensibilidad', data?.SENSE],
            ]} />
          </div>
        </Card>
        <Card title="Transferencias a batería">
          <DataList items={[
            ['Desde que inició apcupsd', data?.NUMXFERS],
            ['Motivo de la última', data?.LASTXFER],
            ['Último regreso de la red', data?.XOFFBATT],
            ['Tiempo en batería ahora', data?.TONBATT && formatDuration(data.TONBATT)],
            ['Tiempo acumulado en batería', data?.CUMONBATT && formatDuration(data.CUMONBATT)],
            ['apcupsd inició', data?.STARTTIME],
          ]} />
        </Card>
      </div>
    </>
  );
}
