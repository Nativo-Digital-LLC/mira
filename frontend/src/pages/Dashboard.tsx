import { Card, DataList, Meter, PageHeader, Reading } from '../components/Card';
import { HistoryChart } from '../components/HistoryChart';
import { useNow } from '../hooks/useNow';
import { formatNumber, formatStatus, isOnBattery, parseNumber, type HistoryEntry, type Ups, type UpsSnapshot } from '../lib/ups';
import { chartColors } from '../theme';

const RECENT_MS = 60 * 60_000;

interface DashboardProps {
  ups: Ups | null;
  snapshot: UpsSnapshot | null;
  history: HistoryEntry[];
}

/** Live overview of the selected UPS. */
export default function Dashboard({ ups, snapshot, history }: DashboardProps) {
  const now = useNow();
  const data = snapshot?.data ?? null;
  const isLive = snapshot?.connected ?? false;
  const onBattery = isOnBattery(data);
  const charge = parseNumber(data?.BCHARGE);
  const load = parseNumber(data?.LOADPCT);
  const nominalPower = parseNumber(data?.NOMPOWER);
  const watts = load !== null && nominalPower !== null ? (load / 100) * nominalPower : null;
  const chargeTone = charge !== null && charge < 20 ? 'bad' : charge !== null && charge < 50 ? 'warning' : 'good';
  const loadTone = load !== null && load >= 90 ? 'bad' : load !== null && load >= 80 ? 'warning' : 'good';
  const recent = history.filter(entry => entry.timestamp >= now - RECENT_MS);

  return (
    <>
      <PageHeader title={ups?.name ?? 'Resumen'} description={data?.MODEL ?? 'Estado en tiempo real'} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card title="Estado">
          <p className={`font-headline text-2xl font-semibold ${!isLive ? 'text-muted' : onBattery ? 'text-error' : 'text-primary'}`}>
            {isLive ? formatStatus(data?.STATUS) : 'Desconocido'}
          </p>
          {data && !isLive && <p className="mt-2 text-sm text-muted">Último: {formatStatus(data.STATUS)}</p>}
        </Card>
        <Card title="Carga de la batería">
          <Reading value={formatNumber(charge, 0)} unit="%" tone={charge === null ? 'normal' : chargeTone} />
          <Meter label="Carga de la batería" value={charge} tone={chargeTone} />
        </Card>
        <Card title="Autonomía estimada">
          <Reading value={formatNumber(parseNumber(data?.TIMELEFT))} unit="min" />
        </Card>
        <Card title="Consumo">
          <Reading value={formatNumber(load)} unit="%" tone={loadTone === 'good' ? 'normal' : loadTone} />
          <Meter label="Consumo" value={load} tone={loadTone} />
          {watts !== null && <p className="mt-2 text-sm text-muted">Unos {watts.toFixed(0)} W de {nominalPower} W</p>}
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <HistoryChart title="Consumo en la última hora" entries={recent} field="loadpct" color={chartColors.load} unit="%" />
        </div>
        <Card title="Equipo">
          <DataList items={[
            ['Voltaje de entrada', data?.LINEV && `${formatNumber(parseNumber(data.LINEV))} V`],
            ['Voltaje de la batería', data?.BATTV && `${formatNumber(parseNumber(data.BATTV))} V`],
            ['Número de serie', data?.SERIALNO], ['Firmware', data?.FIRMWARE], ['Controlador', data?.DRIVER],
          ]} />
        </Card>
      </div>
    </>
  );
}
