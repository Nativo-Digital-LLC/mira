import { timing } from './config';
import { getNode, getNodes, getSetting, setNodeShutdownAt, type SwarmNode } from './db';
import { emitEvent } from './events';
import { bestEffort, errorMessage } from './instrument';
import { CommandTimeoutError, execCommand, probeNode } from './ssh';
import { markNodeDown } from './wake';

const MAX_TRIES_PER_NODE = 3;
const SILENT_CHECKS_UNTIL_DOWN = 3;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** What a shutdown already achieved during the current outage, so retries resume instead of restarting. */
export interface SequenceProgress {
  running: boolean;
  /** Nodes that accepted the shutdown command */
  sent: Set<number>;
  /** Nodes confirmed to be down */
  down: Set<number>;
  /** Nodes disabled or deleted by the operator during the outage, by id, with their name */
  spared: Map<number, string>;
  upsCommandSent: boolean;
  /** Avoids repeating the same warning on every retry */
  upsSkipReported: boolean;
}

export function createProgress(): SequenceProgress {
  return { running: false, sent: new Set(), down: new Set(), spared: new Map(), upsCommandSent: false, upsSkipReported: false };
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
 * The node that powers off the UPS goes after them, and the one running Mira always last:
 * once it is off, nobody can finish the job.
 */
export function planPhases(nodes: SwarmNode[]): { phases: SwarmNode[][]; upsController: SwarmNode | null; miraHost: SwarmNode | null } {
  const enabled = nodes.filter(node => node.enabled);
  const upsController = [...enabled].sort((a, b) => a.node_order - b.node_order).find(node => node.ups_cmd) ?? null;
  const miraHost = enabled.find(node => node.runs_mira) ?? null;
  const byOrder = new Map<number, SwarmNode[]>();
  for (const node of enabled) {
    if (node === upsController || node === miraHost) continue;
    byOrder.set(node.node_order, [...(byOrder.get(node.node_order) ?? []), node]);
  }
  const phases = [...byOrder.entries()].sort(([a], [b]) => b - a).map(([, group]) => group);
  if (upsController) phases.push([upsController]);
  if (miraHost && miraHost !== upsController) phases.push([miraHost]);
  return { phases, upsController, miraHost };
}

/**
 * Waits for proof that a node is off: several silent checks in a row, or SSH refused for a long while.
 * A single failed connection proves nothing: SSH stops before databases do, and networks hiccup.
 * With `giveUpIfUp`, returns false as soon as the node accepts connections.
 */
export async function confirmDown(node: SwarmNode, giveUpIfUp = false): Promise<boolean> {
  const deadline = performance.now() + Number(getSetting('shutdown_wait_seconds', '120')) * 1000;
  let silentChecks = 0;
  let refusedSince: number | null = null;
  // A streak of silence that began in time is followed to its end
  while (performance.now() < deadline || silentChecks > 0) {
    await sleep(timing.downCheckInterval);
    const state = await probeNode(node);
    silentChecks = state === 'silent' ? silentChecks + 1 : 0;
    refusedSince = state === 'refused' ? refusedSince ?? performance.now() : null;
    const isRefusedForLong = refusedSince !== null && performance.now() - refusedSince >= timing.refusedMeansDown;
    if (silentChecks >= SILENT_CHECKS_UNTIL_DOWN || isRefusedForLong) {
      markNodeDown(node.id);
      return true;
    }
    if (state === 'up' && giveUpIfUp) return false;
  }
  return false;
}

/** Reads the node again, because the operator may have disabled it to save it. Null when it must be left alone. */
function getIfStillPlanned(node: SwarmNode, { upsId, alert, progress }: SequenceContext): SwarmNode | null {
  const current = getNode(node.id);
  if (current?.enabled && current.ups_id === upsId) return current;
  if (!progress.spared.has(node.id)) {
    progress.spared.set(node.id, node.name);
    emitEvent({ upsId, alert, subject: node.id, type: 'AUTOMATION_SKIPPED', severity: 'warning', description: `${node.name} no se apagará: se quitó del plan durante el corte` });
  }
  return null;
}

/** Sends the shutdown order. Resolves with the reason of the failure, or null when it was accepted or no longer applies. */
async function sendShutdown(node: SwarmNode, ctx: SequenceContext): Promise<string | null> {
  let failure = '';
  for (let attempt = 1; attempt <= MAX_TRIES_PER_NODE && ctx.isActive(); attempt++) {
    const current = getIfStillPlanned(node, ctx);
    if (!current) return null;
    try {
      await execCommand(current, current.shutdown_cmd, { allowDisconnect: true });
      ctx.progress.sent.add(node.id);
      bestEffort('Apagado del nodo', () => setNodeShutdownAt(node.id, Date.now()));
      return null;
    } catch (err) {
      failure = errorMessage(err);
      if (attempt < MAX_TRIES_PER_NODE) await sleep(timing.nodeRetryPause);
    }
  }
  return failure || 'cancelado';
}

async function shutdownNode(planned: SwarmNode, ctx: SequenceContext): Promise<void> {
  const { upsId, alert, progress } = ctx;
  if (progress.down.has(planned.id)) return;
  const node = getIfStillPlanned(planned, ctx);
  if (!node) return;
  if (progress.sent.has(node.id) && await confirmDown(node, true)) {
    progress.down.add(node.id);
    return;
  }
  const event = { upsId, alert, subject: node.id, value: node.host };
  emitEvent({ ...event, type: 'NODE_SHUTDOWN', severity: 'warning', description: `Apagando ${node.name} (${node.host}): ${ctx.reason}` });
  const failure = await sendShutdown(node, ctx);
  if (progress.spared.has(node.id)) return;
  if (failure) {
    emitEvent({ ...event, type: 'NODE_SHUTDOWN_SKIPPED', severity: 'critical', description: `No se pudo apagar ${node.name}: ${failure}` });
  } else if (await confirmDown(node)) {
    progress.down.add(node.id);
    emitEvent({ ...event, type: 'NODE_SHUTDOWN_CONFIRMED', severity: 'info', description: `${node.name} se apagó` });
  } else {
    emitEvent({ ...event, type: 'NODE_SHUTDOWN_SKIPPED', severity: 'warning', description: `${node.name} recibió la orden, pero no se pudo confirmar que se apagó` });
  }
}

async function powerOffUps(planned: SwarmNode, others: SwarmNode[], ctx: SequenceContext): Promise<void> {
  const { upsId, alert, progress } = ctx;
  if (progress.upsCommandSent) return;
  const skip = (cause: string) => {
    if (progress.upsSkipReported) return;
    progress.upsSkipReported = true;
    emitEvent({ upsId, alert, type: 'AUTOMATION_SKIPPED', severity: 'warning', description: `No se apagó el UPS porque ${cause}` });
  };
  if (progress.sent.has(planned.id)) return skip(`${planned.name}, que debía ordenarlo, ya se estaba apagando`);
  const stillUp = [...others.filter(node => !progress.down.has(node.id)).map(node => node.name), ...progress.spared.values()];
  if (stillUp.length) return skip(`pueden seguir encendidos: ${[...new Set(stillUp)].join(', ')}`);
  await sleep(timing.upsCutDelay);
  const controller = ctx.isActive() ? getIfStillPlanned(planned, ctx) : null;
  if (!controller?.ups_cmd) return;
  const markSent = (description: string) => {
    progress.upsCommandSent = true;
    emitEvent({ upsId, alert, type: 'UPS_POWEROUT', severity: 'critical', description });
  };
  try {
    await execCommand(controller, controller.ups_cmd);
    markSent(`Orden de apagado del UPS enviada desde ${controller.name}`);
  } catch (err) {
    // It may have worked: assume the worst and finish shutting down
    if (err instanceof CommandTimeoutError) return markSent(`La orden de apagado del UPS desde ${controller.name} no terminó a tiempo; se da por enviada`);
    emitEvent({ upsId, alert, type: 'AUTOMATION_FAILED', severity: 'warning', description: `No se pudo apagar el UPS desde ${controller.name}: ${errorMessage(err)}` });
  }
}

/**
 * Shuts down every node of a UPS phase by phase, waiting for each phase to go down.
 * A node that fails does not hold back the rest. Resolves true when all nodes are down.
 * Losing contact with the UPS does not stop a sequence already started: the outage was confirmed.
 */
export async function runShutdownSequence(ctx: SequenceContext): Promise<boolean> {
  const { phases, upsController, miraHost } = planPhases(getNodes().filter(node => node.ups_id === ctx.upsId));
  const nodes = phases.flat();
  if (!nodes.length) {
    emitEvent({ upsId: ctx.upsId, alert: ctx.alert, type: 'AUTOMATION_SKIPPED', severity: 'warning', description: 'Apagado por fases omitido: no hay nodos habilitados' });
    return true;
  }
  const { progress } = ctx;
  // Once the UPS has its order it will cut the power, whatever happens next: nobody may be left running
  const committed: SequenceContext = { ...ctx, isActive: () => progress.upsCommandSent || ctx.isActive() };
  progress.running = true;
  try {
    for (const phase of phases) {
      if (!committed.isActive()) return false;
      if (upsController && phase[0] === upsController) {
        await powerOffUps(upsController, nodes.filter(node => node !== upsController && node !== miraHost), ctx);
      }
      await Promise.all(phase.map(node => shutdownNode(node, committed)));
    }
    return nodes.every(node => progress.down.has(node.id) || progress.spared.has(node.id));
  } finally {
    progress.running = false;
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
export async function simulateSequence(upsId: number): Promise<{ phases: SimulatedNode[][]; warnings: string[] }> {
  const { phases, upsController, miraHost } = planPhases(getNodes().filter(node => node.ups_id === upsId));
  const warnings = phases.length && !miraHost
    ? ['Ningún nodo está marcado como «Aquí corre Mira». Si uno de ellos la ejecuta, márcalo: al apagarse, los siguientes no recibirían la orden.']
    : [];
  const simulated = await Promise.all(phases.map(phase => Promise.all(phase.map(async node => {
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
  return { phases: simulated, warnings };
}
