import { timing } from './config';
import { getNodes, getSetting, setNodeShutdownAt, type SwarmNode } from './db';
import { emitEvent } from './events';
import { errorMessage } from './instrument';
import { execCommand, isReachable } from './ssh';

const MAX_TRIES_PER_NODE = 3;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** What a shutdown already achieved during the current outage, so retries resume instead of restarting. */
export interface SequenceProgress {
  running: boolean;
  /** Nodes that accepted the shutdown command */
  sent: Set<number>;
  /** Nodes confirmed to be down */
  down: Set<number>;
  upsCommandSent: boolean;
}

export function createProgress(): SequenceProgress {
  return { running: false, sent: new Set(), down: new Set(), upsCommandSent: false };
}

interface SequenceContext {
  upsId: number;
  reason: string;
  alert: boolean;
  progress: SequenceProgress;
  /** False once power returns or the automation is disabled */
  isActive: () => boolean;
}

/**
 * Groups enabled nodes into phases: highest order first, equal orders in parallel.
 * The node that powers off the UPS always goes last, alone.
 */
export function planPhases(nodes: SwarmNode[]): { phases: SwarmNode[][]; upsController: SwarmNode | null } {
  const enabled = nodes.filter(node => node.enabled);
  const upsController = [...enabled].sort((a, b) => a.node_order - b.node_order).find(node => node.ups_cmd) ?? null;
  const byOrder = new Map<number, SwarmNode[]>();
  for (const node of enabled) {
    if (node === upsController) continue;
    byOrder.set(node.node_order, [...(byOrder.get(node.node_order) ?? []), node]);
  }
  const phases = [...byOrder.entries()].sort(([a], [b]) => b - a).map(([, group]) => group);
  if (upsController) phases.push([upsController]);
  return { phases, upsController };
}

async function waitUntilDown(node: SwarmNode): Promise<boolean> {
  const maxWaitMs = Number(getSetting('shutdown_wait_seconds', '120')) * 1000;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await sleep(timing.downCheckInterval);
    if (!(await isReachable(node))) return true;
  }
  return false;
}

async function sendShutdown(node: SwarmNode, ctx: SequenceContext): Promise<string | null> {
  let failure = '';
  for (let attempt = 1; attempt <= MAX_TRIES_PER_NODE && ctx.isActive(); attempt++) {
    try {
      await execCommand(node, node.shutdown_cmd, { allowDisconnect: true });
      ctx.progress.sent.add(node.id);
      setNodeShutdownAt(node.id, Date.now());
      return null;
    } catch (err) {
      failure = errorMessage(err);
      if (attempt < MAX_TRIES_PER_NODE) await sleep(timing.nodeRetryPause);
    }
  }
  return failure || 'cancelado';
}

async function shutdownNode(node: SwarmNode, ctx: SequenceContext): Promise<void> {
  const { upsId, alert, progress } = ctx;
  const event = { upsId, alert, subject: node.id, value: node.host };
  if (progress.down.has(node.id)) return;
  if (progress.sent.has(node.id) && !(await isReachable(node))) {
    progress.down.add(node.id);
    return;
  }
  emitEvent({ ...event, type: 'NODE_SHUTDOWN', severity: 'warning', description: `Apagando ${node.name} (${node.host}): ${ctx.reason}` });
  const failure = await sendShutdown(node, ctx);
  if (failure) {
    emitEvent({ ...event, type: 'NODE_SHUTDOWN_SKIPPED', severity: 'critical', description: `No se pudo apagar ${node.name}: ${failure}` });
  } else if (await waitUntilDown(node)) {
    progress.down.add(node.id);
    emitEvent({ ...event, type: 'NODE_SHUTDOWN_CONFIRMED', severity: 'info', description: `${node.name} se apagó` });
  } else {
    emitEvent({ ...event, type: 'NODE_SHUTDOWN_SKIPPED', severity: 'warning', description: `${node.name} recibió la orden, pero sigue encendido` });
  }
}

