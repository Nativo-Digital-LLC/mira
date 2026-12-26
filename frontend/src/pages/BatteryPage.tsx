import { Card, DataList, Meter, PageHeader, Reading } from '../components/Card';
import { formatNumber, parseNumber, type UpsVariables } from '../lib/ups';

const SELF_TEST_LABELS: Record<string, string> = {
  OK: 'Correcta', NO: 'Sin resultados recientes', BT: 'Falló: batería insuficiente', NG: 'Falló', WN: 'Con advertencias', IP: 'En curso',
};

const formatMeasure = (value: string | undefined, unit: string) => value && `${formatNumber(parseNumber(value))} ${unit}`;

/** Battery health and the limits configured in the UPS daemon. */
export function BatteryPage({ data }: { data: UpsVariables | null }) {
  const charge = parseNumber(data?.BCHARGE);
  const tone = charge !== null && charge < 20 ? 'bad' : charge !== null && charge < 50 ? 'warning' : 'good';
  return (
    <>
      <PageHeader title="Batería" description="Carga, mantenimiento y límites del UPS" />
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Carga">
          <Reading value={formatNumber(charge, 0)} unit="%" tone={charge === null ? 'normal' : tone} />
          <Meter label="Carga" value={charge} tone={tone} />
        </Card>
        <Card title="Autonomía estimada"><Reading value={formatNumber(parseNumber(data?.TIMELEFT))} unit="min" /></Card>
        <Card title="Voltaje">
          <Reading value={formatNumber(parseNumber(data?.BATTV))} unit="V" />
          {data?.NOMBATTV && <p className="mt-2 text-sm text-muted">Nominal: {formatMeasure(data.NOMBATTV, 'V')}</p>}
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Mantenimiento">
          <DataList items={[
            ['Fecha de la batería', data?.BATTDATE],
            ['Última autoprueba', data?.SELFTEST && (SELF_TEST_LABELS[data.SELFTEST] ?? data.SELFTEST)],
            ['Aviso de reemplazo', data?.STATUS && (data.STATUS.includes('REPLACEBATT') ? 'Sí, reemplázala' : 'No')],
          ]} />
        </Card>
        <Card title="Límites de apcupsd en su propio equipo">
          <DataList items={[
            ['Carga mínima (MBATTCHG)', formatMeasure(data?.MBATTCHG, '%')],
            ['Autonomía mínima (MINTIMEL)', formatMeasure(data?.MINTIMEL, 'min')],
            ['Tiempo máximo en batería (MAXTIME)', data?.MAXTIME],
            ['Alarma sonora (ALARMDEL)', data?.ALARMDEL],
          ]} />
        </Card>
      </div>
    </>
  );
}
