import { ChargeBar } from '../components/ChargeBar';
import { DataList, PageHeader, Reading, ReadingRow } from '../components/Reading';
import { getBatteryTone } from '../lib/tone';
import { formatNumber, getProgramName, parseNumber, type Ups, type UpsVariables } from '../lib/ups';

const SELF_TEST_LABELS: Record<string, string> = {
  OK: 'Correcta', NO: 'Sin resultados', BT: 'Falló: batería insuficiente', NG: 'Falló', WN: 'Con advertencias', IP: 'En curso',
};

const formatMeasure = (value: string | undefined, unit: string) => value && `${formatNumber(parseNumber(value))} ${unit}`;

/** Battery health, the limits configured in the UPS daemon and the device details. */
export function BatteryPage({ ups, data }: { ups: Ups | null; data: UpsVariables | null }) {
  const charge = parseNumber(data?.BCHARGE);
  const tone = getBatteryTone(data);
  const isMissing = /\bNOBATT\b/.test(data?.STATUS ?? '');
  const needsReplacement = isMissing || data?.STATUS?.includes('REPLACEBATT');
  const selfTest = data?.SELFTEST;
  return (
    <>
      <PageHeader title="Batería" />
      <ReadingRow>
        <Reading label="Carga" value={formatNumber(charge, 0)} unit="%" tone={tone} />
        <Reading label="Autonomía estimada" value={formatNumber(parseNumber(data?.TIMELEFT))} unit="min" detail="Con el consumo actual" />
        <Reading label="Voltaje" value={formatNumber(parseNumber(data?.BATTV))} unit="V" detail={data?.NOMBATTV && `Nominal ${formatMeasure(data.NOMBATTV, 'V')}`} />
        <Reading label="Aviso de reemplazo" value={!data?.STATUS ? '—' : needsReplacement ? 'Sí' : 'No'} tone={needsReplacement ? 'bad' : 'normal'} detail={isMissing ? 'El UPS no detecta la batería' : needsReplacement && 'Reemplaza la batería'} />
      </ReadingRow>
      <div>
        <ChargeBar charge={charge} tone={tone} />
        <div aria-hidden className="figures relative mt-2 h-6 text-muted-foreground">
          <span>0 %</span><span className="absolute left-[20%]">20 %</span><span className="absolute left-1/2">50 %</span><span className="absolute right-0">100 %</span>
        </div>
      </div>
      <div className="grid gap-x-14 gap-y-10 md:grid-cols-2 xl:grid-cols-3">
        <DataList title="Mantenimiento" items={[
          ['Fecha de la batería', data?.BATTDATE],
          ['Última autoprueba', selfTest && (SELF_TEST_LABELS[selfTest] ?? selfTest)],
        ]} />
        <DataList title={`Límites de ${getProgramName(ups)} en su propio equipo`} items={[
          ['Carga mínima (MBATTCHG)', formatMeasure(data?.MBATTCHG, '%')],
          ['Autonomía mínima (MINTIMEL)', formatMeasure(data?.MINTIMEL, 'min')],
          ['Tiempo máximo en batería (MAXTIME)', data?.MAXTIME],
          ['Alarma sonora (ALARMDEL)', data?.ALARMDEL],
        ]} />
        <DataList title="Equipo" items={[
          ['Modelo', data?.MODEL], ['Número de serie', data?.SERIALNO], ['Firmware', data?.FIRMWARE], ['Controlador', data?.DRIVER],
        ]} />
      </div>
    </>
  );
}
