import { Alert, Segmented } from 'antd';
import { useEffect, useState } from 'react';
import { Card, PageHeader, Reading } from '../components/Card';
import { HistoryChart } from '../components/HistoryChart';
import { useNow } from '../hooks/useNow';
import { apiGet, getErrorMessage } from '../lib/api';
import { formatNumber, parseNumber, type HistoryEntry, type UpsVariables } from '../lib/ups';
import { chartColors } from '../theme';

const HOUR_MS = 60 * 60_000;
const RANGES = [
  { value: 1, label: '1 hora' }, { value: 6, label: '6 horas' }, { value: 24, label: '24 horas' },
  { value: 24 * 7, label: '7 días' }, { value: 24 * 30, label: '30 días' }, { value: 24 * 365, label: '1 año' },
];

/** Loads hourly averages for ranges longer than a day. */
function useHourlyHistory(upsId: number | undefined, hours: number) {
  const [result, setResult] = useState<{ hours: number; entries: HistoryEntry[]; error?: string } | null>(null);
  useEffect(() => {
    if (!upsId || hours <= 24) return;
    let isStale = false;
    apiGet<HistoryEntry[]>(`/api/history?ups=${upsId}&hours=${hours}`).then(
      entries => { if (!isStale) setResult({ hours, entries }); },
      error => { if (!isStale) setResult({ hours, entries: [], error: getErrorMessage(error) }); },
    );
    return () => { isStale = true; };
  }, [upsId, hours]);
  return result?.hours === hours ? result : null;
}

interface HistoryPageProps {
  upsId: number | undefined;
  data: UpsVariables | null;
  /** One-minute entries of the last 24 hours */
  recent: HistoryEntry[];
}

/** Charts of the past readings, from one hour to one year. */
export default function HistoryPage({ upsId, data, recent }: HistoryPageProps) {
  const [hours, setHours] = useState(6);
  const now = useNow();
  const hourly = useHourlyHistory(upsId, hours);
  const entries = hours <= 24 ? recent.filter(entry => entry.timestamp >= now - hours * HOUR_MS) : hourly?.entries ?? [];

  const onlineRatio = entries.length
    ? entries.reduce((sum, entry) => sum + (entry.online_ratio ?? Number(/\bONLINE\b/.test(entry.status ?? ''))), 0) / entries.length : null;
  const charges = entries.map(entry => entry.bcharge_min ?? entry.bcharge).filter(value => value !== null);
  const minCharge = charges.length ? Math.min(...charges) : null;

  return (
    <>
      <PageHeader title="Historial" description={hours <= 24 ? 'Una lectura por minuto' : 'Promedios por hora'} />
      <div className="overflow-x-auto"><Segmented value={hours} onChange={setHours} options={RANGES} /></div>
      {hourly?.error && <Alert type="error" showIcon title="No se pudo cargar el historial" description={hourly.error} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card title="Tiempo con red eléctrica">
          <Reading value={formatNumber(onlineRatio === null ? null : onlineRatio * 100, 2)} unit="%" />
          <p className="mt-2 text-sm text-muted">Solo cuenta las lecturas guardadas</p>
        </Card>
        <Card title="Carga mínima de la batería">
          <Reading value={formatNumber(minCharge, 0)} unit="%" tone={minCharge !== null && minCharge < 20 ? 'bad' : 'normal'} />
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <HistoryChart title="Carga de la batería" entries={entries} field="bcharge" color={chartColors.battery} unit="%" isPercent />
        <HistoryChart title="Autonomía estimada" entries={entries} field="timeleft" color={chartColors.battery} unit="min" />
        <HistoryChart title="Consumo" entries={entries} field="loadpct" color={chartColors.load} unit="%" isPercent />
        <HistoryChart
          title="Voltaje de entrada" entries={entries} field="linev" color={chartColors.line} unit="V"
          limits={[parseNumber(data?.LOTRANS), parseNumber(data?.HITRANS)]}
        />
        <HistoryChart title="Voltaje de la batería" entries={entries} field="battv" color={chartColors.batteryVoltage} unit="V" />
      </div>
    </>
  );
}
