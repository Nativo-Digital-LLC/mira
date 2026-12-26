import net from 'net';
import { timing } from './config';
import type { Ups } from './db';
import type { UpsStatus } from './types';

const MAX_RESPONSE_BYTES = 1024 * 1024;

/**
 * Opens a connection, sends a request and reads until `parse` returns a value.
 * One connection per request: a broken socket can never block the next poll.
 */
function request<T>(host: string, port: number, payload: string, parse: (received: Buffer) => T | undefined): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let received = Buffer.alloc(0);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      socket.destroy();
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('Tiempo de espera agotado'))), timing.upsTimeout);
    socket.on('connect', () => socket.write(payload, 'utf8'));
    socket.on('error', err => finish(() => reject(err)));
    socket.on('close', () => finish(() => reject(new Error('Conexión cerrada antes de recibir la respuesta'))));
    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (received.length > MAX_RESPONSE_BYTES) return finish(() => reject(new Error('Respuesta demasiado grande')));
      try {
        const result = parse(received);
        if (result !== undefined) finish(() => resolve(result));
      } catch (err) {
        finish(() => reject(err));
      }
    });
  });
}

// ── apcupsd (NIS): length-prefixed records, closed by an empty one ────────────

function parseNisResponse(received: Buffer): string | undefined {
  let offset = 0;
  let text = '';
  while (offset + 2 <= received.length) {
    const length = received.readUInt16BE(offset);
    if (length === 0) return text;
    if (offset + 2 + length > received.length) return undefined;
    text += received.toString('latin1', offset + 2, offset + 2 + length);
    offset += 2 + length;
  }
  return undefined;
}

async function fetchApcupsd(ups: Ups): Promise<UpsStatus> {
  const text = await request(ups.host, ups.port, '\0\x06status', parseNisResponse);
  const status: UpsStatus = {};
  for (const line of text.split('\n')) {
    const separator = line.indexOf(':');
    if (separator > 0) status[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return status;
}

// ── NUT (upsd): line protocol ─────────────────────────────────────────────────

const NUT_FLAGS: Record<string, string> = {
  OL: 'ONLINE', OB: 'ONBATT', LB: 'LOWBATT', RB: 'REPLACEBATT', OVER: 'OVERLOAD', FSD: 'SHUTTING DOWN',
};

const NUT_VARIABLES: [apc: string, unit: string, ...nut: string[]][] = [
  ['BCHARGE', 'Percent', 'battery.charge'],
  ['LINEV', 'Volts', 'input.voltage'],
  ['LOADPCT', 'Percent', 'ups.load'],
  ['BATTV', 'Volts', 'battery.voltage'],
  ['NOMBATTV', 'Volts', 'battery.voltage.nominal'],
  ['NOMINV', 'Volts', 'input.voltage.nominal'],
  ['NOMPOWER', 'Watts', 'ups.realpower.nominal'],
  ['LOTRANS', 'Volts', 'input.transfer.low'],
  ['HITRANS', 'Volts', 'input.transfer.high'],
  ['LINEFREQ', 'Hz', 'input.frequency'],
  ['MBATTCHG', 'Percent', 'battery.charge.low'],
  ['MODEL', '', 'ups.model', 'device.model'],
  ['SERIALNO', '', 'ups.serial', 'device.serial'],
  ['FIRMWARE', '', 'ups.firmware'],
  ['BATTDATE', '', 'battery.date', 'battery.mfr.date'],
  ['SENSE', '', 'input.sensitivity'],
  ['LASTXFER', '', 'input.transfer.reason'],
  ['DRIVER', '', 'driver.name'],
];

/** Translates NUT variables to the apcupsd names used across the app. */
export function mapNutVariables(vars: Record<string, string>): UpsStatus {
  const status: UpsStatus = {
    STATUS: vars['ups.status']?.split(/\s+/).map(flag => NUT_FLAGS[flag] ?? flag).join(' '),
  };
  for (const [apc, unit, ...names] of NUT_VARIABLES) {
    const value = names.map(name => vars[name]).find(Boolean);
    if (value) status[apc] = unit ? `${value} ${unit}` : value;
  }
  const runtimeSeconds = Number(vars['battery.runtime']);
  if (vars['battery.runtime'] && Number.isFinite(runtimeSeconds)) {
    status.TIMELEFT = `${(runtimeSeconds / 60).toFixed(1)} Minutes`;
  }
  return status;
}

function parseNutResponse(received: Buffer): Record<string, string> | undefined {
  const lines = received.toString('utf8').split('\n').slice(0, -1);
  const failure = lines.find(line => line.startsWith('ERR '));
  if (failure) throw new Error(`NUT respondió ${failure.slice(4).trim()}`);
  if (!lines.some(line => line.startsWith('END LIST VAR'))) return undefined;
  const vars: Record<string, string> = {};
  for (const line of lines) {
    const match = /^VAR \S+ (\S+) "(.*)"\s*$/.exec(line);
    if (match) vars[match[1]] = match[2].replace(/\\(.)/g, '$1');
  }
  return vars;
}

async function fetchNut(ups: Ups): Promise<UpsStatus> {
  const quote = (text: string) => `"${text.replace(/["\\]/g, '\\$&')}"`;
  const login = ups.username ? `USERNAME ${quote(ups.username)}\nPASSWORD ${quote(ups.password ?? '')}\n` : '';
  return mapNutVariables(await request(ups.host, ups.port, `${login}LIST VAR ${ups.ups_name}\n`, parseNutResponse));
}

/**
 * Reads the current status of a UPS.
 * Throws on network errors, timeouts, and when the daemon itself lost the UPS.
 */
export async function fetchStatus(ups: Ups): Promise<UpsStatus> {
  const status = ups.kind === 'nut' ? await fetchNut(ups) : await fetchApcupsd(ups);
  if (!status.STATUS) throw new Error('La respuesta no incluye el estado del UPS');
  if (status.STATUS.includes('COMMLOST')) throw new Error('apcupsd perdió la comunicación con el UPS');
  return status;
}
