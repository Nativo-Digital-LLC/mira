import { exec } from 'child_process';
import { promisify } from 'util';
import { config, timing } from './config';
import {
  getAutomation, getAutomations, getLastHistoryTimestamp, getNode, getNodes, getSetting, getUps,
  setNodeShutdownAt, setOnBatterySince, type Automation,
} from './db';
import { emitEvent } from './events';
import { bestEffort, errorMessage, reportError } from './instrument';
import { confirmDown, createProgress, runShutdownSequence, type SequenceProgress } from './shutdown';
import { CommandTimeoutError, execCommand, isPowerCommand } from './ssh';
import { isCalibrating, isOnBattery, isOnline, parseNumber, type UpsStatus } from './types';
import { resetWakeAttempts, wakeNodesAfterOutage } from './wake';

const LOCAL_COMMAND_TIMEOUT_MS = 5 * 60_000;
const RESTART_GRACE_MS = 10 * 60_000;
/** Readings that must agree before acting: a single corrupt one must never shut anything down */
const CONFIRM_READINGS = 3;
/** Longer than any normal pause between readings: power may have returned unseen */
const BLIND_GAP_MS = 30_000;
const execLocal = promisify(exec);

// Durations use performance.now(), which a clock change cannot move

interface AutomationRun {
  failures: number;
  nextAt: number;
  running: boolean;
  done: boolean;
  /** Consecutive readings that met the trigger, and when the first one arrived */
  met: number;
  metSince: number;
}

interface Outage {
  startedAt: number;
  /** How long the outage had lasted when Mira noticed it, and when that was */
  elapsedAtOpen: number;
  openedAt: number;
  lastReadingAt: number;
  reportedMs: number | null;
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

function openOutage(upsId: number, startedAt: number): Outage {
  const now = performance.now();
  const outage: Outage = {
    startedAt, elapsedAtOpen: Math.max(0, Date.now() - startedAt), openedAt: now, lastReadingAt: now,
    reportedMs: null, runs: new Map(), progress: createProgress(),
  };
  // Nodes shut down before a restart or a brief return of power already have their order
  for (const node of getNodes()) if (node.ups_id === upsId && node.shutdown_at !== null) outage.progress.sent.add(node.id);
  outages.set(upsId, outage);
  bestEffort('Inicio del corte', () => setOnBatterySince(upsId, startedAt));
  resetWakeAttempts(upsId);
  return outage;
}

/** True when power returned and failed again while the UPS could not be read. */
function isAnotherOutage(outage: Outage, reportedMs: number | null): boolean {
  const gap = performance.now() - outage.lastReadingAt;
  if (gap < BLIND_GAP_MS) return false;
  if (reportedMs !== null && outage.reportedMs !== null) return reportedMs < outage.reportedMs;
  return gap > RESTART_GRACE_MS;
}

/** What clients need to know about the current outage of a UPS. */
export function getOutageState(upsId: number): { outageStartedAt: number | null; isShuttingDown: boolean } {
  const outage = outages.get(upsId);
  return {
    outageStartedAt: outage?.startedAt ?? null,
    isShuttingDown: !!outage && (outage.progress.running || [...outage.runs.values()].some(run => run.running)),
  };
}

/** Returns why the automation must run now, or null when its trigger is not met. */
export function evaluateTrigger(automation: Automation, status: UpsStatus, elapsedMs: number): string | null {
  const limit = automation.trigger_value;
  switch (automation.trigger_type) {
    case 'time_since_outage':
      return elapsedMs >= limit * 60_000 ? `${limit} min desde el corte` : null;
    case 'battery_percentage': {
      const charge = parseNumber(status.BCHARGE);
      return charge !== null && charge >= 0 && charge <= limit ? `batería al ${charge.toFixed(0)} % (límite ${limit} %)` : null;
    }
    case 'battery_time_remaining': {
      const minutes = parseNumber(status.TIMELEFT);
      return minutes !== null && minutes >= 0 && minutes <= limit ? `quedan ${minutes.toFixed(1)} min de batería (límite ${limit} min)` : null;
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
      if (powersOff && progress.sent.has(node.id) && await confirmDown(node, true)) return true;
      const timeoutMs = powersOff ? undefined : Number(getSetting('command_timeout_seconds', '300')) * 1000;
      await execCommand(node, automation.command, { allowDisconnect: powersOff, timeoutMs });
      if (powersOff) {
        progress.sent.add(node.id);
        bestEffort('Apagado del nodo', () => setNodeShutdownAt(node.id, Date.now()));
      }
    } else {
      await execLocal(automation.command, { timeout: LOCAL_COMMAND_TIMEOUT_MS });
    }
    emitEvent({ ...event, type: 'AUTOMATION_EXECUTED', severity: 'info', description: `Automatización ${automation.id} ejecutada en ${target}`, value: reason });
    return true;
  } catch (err) {
    // The command itself stays out of the alert: it may contain credentials
    emitEvent({ ...event, type: 'AUTOMATION_FAILED', severity: 'critical', description: `Falló la automatización ${automation.id} en ${target}: ${errorMessage(err)}`, value: reason });
    return err instanceof CommandTimeoutError;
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
      run.nextAt = performance.now() + Math.min(timing.retryBase * 2 ** run.failures, timing.retryMax);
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
  if (!isOnBattery(status) || isCalibrating(status)) return;

  const now = performance.now();
  const reportedSeconds = parseNumber(status.TONBATT);
  const reportedMs = reportedSeconds === null ? null : reportedSeconds * 1000;
  let outage = outages.get(upsId) ?? openOutage(upsId, Math.min(resolveOutageStart(upsId), Date.now() - (reportedMs ?? 0)));
  if (isAnotherOutage(outage, reportedMs)) outage = openOutage(upsId, Date.now() - (reportedMs ?? 0));
  outage.lastReadingAt = now;
  outage.reportedMs = reportedMs;
  if (!isEnabled()) return;

  const elapsedMs = Math.max(outage.elapsedAtOpen + now - outage.openedAt, reportedMs ?? 0);
  for (const automation of getAutomations()) {
    if (automation.ups_id !== upsId || !automation.enabled) continue;
    const run = outage.runs.get(automation.id) ?? { failures: 0, nextAt: 0, running: false, done: false, met: 0, metSince: 0 };
    outage.runs.set(automation.id, run);
    if (run.done || run.running) continue;
    const reason = evaluateTrigger(automation, status, elapsedMs);
    if (!reason) {
      run.met = 0;
      continue;
    }
    if (run.met++ === 0) run.metSince = now;
    if (run.met < CONFIRM_READINGS || now - run.metSince < timing.confirmTrigger || now < run.nextAt) continue;
    if (automation.action === 'shutdown_sequence' && outage.progress.running) continue;
    void runAutomation(automation, outage, run, reason);
  }
}

/** Forgets the state of a deleted or disabled UPS. */
export function forgetUps(upsId: number): void {
  outages.delete(upsId);
}
