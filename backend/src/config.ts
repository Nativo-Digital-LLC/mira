import 'dotenv/config';
import fs from 'fs';
import path from 'path';

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} debe ser un entero entre ${min} y ${max} (valor recibido: "${raw}")`);
  }
  return value;
}

/** Address or range of each proxy in front of Mira, besides its own nginx. */
function readList(name: string): string[] {
  return (process.env[name] ?? '').split(',').map(item => item.trim()).filter(Boolean);
}

/** Runtime configuration, validated once at startup. Throws on invalid values. */
export const config = {
  port: readInt('PORT', 3001, 1, 65535),
  dataDir: process.env.DATA_DIR || path.join(__dirname, '..', 'data'),
  upsHost: process.env.UPS_IP?.trim() || '',
  upsPort: readInt('UPS_PORT', 3551, 1, 65535),
  pollIntervalMs: readInt('POLL_INTERVAL_MS', 2000, 500, 3_600_000),
  publicUrl: process.env.PUBLIC_URL?.trim() || '',
  metricsToken: process.env.METRICS_TOKEN || '',
  trustedProxies: readList('TRUSTED_PROXIES'),
  inDocker: process.env.MIRA_IN_DOCKER === '1' || fs.existsSync('/.dockerenv'),
};

/** Shorter keys can be guessed by brute force. */
export const MIN_KEY_LENGTH = 32;

/** Internal delays in milliseconds. Mutable so that tests can shorten them. */
export const timing = {
  upsTimeout: 5_000,
  /** A trigger must hold this long, over several readings, before anything is shut down */
  confirmTrigger: 10_000,
  retryBase: 15_000,
  retryMax: 5 * 60_000,
  nodeRetryPause: 5_000,
  downCheckInterval: 3_000,
  /** A machine that refuses SSH still answers the network, so it is probably still stopping its services */
  refusedMeansDown: 90_000,
  /** Margin between the last node going down and the order that cuts the UPS */
  upsCutDelay: 10_000,
  wakeSettle: 2 * 60_000,
  wakeInterval: 60_000,
  /** How long a node that never went down may take to finish shutting down */
  slowShutdown: 15 * 60_000,
};
