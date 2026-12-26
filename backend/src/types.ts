/** Raw UPS variables, using apcupsd names regardless of the source. */
export type UpsStatus = Record<string, string | undefined>;

/** Parses the leading number of a UPS value ("120.0 Volts"). Null when missing or invalid. */
export function parseNumber(value?: string): number | null {
  const parsed = parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : null;
}

/** True while the UPS runs on battery. */
export function isOnBattery(status: UpsStatus): boolean {
  return /\bONBATT\b/.test(status.STATUS ?? '');
}

/** True during a battery calibration: the UPS drains the battery on purpose, with mains available. */
export function isCalibrating(status: UpsStatus): boolean {
  return /\bCAL\b/.test(status.STATUS ?? '');
}

/** True while the UPS is fed by the mains. */
export function isOnline(status: UpsStatus): boolean {
  return /\bONLINE\b/.test(status.STATUS ?? '') && !isOnBattery(status);
}
