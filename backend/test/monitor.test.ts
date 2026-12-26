import { beforeEach, expect, it } from 'vitest';
import { getEvents, getHistory, saveEvent, setSetting, upsertUps, type Ups } from '../src/db';
import { UpsMonitor } from '../src/monitor';
import { ONLINE, startFakeApcupsd, upsInput } from './helpers';

let fake: Awaited<ReturnType<typeof startFakeApcupsd>>;
let ups: Ups;
let monitor: UpsMonitor;
const types = () => getEvents(ups.id).map(event => event.type).reverse();

beforeEach(async () => {
  setSetting('automation_enabled', '0');
  fake = await startFakeApcupsd();
  ups = upsertUps(upsInput({ port: fake.port }))!;
  monitor = new UpsMonitor(ups);
});

it('reports a lost UPS once, flags the reading as stale and then recovers', async () => {
  await monitor.poll();
  fake.mode = 'reset';
  for (let i = 0; i < 2; i++) await monitor.poll();
  expect(types()).toEqual([]);
  for (let i = 0; i < 3; i++) await monitor.poll();
  expect(types()).toEqual(['COMM_LOST']);
  expect(monitor.getSnapshot()).toMatchObject({ connected: false, data: { STATUS: 'ONLINE' } });
  fake.mode = 'ok';
  await monitor.poll();
  expect(types()).toEqual(['COMM_LOST', 'COMM_RESTORED']);
  expect(monitor.getSnapshot().connected).toBe(true);
});

it('survives a full disk while the UPS is lost', async () => {
  await monitor.poll();
  fake.mode = 'reset';
  const { db } = await import('../src/schema');
  db.pragma('query_only = ON');
  try {
    for (let i = 0; i < 4; i++) await monitor.poll();
  } finally {
    db.pragma('query_only = OFF');
  }
  expect(monitor.getSnapshot().connected).toBe(false);
});

it('tells clients when the outage began', async () => {
  await monitor.poll();
  expect(monitor.getSnapshot()).toMatchObject({ outageStartedAt: null, isShuttingDown: false });
  fake.status.STATUS = 'ONBATT';
  await monitor.poll();
  expect(Date.now() - monitor.getSnapshot().outageStartedAt!).toBeLessThan(2_000);
});

it('believes the UPS when it was already on battery before Mira started', async () => {
  Object.assign(fake.status, { STATUS: 'ONBATT', TONBATT: '600 Seconds' });
  await monitor.poll();
  expect(Date.now() - monitor.getSnapshot().outageStartedAt!).toBeGreaterThanOrEqual(600_000);
});

it('never turns missing readings into zeros', async () => {
  await monitor.poll();
  fake.status = { STATUS: 'ONLINE' };
  await monitor.poll();
  expect(types()).toEqual([]);
  const fresh = new UpsMonitor(ups);
  await fresh.poll();
  expect(getHistory(ups.id, 0).at(-1)).toMatchObject({ bcharge: null, linev: null });
});

it('reports one transfer per outage, even when the battery gets low', async () => {
  await monitor.poll();
  fake.status.STATUS = 'ONBATT';
  await monitor.poll();
  fake.status.STATUS = 'ONBATT LOWBATT';
  await monitor.poll();
  fake.status.STATUS = 'ONLINE REPLACEBATT';
  await monitor.poll();
  expect(types()).toEqual(['TRANSFER_TO_BATTERY', 'BATTERY_LOW', 'TRANSFER_TO_LINE', 'BATTERY_REPLACE']);
});

it('reports power changes that happened while Mira was down', async () => {
  fake.status.STATUS = 'ONBATT';
  await monitor.poll();
  expect(types()).toEqual(['TRANSFER_TO_BATTERY']);
  await new UpsMonitor(ups).poll();
  expect(types()).toHaveLength(1);
  fake.status.STATUS = 'ONLINE';
  await new UpsMonitor(ups).poll();
  expect(types()).toEqual(['TRANSFER_TO_BATTERY', 'TRANSFER_TO_LINE']);
});

it('reports each battery level crossed', async () => {
  await monitor.poll();
  for (const charge of ['79', '49', '19', '25']) {
    fake.status = { ...ONLINE, BCHARGE: `${charge} Percent` };
    await monitor.poll();
  }
  expect(types()).toEqual(['BATTERY_80', 'BATTERY_HALF', 'BATTERY_LOW', 'BATTERY_RECOVERED']);
});

it('does not repeat voltage events within five minutes', async () => {
  fake.status.LINEV = '80.0 Volts';
  await monitor.poll();
  await monitor.poll();
  expect(types()).toEqual(['VOLTAGE_LOW']);
  saveEvent({ ups_id: ups.id, timestamp: Date.now() - 6 * 60_000, type: 'VOLTAGE_LOW', severity: 'critical', description: 'old' });
  await monitor.poll();
  expect(types().at(-1)).toBe('VOLTAGE_LOW');
  expect(types()).toHaveLength(3);
});
