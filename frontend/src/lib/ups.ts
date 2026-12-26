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

const STATUS_LABELS: Record<string, string> = {
  ONLINE: 'En línea', ONBATT: 'En batería', LOWBATT: 'batería baja', REPLACEBATT: 'reemplazar batería', OVERLOAD: 'sobrecarga',
  CHRG: 'cargando', DISCHRG: 'descargando', BOOST: 'elevando voltaje', TRIM: 'reduciendo voltaje', CAL: 'calibrando',
};

/** Translates the UPS status flags. */
export function formatStatus(status?: string): string {
  return status?.trim().split(/\s+/).map(flag => STATUS_LABELS[flag] ?? flag).join(', ') || NO_DATA;
}

export const isOnBattery = (data: UpsVariables | null) => /\bONBATT\b/.test(data?.STATUS ?? '');
