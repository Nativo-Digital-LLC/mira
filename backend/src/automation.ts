import { exec } from 'child_process';
import { promisify } from 'util';
import { config, timing } from './config';
import {
  getAutomation, getAutomations, getLastHistoryTimestamp, getNode, getSetting, getUps,
  setNodeShutdownAt, setOnBatterySince, type Automation,
} from './db';
import { emitEvent } from './events';
import { errorMessage, reportError } from './instrument';
import { createProgress, runShutdownSequence, type SequenceProgress } from './shutdown';
import { execCommand, isPowerCommand } from './ssh';
import { isOnBattery, isOnline, parseNumber, type UpsStatus } from './types';
import { resetWakeAttempts, wakeNodesAfterOutage } from './wake';

const LOCAL_COMMAND_TIMEOUT_MS = 5 * 60_000;
const RESTART_GRACE_MS = 10 * 60_000;
const execLocal = promisify(exec);

interface AutomationRun {
  failures: number;
  nextAt: number;
  running: boolean;
  done: boolean;
}

interface Outage {
  startedAt: number;
  runs: Map<number, AutomationRun>;
  progress: SequenceProgress;
}

const outages = new Map<number, Outage>();

function isEnabled(): boolean {
  return getSetting('automation_enabled', '0') === '1';
}

/** Recovers the start of an ongoing outage after a restart, ignoring stale records. */
function resolveOutageStart(upsId: number): number {
  const saved = getUps(upsId)?.on_battery_since;
  const lastSeen = getLastHistoryTimestamp(upsId);
  const isRecent = lastSeen !== null && Date.now() - lastSeen < RESTART_GRACE_MS;
  return saved && isRecent ? saved : Date.now();
}

function openOutage(upsId: number): Outage {
  const outage: Outage = { startedAt: resolveOutageStart(upsId), runs: new Map(), progress: createProgress() };
  outages.set(upsId, outage);
  setOnBatterySince(upsId, outage.startedAt);
  resetWakeAttempts();
  return outage;
}

/** Returns why the automation must run now, or null when its trigger is not met. */
export function evaluateTrigger(automation: Automation, status: UpsStatus, elapsedMs: number): string | null {
  const limit = automation.trigger_value;
  switch (automation.trigger_type) {
    case 'time_since_outage':
      return elapsedMs >= limit * 60_000 ? `${limit} min desde el corte` : null;
    case 'battery_percentage': {
      const charge = parseNumber(status.BCHARGE);
      return charge !== null && charge <= limit ? `batería al ${charge.toFixed(0)} % (límite ${limit} %)` : null;
    }
    case 'battery_time_remaining': {
      const minutes = parseNumber(status.TIMELEFT);
      return minutes !== null && minutes <= limit ? `quedan ${minutes.toFixed(1)} min de batería (límite ${limit} min)` : null;
    }
  }
}

async function runCommand(automation: Automation, reason: string, progress: SequenceProgress): Promise<boolean> {
  const alert = automation.notify === 1;
  const event = { upsId: automation.ups_id, alert, subject: automation.id };
  const node = automation.node_id ? getNode(automation.node_id) : null;
  if (automation.node_id ? !node?.enabled : config.inDocker) {
    const cause = automation.node_id
      ? 'el nodo no existe o está deshabilitado'
      : 'dentro de Docker no se puede controlar el equipo anfitrión; elige un nodo';
    emitEvent({ ...event, type: 'AUTOMATION_SKIPPED', severity: 'warning', description: `Automatización ${automation.id} omitida: ${cause}` });
    return true;
  }
  const target = node ? node.name : 'este equipo';
  try {
    if (node) {
      const powersOff = isPowerCommand(automation.command);
      await execCommand(node, automation.command, { allowDisconnect: powersOff });
      if (powersOff) {
        progress.sent.add(node.id);
        setNodeShutdownAt(node.id, Date.now());
      }
    } else {
      await execLocal(automation.command, { timeout: LOCAL_COMMAND_TIMEOUT_MS });
    }
    emitEvent({ ...event, type: 'AUTOMATION_EXECUTED', severity: 'info', description: `Comando ejecutado en ${target}: ${automation.command}`, value: reason });
    return true;
  } catch (err) {
    emitEvent({ ...event, type: 'AUTOMATION_FAILED', severity: 'critical', description: `Falló el comando en ${target}: ${errorMessage(err)}`, value: automation.command });
    return false;
  }
}

async function runAutomation(automation: Automation, outage: Outage, run: AutomationRun, reason: string): Promise<void> {
  run.running = true;
  const isActive = () => outages.get(automation.ups_id) === outage && isEnabled() && getAutomation(automation.id)?.enabled === 1;
  try {
    run.done = automation.action === 'shutdown_sequence'
      ? await runShutdownSequence({ upsId: automation.ups_id, reason, alert: automation.notify === 1, progress: outage.progress, isActive })
      : await runCommand(automation, reason, outage.progress);
  } catch (err) {
    reportError('Automatización', err);
  } finally {
    run.running = false;
    if (!run.done) {
      run.nextAt = Date.now() + Math.min(timing.retryBase * 2 ** run.failures, timing.retryMax);
      run.failures++;
    }
  }
}

/**
 * Evaluates the automations of a UPS against a fresh reading.
 * There are no timers: without a reading that confirms the outage, nothing starts.
 */
export function onStatus(upsId: number, status: UpsStatus): void {
  if (isOnline(status)) {
    if (outages.delete(upsId) || getUps(upsId)?.on_battery_since) setOnBatterySince(upsId, null);
    wakeNodesAfterOutage(upsId, status);
    return;
  }
  if (!isOnBattery(status)) return;

  const outage = outages.get(upsId) ?? openOutage(upsId);
  if (!isEnabled()) return;

  const reportedMs = (parseNumber(status.TONBATT) ?? 0) * 1000;
  const elapsedMs = Math.max(Date.now() - outage.startedAt, reportedMs);
  for (const automation of getAutomations()) {
    if (automation.ups_id !== upsId || !automation.enabled) continue;
    const run = outage.runs.get(automation.id) ?? { failures: 0, nextAt: 0, running: false, done: false };
    outage.runs.set(automation.id, run);
    if (run.done || run.running || Date.now() < run.nextAt) continue;
    if (automation.action === 'shutdown_sequence' && outage.progress.running) continue;
    const reason = evaluateTrigger(automation, status, elapsedMs);
    if (reason) void runAutomation(automation, outage, run, reason);
  }
}

/** Forgets the state of a deleted or disabled UPS. */
export function forgetUps(upsId: number): void {
  outages.delete(upsId);
}