async function powerOffUps(controller: SwarmNode, others: SwarmNode[], ctx: SequenceContext): Promise<void> {
  const { upsId, alert, progress } = ctx;
  if (progress.upsCommandSent || progress.sent.has(controller.id)) return;
  const stillUp = others.filter(node => !progress.down.has(node.id));
  if (stillUp.length) {
    emitEvent({
      upsId, alert, type: 'AUTOMATION_SKIPPED', severity: 'warning',
      description: `No se apagó el UPS porque siguen encendidos: ${stillUp.map(node => node.name).join(', ')}`,
    });
    return;
  }
  try {
    await execCommand(controller, controller.ups_cmd!);
    progress.upsCommandSent = true;
    emitEvent({ upsId, alert, type: 'UPS_POWEROUT', severity: 'critical', description: `Orden de apagado del UPS enviada desde ${controller.name}` });
  } catch (err) {
    emitEvent({ upsId, alert, type: 'AUTOMATION_FAILED', severity: 'warning', description: `No se pudo apagar el UPS desde ${controller.name}: ${errorMessage(err)}` });
  }
}

/**
 * Shuts down every node of a UPS phase by phase, waiting for each phase to go down.
 * A node that fails does not hold back the rest. Resolves true when all nodes are down.
 */
export async function runShutdownSequence(ctx: SequenceContext): Promise<boolean> {
  const { phases, upsController } = planPhases(getNodes().filter(node => node.ups_id === ctx.upsId));
  const nodes = phases.flat();
  if (!nodes.length) {
    emitEvent({ upsId: ctx.upsId, alert: ctx.alert, type: 'AUTOMATION_SKIPPED', severity: 'warning', description: 'Apagado por fases omitido: no hay nodos habilitados' });
    return true;
  }
  ctx.progress.running = true;
  try {
    for (const phase of phases) {
      if (!ctx.isActive()) return false;
      if (upsController && phase[0] === upsController) {
        await powerOffUps(upsController, nodes.filter(node => node !== upsController), ctx);
      }
      await Promise.all(phase.map(node => shutdownNode(node, ctx)));
    }
    return nodes.every(node => ctx.progress.down.has(node.id));
  } finally {
    ctx.progress.running = false;
  }
}

// ── Simulation ────────────────────────────────────────────────────────────────

const SIMPLE_COMMAND = /^[\w\s./:+=-]+$/;

/** Builds a harmless command that tells whether `command` could run. */
export function buildDryRunCommand(command: string): string {
  const [first, second, ...rest] = command.trim().split(/\s+/);
  if (!SIMPLE_COMMAND.test(command)) return 'true'; // Pipes, quotes, etc.: only check access
  if (first !== 'sudo') return `command -v ${first}`;
  return second && !second.startsWith('-') ? `sudo -n -l ${[second, ...rest].join(' ')}` : 'sudo -n true';
}

/** True when the dry run also proves that the user is allowed to run the command. */
function canProvePermission(node: SwarmNode, command: string): boolean {
  return SIMPLE_COMMAND.test(command) && (node.user === 'root' || /^\s*sudo\s+[^-\s]/.test(command));
}

export interface SimulatedNode {
  id: number;
  name: string;
  host: string;
  commands: string[];
  ok: boolean;
  message: string;
}

/** Walks the shutdown plan checking access and permissions on each node, without shutting anything down. */
export async function simulateSequence(upsId: number): Promise<SimulatedNode[][]> {
  const { phases, upsController } = planPhases(getNodes().filter(node => node.ups_id === upsId));
  return Promise.all(phases.map(phase => Promise.all(phase.map(async node => {
    const commands = node === upsController ? [node.ups_cmd!, node.shutdown_cmd] : [node.shutdown_cmd];
    const result = { id: node.id, name: node.name, host: node.host, commands };
    try {
      for (const command of commands) await execCommand(node, buildDryRunCommand(command));
      const isProven = commands.every(command => canProvePermission(node, command));
      return { ...result, ok: true, message: isProven ? 'Acceso y permisos correctos' : 'Hay acceso, pero no se pudo comprobar el permiso para este comando' };
    } catch (err) {
      return { ...result, ok: false, message: errorMessage(err) };
    }
  }))));
}
