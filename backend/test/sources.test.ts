import { beforeAll, expect, it } from 'vitest';
import { timing } from '../src/config';
import type { Ups } from '../src/db';
import { fetchStatus, mapNutVariables } from '../src/sources';
import { startFakeApcupsd, startFakeNut, upsInput } from './helpers';

beforeAll(() => { timing.upsTimeout = 300; });
const ups = (overrides: Partial<Ups>) => ({ ...upsInput(), id: 1, password: null, from_env: 0, on_battery_since: null, ...overrides }) as Ups;

it('reads apcupsd status', async () => {
  const fake = await startFakeApcupsd();
  fake.status.STARTTIME = '2026-12-26 10:15:00 -0400';
  const status = await fetchStatus(ups({ port: fake.port }));
  expect(status).toMatchObject({ STATUS: 'ONLINE', LINEV: '120.0 Volts', STARTTIME: '2026-12-26 10:15:00 -0400' });
});

it.each(['close', 'reset', 'hang'] as const)('recovers after apcupsd fails with %s', async mode => {
  const fake = await startFakeApcupsd();
  fake.mode = mode;
  await expect(fetchStatus(ups({ port: fake.port }))).rejects.toThrow();
  fake.mode = 'ok';
  fake.status.STATUS = 'ONBATT';
  expect((await fetchStatus(ups({ port: fake.port }))).STATUS).toBe('ONBATT');
});

it('treats COMMLOST as a failed reading', async () => {
  const fake = await startFakeApcupsd();
  fake.status = { STATUS: 'COMMLOST' };
  await expect(fetchStatus(ups({ port: fake.port }))).rejects.toThrow('perdió la comunicación');
});

it('reads a NUT server with credentials', async () => {
  const fake = await startFakeNut('OK\nOK\nBEGIN LIST VAR rack\nVAR rack ups.status "OB LB"\nVAR rack battery.charge "42"\nVAR rack battery.runtime "630"\nEND LIST VAR rack\n');
  const status = await fetchStatus(ups({ kind: 'nut', ups_name: 'rack', username: 'mira', password: 'a"b', port: fake.port }));
  expect(status).toMatchObject({ STATUS: 'ONBATT LOWBATT', BCHARGE: '42 Percent', TIMELEFT: '10.5 Minutes' });
  expect(fake.received).toBe('USERNAME "mira"\nPASSWORD "a\\"b"\nLIST VAR rack\n');
});

it('reports NUT errors', async () => {
  const fake = await startFakeNut('ERR DATA-STALE\n');
  await expect(fetchStatus(ups({ kind: 'nut', ups_name: 'rack', port: fake.port }))).rejects.toThrow('DATA-STALE');
});

it('leaves out NUT variables the UPS does not report', () => {
  expect(mapNutVariables({ 'ups.status': 'OL CHRG' })).toEqual({ STATUS: 'ONLINE CHRG' });
});
