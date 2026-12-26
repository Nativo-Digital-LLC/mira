import { useEffect, useMemo, useState } from 'react';
import { HistoryChart } from '../components/HistoryChart';
import { LoadError } from '../components/Notice';
import { PageHeader } from '../components/Reading';
import { Segmented } from '../components/Segmented';
import type { Resource } from '../hooks/useLiveUps';
import { useNow } from '../hooks/useNow';
import { apiGet, getErrorMessage } from '../lib/api';
import { getChargeTone, TONES } from '../lib/tone';
import { formatNumber, parseNumber, type HistoryEntry, type UpsVariables } from '../lib/ups';

const HOUR_MS = 60 * 60_000;
const RANGES = [
  { value: 1, label: '1 hora' }, { value: 6, label: '6 horas' }, { value: 24, label: '24 horas' },
  { value: 24 * 7, label: '7 días' }, { value: 24 * 30, label: '30 días' }, { value: 24 * 365, label: '1 año' },
];

/** Loads hourly averages for ranges longer than a day. */
function useHourlyHistory(upsId: number | undefined, hours: number, attempt: number) {
  const [result, setResult] = useState<{ hours: number; attempt: number; entries: HistoryEntry[]; error?: string } | null>(null);
  useEffect(() => {
    if (!upsId || hours <= 24) return;
    let isStale = false;
    apiGet<HistoryEntry[]>(`/api/history?ups=${upsId}&hours=${hours}`).then(
      entries => { if (!isStale) setResult({ hours, attempt, entries }); },
      error => { if (!isStale) setResult({ hours, attempt, entries: [], error: getErrorMessage(error) }); },
    );
    return () => { isStale = true; };
  }, [upsId, hours, attempt]);
  return result?.hours === hours && result.attempt === attempt ? result : null;
}

interface HistoryPageProps {
  upsId: number | undefined;
  data: UpsVariables | null;
  /** One-minute entries of the last 24 hours */
  recent: Resource<HistoryEntry>;
  onRetry: () => void;
}

/** Charts of the past readings, from one hour to one year. */
export default function HistoryPage({ upsId, data, recent, onRetry }: HistoryPageProps) {
  const [hours, setHours] = useState(6);
  const now = useNow();
  const [attempt, setAttempt] = useState(0);
  const hourly = useHourlyHistory(upsId, hours, attempt);
  const isRecent = hours <= 24;
  const error = isRecent ? recent.error : hourly?.error;
  const isLoading = !!upsId && !error && !(isRecent ? recent.items : hourly);
  // Stable between readings, so that the charts are not drawn again each time
  const entries = useMemo(
    () => (isRecent ? (recent.items ?? []).filter(entry => entry.timestamp >= now - hours * HOUR_MS) : hourly?.entries ?? []), [hours, isRecent, recent.items, now, hourly],
  );

  const onlineRatio = entries.length
    ? entries.reduce((sum, entry) => sum + (entry.online_ratio ?? Number(/\bONLINE\b/.test(entry.status ?? ''))), 0) / entries.length : null;
  const charges = entries.map(entry => entry.bcharge_min ?? entry.bcharge).filter(value => value !== null);
  const minCharge = charges.length ? Math.min(...charges) : null;

  const low = parseNumber(data?.LOTRANS);
  const high = parseNumber(data?.HITRANS);

  return (
    <>
      <PageHeader title="Historial">
        <Segmented label="Periodo" value={String(hours)} onChange={value => setHours(Number(value))} options={RANGES.map(({ value, label }) => ({ value: String(value), label }))} />
      </PageHeader>
      {error && <LoadError title="No se pudo cargar el historial" error={error} onRetry={isRecent ? onRetry : () => setAttempt(attempt + 1)} />}
      <p className="text-xl" aria-busy={isLoading}>
        {isLoading ? 'Cargando el historial… ' : onlineRatio === null ? !error && 'Aún no hay lecturas en este periodo. ' : <>Hubo red eléctrica en el <strong className="font-semibold">{formatNumber(onlineRatio * 100, 2)} %</strong> de las lecturas guardadas. </>}
        {minCharge !== null && <>La batería no bajó del <strong className={`font-semibold ${TONES[getChargeTone(minCharge)]}`}>{formatNumber(minCharge, 0)} %</strong>. </>}
        <span className="text-muted-foreground">{isRecent ? 'Una lectura por minuto.' : 'Promedios por hora.'}</span>
      </p>
      <div>
        <HistoryChart isLoading={isLoading} title="Voltaje de entrada" entries={entries} field="linev" unit="V" low={low} high={high} />
        {low !== null && high !== null && <p className="mt-2 text-muted-foreground">Las líneas discontinuas son los límites del UPS: {low} y {high} V.</p>}
      </div>
      <HistoryChart isLoading={isLoading} title="Carga de la batería" entries={entries} field="bcharge" unit="%" isPercent />
      <HistoryChart isLoading={isLoading} title="Consumo" entries={entries} field="loadpct" unit="%" isPercent />
      <HistoryChart isLoading={isLoading} title="Autonomía estimada" entries={entries} field="timeleft" unit="min" />
      <HistoryChart isLoading={isLoading} title="Voltaje de la batería" entries={entries} field="battv" unit="V" />
    </>
  );
}
