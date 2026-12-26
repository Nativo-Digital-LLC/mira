import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { RecentEvents } from '../components/EventLog';
import { HistoryChart } from '../components/HistoryChart';
import { OutageTimeline } from '../components/OutageTimeline';
import { LoadError } from '../components/Notice';
import { Reading, ReadingRow } from '../components/Reading';
import type { Resource } from '../hooks/useLiveUps';
import { useNow } from '../hooks/useNow';
import { usePageTitle } from '../hooks/usePageTitle';
import { getBatteryTone, TONES, type Tone } from '../lib/tone';
import { describeStatus, formatMinutes, formatNumber, formatTime, isHealthy, isOnBattery, isStatusCritical, parseNumber, type HistoryEntry, type Ups, type UPSEvent, type UpsSnapshot } from '../lib/ups';

const RECENT_MS = 60 * 60_000;
const RECENT_EVENTS = 4;

interface DashboardProps {
  ups: Ups | null;
  snapshot: UpsSnapshot | null;
  history: Resource<HistoryEntry>;
  events: Resource<UPSEvent>;
  onRetry: () => void;
}

/** Live overview of the selected UPS. */
export default function Dashboard({ ups, snapshot, history, events, onRetry }: DashboardProps) {
  usePageTitle('Resumen');
  const now = useNow();
  const last = snapshot?.data ?? null;
  const isLive = snapshot?.connected ?? false;
  const data = isLive ? last : null;
  const status = data?.STATUS ?? '';
  const onBattery = isOnBattery(data);
  const charge = parseNumber(data?.BCHARGE);
  const runtime = parseNumber(data?.TIMELEFT);
  const load = parseNumber(data?.LOADPCT);
  const nominalPower = parseNumber(data?.NOMPOWER);
  const voltage = parseNumber(data?.LINEV);
  const [low, high] = [parseNumber(data?.LOTRANS), parseNumber(data?.HITRANS)];
  const hasLimits = low !== null && high !== null;
  const recent = useMemo(() => history.items?.filter(entry => entry.timestamp >= now - RECENT_MS) ?? [], [history.items, now]);
  const outageStart = onBattery ? snapshot?.outageStartedAt : null;
  const elapsed = outageStart ? Math.max(0, ((snapshot?.lastSeen ?? now) - outageStart) / 60_000) : 0;

  const statusTone: Tone = isStatusCritical(status) || (snapshot && !isLive) ? 'bad' : onBattery || status.includes('REPLACEBATT') ? 'warning' : isHealthy(data) ? 'good' : 'normal';
  const barTone = getBatteryTone(data);
  const loadTone: Tone = load === null || load < 80 ? 'normal' : load < 90 ? 'warning' : 'bad';
  const [title, ...flags] = describeStatus(snapshot);
  const sentences = [
    flags.length > 0 && `${flags[0][0].toUpperCase()}${flags.join(', ').slice(1)}.`,
    outageStart && `Sin red eléctrica desde las ${formatTime(outageStart)}, hace ${formatMinutes(elapsed)}.`,
    snapshot && !isLive && 'El estado real se desconoce.',
  ].filter(Boolean);
  const lastReading = (key: string, unit: string) => !isLive && last?.[key] ? `Último: ${formatNumber(parseNumber(last[key]))} ${unit}` : undefined;

  return (
    <>
      <section aria-label="Estado" className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <div>
          <p className="text-muted-foreground">{ups?.name}</p>
          <h1 className={`text-4xl font-semibold md:text-5xl ${TONES[statusTone]}`}>{title}</h1>
          <p className="mt-2 text-lg text-muted-foreground">{sentences.join(' ') || last?.MODEL}</p>
        </div>
        {runtime === null ? <p className="text-2xl font-semibold text-muted-foreground">Autonomía desconocida</p> : (
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <span className={`figures text-8xl leading-none font-semibold md:text-9xl ${TONES[onBattery ? barTone : 'normal']}`}>{Math.floor(runtime)}<span className="ml-2 text-4xl">min</span></span>
            <span className="text-lg text-muted-foreground">{onBattery ? 'de autonomía restante' : 'de autonomía si se corta la luz ahora'}</span>
          </p>
        )}
      </section>
      {ups && <OutageTimeline ups={ups} snapshot={snapshot} onBattery={onBattery} charge={charge} runtime={runtime} elapsed={elapsed} tone={barTone} />}
      <ReadingRow>
        <Reading label="Batería" value={formatNumber(charge, 0)} unit="%" tone={barTone} detail={lastReading('BCHARGE', '%')} />
        {load !== null && nominalPower !== null
          ? <Reading label="Consumo" value={((load / 100) * nominalPower).toFixed(0)} unit="W" tone={loadTone} detail={`${load.toFixed(0)} % de ${nominalPower} W`} />
          : <Reading label="Consumo" value={formatNumber(load, 0)} unit="%" tone={loadTone} detail={lastReading('LOADPCT', '%')} />}
        <Reading
          label="Voltaje de entrada" value={formatNumber(voltage)} unit="V" tone={voltage !== null && hasLimits && (voltage < low || voltage > high) ? 'warning' : 'normal'}
          detail={hasLimits ? `Normal entre ${low} y ${high} V` : lastReading('LINEV', 'V')}
        />
        <Reading label="Voltaje de la batería" value={formatNumber(parseNumber(data?.BATTV))} unit="V" detail={data?.NOMBATTV ? `Nominal ${parseNumber(data.NOMBATTV)} V` : lastReading('BATTV', 'V')} />
      </ReadingRow>
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3">
          {history.error && <LoadError title="No se pudo cargar el historial" error={history.error} onRetry={onRetry} />}
          <HistoryChart title="Consumo en la última hora" isLoading={!!ups && !history.items && !history.error} entries={recent} field="loadpct" unit="%" />
        </div>
        <section aria-labelledby="events-title" className="min-w-0 lg:col-span-2">
          <div className="flex items-baseline justify-between"><h2 id="events-title" className="mb-3 text-xl font-semibold">Últimos eventos</h2><Link to="/events" className="py-2 underline">Ver todos</Link></div>
          {events.error && <LoadError title="No se pudieron cargar los eventos" error={events.error} onRetry={onRetry} />}
          {events.items && <RecentEvents events={events.items.slice(0, RECENT_EVENTS)} />}
        </section>
      </div>
    </>
  );
}
