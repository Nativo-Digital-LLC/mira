import type { Automation, SwarmNode } from '../pages/settings/types.ts';
import { formatMinutes, parseNumber, type Ups, type UpsSnapshot } from './ups.ts';

/** Groups enabled nodes as the server does: highest order first, equal orders together, then the one that powers off the UPS, and the one running Mira last. */
export function planPhases(nodes: SwarmNode[]): SwarmNode[][] {
  const enabled = nodes.filter(node => node.enabled).sort((a, b) => b.node_order - a.node_order);
  const upsController = [...enabled].sort((a, b) => a.node_order - b.node_order).find(node => node.ups_cmd);
  const miraHost = enabled.find(node => node.runs_mira);
  const phases: SwarmNode[][] = [];
  for (const node of enabled) {
    if (node === upsController || node === miraHost) continue;
    const last = phases.at(-1);
    if (last?.[0].node_order === node.node_order) last.push(node);
    else phases.push([node]);
  }
  if (upsController) phases.push([upsController]);
  if (miraHost && miraHost !== upsController) phases.push([miraHost]);
  return phases;
}

const getUpsNodes = (automation: Automation, nodes: SwarmNode[]) => nodes.filter(node => node.ups_id === automation.ups_id);

export function describeTrigger({ trigger_type, trigger_value }: Automation): string {
  switch (trigger_type) {
    case 'time_since_outage': return `Tras ${trigger_value} min sin luz`;
    case 'battery_percentage': return `Batería al ${trigger_value} %`;
    case 'battery_time_remaining': return `Quedan ${trigger_value} min`;
  }
}

export function describeAction(automation: Automation, nodes: SwarmNode[]): string {
  if (automation.action === 'shutdown_sequence') {
    const targets = planPhases(getUpsNodes(automation, nodes)).flat();
    if (!targets.length) return 'No hay nodos que apagar';
    const text = targets.length === 1 ? `Se apaga ${targets[0].name}` : `Se apagan ${targets.length} nodos por fases`;
    return targets.some(node => node.ups_cmd) ? `${text} y el UPS` : text;
  }
  if (!automation.node_id) return 'Comando en el equipo de Mira';
  return `Comando en ${nodes.find(item => item.id === automation.node_id)?.name ?? 'un nodo eliminado'}`;
}

interface AutomationContext {
  nodes: SwarmNode[];
  ups: Ups | undefined;
  /** Last reading, or null while it is unknown */
  snapshot: UpsSnapshot | null;
  inDocker: boolean;
  /** Longest wait for each phase */
  waitSeconds: number;
}

/** Explains why an enabled automation would not do its job. Null when nothing is known to be wrong. */
export function findProblem(automation: Automation, { nodes, ups, snapshot, inDocker, waitSeconds }: AutomationContext): string | null {
  if (ups && !ups.enabled) return 'No se ejecutará: Mira no vigila este UPS, porque está deshabilitado.';
  const data = snapshot?.connected ? snapshot.data : null;
  const charge = parseNumber(data?.BCHARGE);
  const runtime = parseNumber(data?.TIMELEFT);
  if (data && automation.trigger_type === 'battery_percentage' && charge === null) return 'No se ejecutará nunca: este UPS no informa su carga. Usa minutos sin luz.';
  if (data && automation.trigger_type === 'battery_time_remaining' && runtime === null) return 'No se ejecutará nunca: este UPS no informa su autonomía. Usa minutos sin luz.';
  if (automation.action === 'command') {
    if (!automation.node_id) return inDocker ? 'No se ejecutará: con Mira en Docker hay que elegir un nodo.' : null;
    const node = nodes.find(item => item.id === automation.node_id);
    if (!node?.enabled) return 'Se omitirá: el nodo está deshabilitado.';
    return node.ups_id === automation.ups_id ? null : 'El nodo está conectado a otro UPS: Mira podría encenderlo en pleno corte.';
  }
  const phases = planPhases(getUpsNodes(automation, nodes)).length;
  if (!phases) return 'No apagará nada: este UPS no tiene nodos habilitados.';
  if (charge === null || runtime === null) return null;
  const [step] = planOutage([automation], { charge, runtime, elapsed: 0 });
  const [needed, left] = [(phases * waitSeconds) / 60, runtime - (step.minutes ?? 0)];
  return step.isReachable && needed > left
    ? `Puede faltar batería: apagar ${phases === 1 ? '1 fase' : `${phases} fases`} puede tardar ${formatMinutes(needed)} y quedarían ${formatMinutes(left)}.` : null;
}

export interface OutageStep {
  automation: Automation;
  /** Battery charge at which it starts. Null when it cannot be estimated */
  percent: number | null;
  /** Minutes from now. Zero when its condition is already met, null when it cannot be estimated */
  minutes: number | null;
  /** False when the battery would run out before */
  isReachable: boolean;
}

interface Battery {
  charge: number | null;
  /** Minutes of battery left */
  runtime: number | null;
  /** Minutes already on battery */
  elapsed: number;
}

function estimateMinutes({ trigger_type, trigger_value }: Automation, { charge, runtime, elapsed }: Battery): number | null {
  if (trigger_type === 'time_since_outage') return Math.max(0, trigger_value - elapsed);
  if (trigger_type === 'battery_time_remaining') return runtime === null ? null : Math.max(0, runtime - trigger_value);
  if (charge === null) return null;
  if (charge <= trigger_value) return 0;
  return runtime === null ? null : runtime * (1 - trigger_value / charge);
}

/** True when the UPS does not report what the trigger looks at, so it can never be met. */
const isBlind = ({ trigger_type }: Automation, { charge, runtime }: Battery) =>
  (trigger_type === 'battery_percentage' && charge === null) || (trigger_type === 'battery_time_remaining' && runtime === null);

/** Estimates when each active automation would start, in order, assuming the load stays as it is now. */
export function planOutage(automations: Automation[], battery: Battery): OutageStep[] {
  const { charge, runtime } = battery;
  return automations.filter(automation => automation.enabled && !isBlind(automation, battery)).map(automation => {
    const minutes = estimateMinutes(automation, battery);
    const isReachable = !minutes || runtime === null || minutes < runtime;
    let percent: number | null = null;
    if (charge !== null && minutes === 0) percent = automation.trigger_type === 'battery_percentage' ? Math.min(100, automation.trigger_value) : charge;
    else if (charge !== null && minutes !== null && runtime) percent = Math.max(0, charge * (1 - minutes / runtime));
    return { automation, percent, minutes, isReachable };
  }).sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity) || (b.percent ?? 0) - (a.percent ?? 0));
}

/**
 * Places labels as close as possible to their marks without overlapping.
 * Takes marks in ascending order. Returns null when they do not fit.
 */
export function spreadLabels(marks: number[], width: number): number[] | null {
  if (marks.length * width > 100) return null;
  const lefts: number[] = [];
  for (const mark of marks) lefts.push(Math.max(mark, lefts.length ? lefts[lefts.length - 1] + width : 0));
  for (let i = lefts.length - 1, limit = 100 - width; i >= 0; i--, limit -= width) {
    lefts[i] = Math.min(lefts[i], limit);
    limit = lefts[i];
  }
  return lefts;
}
