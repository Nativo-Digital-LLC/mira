import { config } from './config';
import { forgetUps, getOutageState, onStatus } from './automation';
import { getLastEventOf, getUpsList, saveHistory, type EventSeverity, type HistoryEntry, type Ups } from './db';
import { emitEvent } from './events';
import { bestEffort, errorMessage, reportError } from './instrument';
import { fetchStatus } from './sources';
import { isOnBattery, isOnline, parseNumber, type UpsStatus } from './types';

const HISTORY_INTERVAL_MS = 60_000;
const VOLTAGE_ALERT_INTERVAL_MS = 5 * 60_000;
const FAILURES_UNTIL_LOST = 3;
/** On battery every reading counts, even when the configured interval is long */
const MAX_INTERVAL_ON_BATTERY_MS = 5_000;
const CHARGE_LEVELS: [threshold: number, type: string, severity: EventSeverity][] = [
  [80, 'BATTERY_80', 'info'], [50, 'BATTERY_HALF', 'warning'], [20, 'BATTERY_LOW', 'critical'],
];

/** Live view of a UPS as sent to clients. */
export interface UpsSnapshot {
  upsId: number;
  /** False while the UPS cannot be read; `data` is then the last known reading */
  connected: boolean;
  lastSeen: number | null;
  data: UpsStatus | null;
  outageStartedAt: number | null;
  /** True while nodes are being shut down, even if the UPS can no longer be read */
  isShuttingDown: boolean;
}

type MonitorMessage =
  | { type: 'snapshots'; data: UpsSnapshot[] }
  | { type: 'status'; data: UpsSnapshot }
  | { type: 'history_update'; data: HistoryEntry };

let broadcast: (message: MonitorMessage) => void = () => {};

/** Registers who pushes live readings to connected clients. */
export function onMonitorMessage(callback: (message: MonitorMessage) => void): void {
  broadcast = callback;
}

/** Polls one UPS, detects events and records its history. */
export class UpsMonitor {
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private failures = 0;
  private previous: UpsStatus | null = null;
  private lastSeen: number | null = null;
  private lastHistoryAt = 0;
  private lost = false;

  constructor(private readonly ups: Ups) {}

