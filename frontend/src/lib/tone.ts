import { isHealthy, isOnBattery, parseNumber, type UpsVariables } from './ups';

export type Tone = 'normal' | 'good' | 'warning' | 'bad';

export const TONES: Record<Tone, string> = { normal: '', good: 'text-success', warning: 'text-warning', bad: 'text-destructive' };

/** Tone of a battery charge. Unknown is normal: the dash already says it. */
export function getChargeTone(charge: number | null): Tone {
  if (charge === null || charge >= 50) return 'normal';
  return charge < 20 ? 'bad' : 'warning';
}

/** Tone of the battery right now: green only when it is charged, on mains power and without faults. */
export function getBatteryTone(data: UpsVariables | null): Tone {
  const tone = getChargeTone(parseNumber(data?.BCHARGE));
  if (tone !== 'normal') return tone;
  if (isOnBattery(data)) return 'warning';
  return isHealthy(data) ? 'good' : 'normal';
}
