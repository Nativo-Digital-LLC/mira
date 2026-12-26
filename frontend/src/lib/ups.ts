/** Raw UPS variables, with apcupsd names. */
export type UpsVariables = Record<string, string | undefined>;

export interface Ups {
  id: number;
  name: string;
  kind: 'apcupsd' | 'nut';
  host: string;
  port: number;
  ups_name: string | null;
  username: string | null;
  password: string | null;
  enabled: number;
  from_env: number;
}

export interface UpsSnapshot {
  upsId: number;
  connected: boolean;
  lastSeen: number | null;
  data: UpsVariables | null;
  /** When the server saw the current outage begin */
  outageStartedAt: number | null;
  /** True while nodes are being shut down, even if the UPS can no longer be read */
  isShuttingDown: boolean;
}

export interface HistoryEntry {
  ups_id: number;
  timestamp: number;
  bcharge: number | null;
  loadpct: number | null;
  linev: number | null;
  battv: number | null;
  timeleft: number | null;
  /** Only in one-minute entries */
  status?: string;
  /** Only in hourly entries */
  bcharge_min?: number | null;
  linev_min?: number | null;
  linev_max?: number | null;
  online_ratio?: number;
}

export type EventSeverity = 'info' | 'warning' | 'critical';

export interface UPSEvent {
  id: number;
  ups_id: number;
  timestamp: number;
  type: string;
  severity: EventSeverity;
  description: string;
  value?: string | null;
}

export const EVENT_LABELS: Record<string, string> = {
  TRANSFER_TO_BATTERY: 'Corte eléctrico',
  TRANSFER_TO_LINE: 'Regreso de la energía',
  COMM_LOST: 'UPS sin comunicación',
  COMM_RESTORED: 'Comunicación restablecida',
  BATTERY_80: 'Batería por debajo del 80 %',
  BATTERY_HALF: 'Batería por debajo del 50 %',
  BATTERY_LOW: 'Batería baja',
  BATTERY_RECOVERED: 'Batería recuperada',
  BATTERY_REPLACE: 'Reemplazar batería',
  VOLTAGE_LOW: 'Voltaje de línea bajo',
  VOLTAGE_HIGH: 'Voltaje de línea alto',
  SELF_TEST: 'Autoprueba del UPS',
  STATUS_CHANGE: 'Cambio de estado',
  POWER_TRANSFER: 'Transferencia de energía',
  NODE_SHUTDOWN: 'Apagado de nodo iniciado',
  NODE_SHUTDOWN_CONFIRMED: 'Nodo apagado',
  NODE_SHUTDOWN_SKIPPED: 'Nodo sin apagar',
  NODE_WAKE: 'Encendido remoto',
  UPS_POWEROUT: 'Apagado del UPS',
  AUTOMATION_EXECUTED: 'Automatización ejecutada',
  AUTOMATION_FAILED: 'Automatización fallida',
  AUTOMATION_SKIPPED: 'Automatización omitida',
};

const NO_DATA = '—';

/** Parses the leading number of a UPS value ("120.0 Volts"). Null when missing. */
export function parseNumber(value?: string): number | null {
  const parsed = parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : null;
}

/** Formats a reading, or a dash when it is missing. */
export function formatNumber(value: number | null | undefined, decimals = 1): string {
  return value == null ? NO_DATA : value.toFixed(decimals);
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'medium', hour12: false });
}

/** Formats an apcupsd duration such as "95 Seconds". */
export function formatDuration(value?: string): string {
  const seconds = parseNumber(value);
  if (seconds === null) return NO_DATA;
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
  return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

// In the order they are shown: what feeds the machines goes first
const STATUS_LABELS: Record<string, string> = {
  ONLINE: 'En línea', ONBATT: 'En batería', 'SHUTTING DOWN': 'apagándose', NOBATT: 'sin batería', LOWBATT: 'batería baja', REPLACEBATT: 'reemplazar batería', OVERLOAD: 'sobrecarga',
  CHRG: 'cargando', DISCHRG: 'descargando', BOOST: 'elevando voltaje', TRIM: 'reduciendo voltaje', CAL: 'calibrando',
  COMMLOST: 'sin comunicación con el equipo', SLAVE: 'esclavo', SLAVEDOWN: 'esclavo sin respuesta',
};

/** Translates the UPS status flags, the power source first. */
export function formatStatus(status?: string): string {
  const order = Object.keys(STATUS_LABELS);
  const rank = (flag: string) => (order.includes(flag) ? order.indexOf(flag) : order.length);
  const flags = status?.match(/SHUTTING DOWN|\S+/g) ?? [];
  return flags.sort((a, b) => rank(a) - rank(b)).map(flag => STATUS_LABELS[flag] ?? flag).join(', ') || NO_DATA;
}

/** True for the states in which the UPS may stop feeding the machines at any moment. */
export const isStatusCritical = (status = '') => /\b(LOWBATT|OVERLOAD|NOBATT|COMMLOST|SHUTTING DOWN)\b/.test(status);

export const isOnBattery = (data: UpsVariables | null) => /\bONBATT\b/.test(data?.STATUS ?? '');

/** Mains power and no fault reported. */
export function isHealthy(data: UpsVariables | null): boolean {
  const status = data?.STATUS ?? '';
  return /\bONLINE\b/.test(status) && !isOnBattery(data) && !isStatusCritical(status) && !status.includes('REPLACEBATT');
}

/** The state of the UPS in words: what feeds the machines first, then its other flags. */
export function describeStatus(snapshot: UpsSnapshot | null): string[] {
  if (snapshot?.connected) return formatStatus(snapshot.data?.STATUS).split(', ');
  return [snapshot ? 'Sin comunicación' : 'Sin datos'];
}

/** Name of the program that talks to the UPS. */
export const getProgramName = (ups: Ups | null) => (ups?.kind === 'nut' ? 'NUT' : 'apcupsd');

/** Adds the entries of `updates` that `list` lacks, newest first. Both can bring the same one after a reconnection. */
export function mergeNewest<T extends { timestamp: number }>(list: T[], updates: T[], getKey: (item: T) => number): T[] {
  const known = new Set(list.map(getKey));
  return [...updates.filter(item => !known.has(getKey(item))), ...list].sort((a, b) => b.timestamp - a.timestamp);
}

/** The unit is part of the text: 95 → "1 h 35 min". */
export function formatMinutes(minutes: number): string {
  if (minutes < 1) return 'menos de 1 min';
  return minutes < 60 ? `${Math.floor(minutes)} min` : `${Math.floor(minutes / 60)} h ${Math.floor(minutes % 60)} min`;
}

export const formatTime = (timestamp: number) => new Date(timestamp).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: false });