  start(): void {
    const loop = async () => {
      await this.poll();
      // Chained instead of setInterval, so slow polls never overlap
      const isUrgent = this.previous !== null && isOnBattery(this.previous);
      const interval = isUrgent ? Math.min(config.pollIntervalMs, MAX_INTERVAL_ON_BATTERY_MS) : config.pollIntervalMs;
      if (!this.stopped) this.timer = setTimeout(loop, interval);
    };
    void loop();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  getSnapshot(): UpsSnapshot {
    return {
      upsId: this.ups.id, connected: this.lastSeen !== null && !this.lost, lastSeen: this.lastSeen,
      data: this.previous, ...getOutageState(this.ups.id),
    };
  }

  /** Reads the UPS once and processes the result. Never throws. */
  async poll(): Promise<void> {
    let status: UpsStatus;
    try {
      status = await fetchStatus(this.ups);
    } catch (err) {
      if (!this.stopped) this.handleFailure(err);
      return;
    }
    if (this.stopped) return;
    try {
      this.handleStatus(status);
    } catch (err) {
      reportError(`Monitor ${this.ups.name}`, err);
    }
  }

  private emit(type: string, severity: EventSeverity, description: string, value?: string): void {
    emitEvent({ upsId: this.ups.id, type, severity, description, value });
  }

  private handleFailure(err: unknown): void {
    this.failures++;
    if (this.failures < FAILURES_UNTIL_LOST) return;
    if (!this.lost) {
      this.lost = true;
      this.emit('COMM_LOST', 'critical', `Sin comunicación con ${this.ups.name}: ${errorMessage(err)}`);
    }
    broadcast({ type: 'status', data: this.getSnapshot() }); // A shutdown in progress keeps advancing
  }

  private handleStatus(status: UpsStatus): void {
    const previous = this.previous;
    this.failures = 0;
    this.previous = status;
    this.lastSeen = Date.now();
    // A failure while recording must not keep the automations from running
    bestEffort(`Monitor ${this.ups.name}`, () => this.detectEvents(status, previous));
    onStatus(this.ups.id, status);
    broadcast({ type: 'status', data: this.getSnapshot() });
    this.recordHistory(status);
  }

  private detectEvents(status: UpsStatus, previous: UpsStatus | null): void {
    if (this.lost) {
      this.lost = false;
      this.emit('COMM_RESTORED', 'info', `Comunicación con ${this.ups.name} restablecida`);
    }
    this.detectPowerChange(status, previous);
    if (previous) {
      this.detectFlagChanges(status, previous);
      this.detectCounters(status, previous);
      this.detectChargeLevels(status, previous);
    }
    this.detectVoltage(status);
  }

  /** Compares with the last recorded transfer, so changes missed while Mira was down are reported too. */
  private detectPowerChange(status: UpsStatus, previous: UpsStatus | null): void {
    const last = previous ? null : getLastEventOf(this.ups.id, 'TRANSFER_TO_BATTERY', 'TRANSFER_TO_LINE');
    const wasOnBattery = previous ? isOnBattery(previous) : last?.type === 'TRANSFER_TO_BATTERY';
    if (isOnBattery(status) && !wasOnBattery) {
      this.emit('TRANSFER_TO_BATTERY', 'critical', `${this.ups.name} pasó a batería`, status.STATUS);
    } else if (isOnline(status) && wasOnBattery) {
      this.emit('TRANSFER_TO_LINE', 'info', `${this.ups.name} volvió a la red eléctrica`, status.STATUS);
    }
  }

  private detectFlagChanges(status: UpsStatus, previous: UpsStatus): void {
    const current = status.STATUS ?? '';
    const before = previous.STATUS ?? '';
    const appeared = (flag: string) => current.includes(flag) && !before.includes(flag);
    if (appeared('REPLACEBATT')) {
      this.emit('BATTERY_REPLACE', 'critical', `${this.ups.name} pide reemplazar la batería`, current);
    }
    if (appeared('LOWBATT')) {
      this.emit('BATTERY_LOW', 'critical', `${this.ups.name} avisa que la batería se agota`, current);
    }
    const strip = (text: string) => text.replace(/\b(ONLINE|ONBATT|LOWBATT|REPLACEBATT)\b/g, '').replace(/\s+/g, ' ').trim();
    if (strip(current) !== strip(before)) {
      this.emit('STATUS_CHANGE', 'warning', `Estado cambió de "${before}" a "${current}"`, current);
    }
  }

  private detectCounters(status: UpsStatus, previous: UpsStatus): void {
    const transfers = parseNumber(status.NUMXFERS);
    const before = parseNumber(previous.NUMXFERS);
    if (transfers !== null && before !== null && transfers > before) {
      this.emit('POWER_TRANSFER', 'warning', `Transferencia detectada: ${status.LASTXFER ?? 'motivo desconocido'}`);
    }
    if (status.SELFTEST && status.SELFTEST !== previous.SELFTEST && status.SELFTEST !== 'NO') {
      this.emit('SELF_TEST', status.SELFTEST === 'OK' ? 'info' : 'warning', `Autoprueba completada: ${status.SELFTEST}`, status.SELFTEST);
    }
  }

  private detectChargeLevels(status: UpsStatus, previous: UpsStatus): void {
    const charge = parseNumber(status.BCHARGE);
    const before = parseNumber(previous.BCHARGE);
    if (charge === null || before === null) return;
    for (const [threshold, type, severity] of CHARGE_LEVELS) {
      if (before >= threshold && charge < threshold) {
        this.emit(type, severity, `Batería por debajo del ${threshold} %: ${charge.toFixed(0)} %`, `${charge} %`);
      }
    }
    if (before < 20 && charge >= 20) {
      this.emit('BATTERY_RECOVERED', 'info', `Batería recuperada: ${charge.toFixed(0)} %`, `${charge} %`);
    }
  }

  private detectVoltage(status: UpsStatus): void {
    const voltage = parseNumber(status.LINEV);
    const low = parseNumber(status.LOTRANS);
    const high = parseNumber(status.HITRANS);
    if (!voltage || !low || !high) return; // 0 V is an outage, already reported as a transfer
    if (voltage >= low && voltage <= high) return;
    const type = voltage < low ? 'VOLTAGE_LOW' : 'VOLTAGE_HIGH';
    const last = getLastEventOf(this.ups.id, type);
    if (last && Date.now() - last.timestamp < VOLTAGE_ALERT_INTERVAL_MS) return;
    const detail = voltage < low ? `bajo: ${voltage} V (mínimo ${low} V)` : `alto: ${voltage} V (máximo ${high} V)`;
    this.emit(type, 'critical', `Voltaje de línea ${detail}`, `${voltage} V`);
  }

  private recordHistory(status: UpsStatus): void {
    const now = Date.now();
    if (now - this.lastHistoryAt < HISTORY_INTERVAL_MS) return;
    this.lastHistoryAt = now;
    const entry: HistoryEntry = {
      ups_id: this.ups.id,
      timestamp: now,
      bcharge: parseNumber(status.BCHARGE),
      loadpct: parseNumber(status.LOADPCT),
      linev: parseNumber(status.LINEV),
      battv: parseNumber(status.BATTV),
      timeleft: parseNumber(status.TIMELEFT),
      status: status.STATUS ?? '',
    };
    saveHistory(entry);
    broadcast({ type: 'history_update', data: entry });
  }
}

const monitors = new Map<number, UpsMonitor>();

/** Starts, or restarts with fresh settings, the monitor of one UPS. Stops it when disabled or deleted. */
export function restartMonitor(upsId: number): void {
  monitors.get(upsId)?.stop();
  monitors.delete(upsId);
  const ups = getUpsList().find(item => item.id === upsId);
  if (ups?.enabled) {
    const monitor = new UpsMonitor(ups);
    monitors.set(upsId, monitor);
    monitor.start();
  } else {
    forgetUps(upsId);
  }
  broadcast({ type: 'snapshots', data: getSnapshots() }); // Open tabs must notice it was disabled
}

export function startMonitors(): void {
  for (const ups of getUpsList()) restartMonitor(ups.id);
}

export function stopMonitors(): void {
  for (const monitor of monitors.values()) monitor.stop();
  monitors.clear();
}

/** Returns the live state of every monitored UPS. */
export function getSnapshots(): UpsSnapshot[] {
  return [...monitors.values()].map(monitor => monitor.getSnapshot());
}
