import { Link } from 'react-router-dom';
import { useShutdownConfig } from '../hooks/useShutdownConfig';
import { describeAction, describeTrigger, findProblem, planOutage, spreadLabels } from '../lib/outagePlan';
import type { Tone } from '../lib/tone';
import { formatMinutes, type Ups, type UpsSnapshot } from '../lib/ups';
import { ChargeBar } from './ChargeBar';
import { LoadError } from './Notice';

/** Share of the bar that each label takes */
const LABEL_WIDTH = 16;

interface Mark {
  key: string;
  /** Null when it has no known place in the bar */
  percent: number | null;
  time: string;
  text: string;
  detail: string;
  color?: string;
}

interface OutageTimelineProps {
  ups: Ups;
  snapshot: UpsSnapshot | null;
  onBattery: boolean;
  charge: number | null;
  /** Minutes of battery left */
  runtime: number | null;
  /** Minutes already on battery */
  elapsed: number;
  tone: Tone;
}

function MarkText({ mark: { time, text, detail, color = '' } }: { mark: Mark }) {
  return (
    <>
      <p className={`figures text-lg font-semibold max-lg:w-28 max-lg:shrink-0 ${color}`}>{time}</p>
      <div><p className="lg:line-clamp-2">{text}</p><p className="text-muted-foreground">{detail}</p></div>
    </>
  );
}

/** The battery bar with what Mira will do as it drains, and when. */
export function OutageTimeline({ ups, snapshot, onBattery, charge, runtime, elapsed, tone }: OutageTimelineProps) {
  const { config, error, reload } = useShutdownConfig();
  const isLive = snapshot?.connected ?? false;
  const isEnabled = config?.settings.automation_enabled === '1';
  const automations = config?.automations.filter(automation => automation.ups_id === ups.id && automation.enabled) ?? [];
  const problems = automations.map(automation => ({
    automation,
    problem: findProblem(automation, { nodes: config!.nodes, ups, snapshot, inDocker: config!.meta.inDocker, waitSeconds: Number(config!.settings.shutdown_wait_seconds) }),
  }));
  const steps = isLive && isEnabled ? planOutage(automations, { charge, runtime, elapsed }) : [];
  const nextStep = onBattery ? steps.find(step => step.minutes !== 0 && step.isReachable) : undefined;
  const missed = steps.filter(step => !step.isReachable);
  const formatWhen = (minutes: number | null) => {
    if (minutes === null) return 'Sin estimar';
    if (minutes === 0) return onBattery ? 'Ya se cumplió' : 'De inmediato';
    return `${onBattery ? 'En' : 'A los'} ${formatMinutes(minutes)}`;
  };

  const marks: Mark[] = !isLive ? [] : [
    { key: 'now', percent: charge, time: 'Ahora', text: onBattery ? 'Descargando' : 'Con red eléctrica', detail: charge === null ? 'Carga desconocida' : `Batería al ${charge.toFixed(0)} %` },
    ...steps.filter(step => step.isReachable).map(step => ({
      key: String(step.automation.id), percent: step.percent, text: describeAction(step.automation, config!.nodes),
      time: formatWhen(step.minutes), detail: describeTrigger(step.automation),
      color: step === nextStep ? 'text-warning' : step.minutes === 0 && onBattery ? 'text-muted-foreground' : undefined,
    })),
    ...(runtime === null ? [] : [{
      key: 'empty', percent: 0, time: `${onBattery ? 'En' : 'A los'} ${formatMinutes(runtime)}`, text: 'Batería agotada', detail: 'Estimación con el consumo actual',
    }]),
  ];
  const ascending = [...marks].reverse().filter(mark => mark.percent !== null).sort((a, b) => a.percent! - b.percent!);
  // Labels go under the bar only when every step has its place there
  const lefts = ascending.length === marks.length ? spreadLabels(ascending.map(mark => mark.percent!), LABEL_WIDTH) : null;

  const warnings: string[] = [];
  if (config && !isEnabled) warnings.push('Las automatizaciones están desactivadas: Mira no apagará ningún nodo.');
  else if (config && !automations.length) warnings.push('No hay automatizaciones para este UPS: Mira no apagará ningún nodo.');
  else if (config) warnings.push(...problems.flatMap(({ automation, problem }) => (problem ? [`${describeTrigger(automation)}: ${problem}`] : [])));
  if (missed.length) warnings.push(`La batería se agotaría antes de: ${missed.map(step => describeTrigger(step.automation).toLowerCase()).join(', ')}.`);

  return (
    <section aria-labelledby="outage-title">
      <h2 id="outage-title" className="mb-4 text-xl font-semibold">{onBattery && isLive ? 'Qué pasa a continuación' : 'Qué pasaría en un corte'}</h2>
      <ChargeBar charge={isLive ? charge : null} tone={tone} />
      <div aria-hidden className="relative h-4">
        {ascending.map(mark => (
          <span key={mark.key} className={`absolute top-1 h-3 w-0.5 bg-current ${mark.color ?? ''}`} style={{ left: `min(${mark.percent}%, 100% - 2px)` }} />
        ))}
      </div>
      {!isLive && (
        <p className="mt-2 text-lg">
          {snapshot?.isShuttingDown ? 'El apagado que ya empezó continúa, aunque Mira no pueda leer el UPS.' : 'Nada, hasta que vuelva la comunicación. Mira solo inicia un apagado cuando el UPS confirma el corte.'}
        </p>
      )}
      {isLive && (charge === null || runtime === null) && <p className="mt-2 text-lg">Este UPS no informa su {charge === null ? 'carga' : 'autonomía'}, así que algunos momentos no se pueden estimar.</p>}
      {marks.length > 0 && lefts && (
        <ol className="relative hidden h-32 lg:block">
          {marks.map(mark => {
            const index = ascending.indexOf(mark);
            const isAtEnd = mark.percent! > 100 - LABEL_WIDTH && index === ascending.length - 1;
            return (
              <li key={mark.key} className={`absolute ${isAtEnd ? 'text-right' : 'pr-3'}`} style={{ left: `${lefts[index]}%`, width: `${LABEL_WIDTH}%` }}>
                <MarkText mark={mark} />
              </li>
            );
          })}
        </ol>
      )}
      {marks.length > 0 && (
        <ol className={`divide-y border-b ${lefts ? 'lg:hidden' : ''}`}>
          {marks.map(mark => <li key={mark.key} className="flex gap-4 py-3"><MarkText mark={mark} /></li>)}
        </ol>
      )}
      {warnings.length > 0 && (
        <div className="mt-3">
          {warnings.map(warning => <p key={warning} className="text-warning">{warning}</p>)}
          <Link to="/settings/automation" className="inline-block py-2 underline">Revisar el apagado automático</Link>
        </div>
      )}
      {error && <div className="mt-3"><LoadError title="No se pudieron cargar las automatizaciones" error={error} onRetry={reload} /></div>}
    </section>
  );
}
