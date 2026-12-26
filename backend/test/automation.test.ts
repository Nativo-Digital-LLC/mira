import { beforeEach, expect, it } from 'vitest';
import { evaluateTrigger, onStatus } from '../src/automation';
import { timing } from '../src/config';
import {
  deleteAutomation, getEvents, getNode, getUps, setNodeShutdownAt, setSetting, upsertAutomation, upsertNode, upsertUps,
  type Automation, type AutomationInput, type NodeInput,
} from '../src/db';
import { buildDryRunCommand, simulateSequence } from '../src/shutdown';
import { buildMagicPacket } from '../src/wake';
import { nodeInput, sleep, startFakeNode, upsInput, waitFor } from './helpers';

const ONBATT = { STATUS: 'ONBATT', BCHARGE: '40 Percent', TIMELEFT: '10 Minutes' };
const ONLINE = { STATUS: 'ONLINE', BCHARGE: '90 Percent' };
let upsId: number;

const addNode = (overrides: Partial<NodeInput>) => upsertNode(nodeInput({ ups_id: upsId, ...overrides }))!;
const addAutomation = (overrides: Partial<AutomationInput>) => upsertAutomation({
  ups_id: upsId, enabled: 1, action: 'command', command: 'echo hi', trigger_type: 'battery_percentage',
  trigger_value: 50, node_id: null, notify: 0, ...overrides,
})!;
const types = () => getEvents(upsId).map(event => event.type).reverse();
/** Feeds the same reading repeatedly, like the monitor does. */
async function feed(status: Record<string, string>, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) onStatus(upsId, status);
}

beforeEach(() => {
  Object.assign(timing, { retryBase: 50, retryMax: 100, nodeRetryPause: 10, downCheckInterval: 20, wakeSettle: 0, wakeInterval: 20 });
  setSetting('automation_enabled', '1');
  setSetting('shutdown_wait_seconds', '1');
  setSetting('wol_broadcast', '127.0.0.1');
  upsId = upsertUps(upsInput())!.id;
});

it.each<[string, (automation: Automation) => void, Record<string, string> | null]>([
  ['power returns', () => {}, ONLINE],
  ['automations are disabled and power returns', () => setSetting('automation_enabled', '0'), ONLINE],
  ['the automation is deleted', automation => deleteAutomation(automation.id), ONBATT],
  ['the UPS stops answering', () => {}, null],
])('does not run a timed command when %s', async (_name, change, next) => {
  const machine = await startFakeNode();
  const automation = addAutomation({ node_id: addNode({ port: machine.port }).id, trigger_type: 'time_since_outage', trigger_value: 0.005 });
  onStatus(upsId, ONBATT);
  change(automation);
  await sleep(100);
  if (next) await feed(next, 500);
  else await sleep(500);
  expect(machine.commands).toEqual([]);
});

it('runs a timed command once, after its delay', async () => {
  const machine = await startFakeNode();
  addAutomation({ node_id: addNode({ port: machine.port }).id, trigger_type: 'time_since_outage', trigger_value: 0.005 });
  await feed(ONBATT, 150);
  expect(machine.commands).toEqual([]);
  await feed(ONBATT, 600);
  expect(machine.commands).toEqual(['echo hi']);
  expect(types()).toEqual(['AUTOMATION_EXECUTED']);
});

it('retries a failed command while the outage lasts', async () => {
  const machine = await startFakeNode();
  machine.refuseLogins = 1;
  addAutomation({ node_id: addNode({ port: machine.port }).id });
  await feed(ONBATT, 800);
  expect(machine.commands).toEqual(['echo hi']);
  expect(types()).toEqual(['AUTOMATION_FAILED', 'AUTOMATION_EXECUTED']);
});

it('counts a dropped session as success only for power commands', async () => {
  const machine = await startFakeNode();
  const node = addNode({ port: machine.port });
  addAutomation({ node_id: node.id, command: 'shutdown -h now' });
  await feed(ONBATT, 300);
  expect(types()).toEqual(['AUTOMATION_EXECUTED']);
  expect(getNode(node.id)!.shutdown_at).not.toBeNull();
});

it('shuts nodes down in phases and powers the UPS off last', async () => {
  const log: string[] = [];
  const [app, db1, db2, controller] = await Promise.all(['app', 'db1', 'db2', 'ctl'].map(name => startFakeNode({ log, name })));
  addNode({ name: 'ctl', port: controller.port, node_order: 9, ups_cmd: 'ups-off' });
  addNode({ name: 'db1', port: db1.port, node_order: 1 });
  addNode({ name: 'db2', port: db2.port, node_order: 1 });
  addNode({ name: 'app', port: app.port, node_order: 2 });
  addNode({ name: 'disabled', port: 1, enabled: 0 });
  addAutomation({ action: 'shutdown_sequence', command: '' });
  await feed(ONBATT, 1200);
  expect(log[0]).toBe('app:shutdown -h now');
  expect(log.slice(1, 3).sort()).toEqual(['db1:shutdown -h now', 'db2:shutdown -h now']);
  expect(log.slice(3)).toEqual(['ctl:ups-off', 'ctl:shutdown -h now']);
});

it('keeps the UPS on while a node is still running, and keeps going with the rest', async () => {
  const [stuck, controller] = await Promise.all([startFakeNode({ ignoreShutdown: true }), startFakeNode()]);
  addNode({ name: 'stuck', port: stuck.port, node_order: 2 });
  addNode({ name: 'ctl', port: controller.port, ups_cmd: 'ups-off' });
  addAutomation({ action: 'shutdown_sequence', command: '' });
  await feed(ONBATT, 1500);
  expect(controller.commands).toEqual(['shutdown -h now']);
  expect(types()).toContain('AUTOMATION_SKIPPED');
});

it('stops the sequence when power returns', async () => {
  const [first, second] = await Promise.all([startFakeNode({ ignoreShutdown: true }), startFakeNode()]);
  addNode({ port: first.port, node_order: 2 });
  addNode({ port: second.port, node_order: 1 });
  addAutomation({ action: 'shutdown_sequence', command: '' });
  onStatus(upsId, ONBATT);
  await waitFor(() => first.commands.length === 1);
  await feed(ONLINE, 1500);
  expect(second.commands).toEqual([]);
});

it('simulates without running the real commands', async () => {
  const machine = await startFakeNode();
  addNode({ port: machine.port, shutdown_cmd: 'sudo shutdown -h now' });
  addNode({ name: 'offline', port: 1, node_order: 2 });
  const phases = await simulateSequence(upsId);
  expect(phases.map(phase => phase.map(node => node.ok))).toEqual([[false], [true]]);
  expect(machine.commands).toEqual(['sudo -n -l shutdown -h now']);
  expect(phases[1][0].message).toBe('Acceso y permisos correctos');
});

it('does not claim permissions the simulation cannot prove', async () => {
  const machine = await startFakeNode();
  addNode({ port: machine.port, user: 'pi', shutdown_cmd: 'shutdown -h now' });
  expect((await simulateSequence(upsId))[0][0].message).toContain('no se pudo comprobar el permiso');
});

it('builds dry-run commands that never contain the original action', () => {
  expect(buildDryRunCommand('shutdown -h now')).toBe('command -v shutdown');
  expect(buildDryRunCommand('sudo -u root shutdown now')).toBe('sudo -n true');
  expect(buildDryRunCommand('sync; shutdown now')).toBe('true');
  expect(buildDryRunCommand('$(shutdown now)')).toBe('true');
});

it('skips local commands inside Docker', async () => {
  addAutomation({});
  await feed(ONBATT, 100);
  expect(types()).toEqual(['AUTOMATION_SKIPPED']);
});

it('refuses a node whose SSH identity changed', async () => {
  const machine = await startFakeNode();
  const node = addNode({ port: machine.port });
  addAutomation({ node_id: node.id });
  await feed(ONBATT, 300);
  expect(getNode(node.id)!.host_key).toBeTruthy();
  await feed(ONLINE, 40);
  const { setNodeHostKey } = await import('../src/db');
  setNodeHostKey(node.id, 'another-key');
  await feed(ONBATT, 300);
  expect(machine.commands).toHaveLength(1);
  expect(getEvents(upsId)[0].description).toContain('identidad SSH');
});

it('wakes only the nodes Mira shut down, once the battery recovers', async () => {
  const machine = await startFakeNode();
  const off = addNode({ port: 1, mac: 'aa:bb:cc:dd:ee:ff' });
  addNode({ port: 1, mac: 'aa:bb:cc:dd:ee:00' });
  setNodeShutdownAt(off.id, Date.now() - 1000);
  await feed({ STATUS: 'ONLINE', BCHARGE: '30 Percent' }, 100);
  expect(types()).toEqual([]);
  await feed(ONLINE, 100);
  expect(types()).toEqual(['NODE_WAKE']);
  upsertNode({ ...nodeInput({ ups_id: upsId, port: machine.port, mac: 'aa:bb:cc:dd:ee:ff' }), id: off.id });
  await waitFor(() => { onStatus(upsId, ONLINE); return getNode(off.id)!.shutdown_at === null; });
});

it('remembers the start of the outage only while it lasts', async () => {
  onStatus(upsId, ONBATT);
  expect(getUps(upsId)!.on_battery_since).not.toBeNull();
  onStatus(upsId, ONLINE);
  expect(getUps(upsId)!.on_battery_since).toBeNull();
});

it('ignores triggers whose reading is missing', () => {
  const automation = addAutomation({ enabled: 0 });
  expect(evaluateTrigger(automation, { STATUS: 'ONBATT' }, 0)).toBeNull();
  expect(evaluateTrigger({ ...automation, trigger_type: 'battery_time_remaining' }, { STATUS: 'ONBATT' }, 0)).toBeNull();
  expect(evaluateTrigger(automation, { BCHARGE: '0 Percent' }, 0)).not.toBeNull();
});

it('builds magic packets', () => {
  const packet = buildMagicPacket('AA-BB-CC-DD-EE-FF');
  expect(packet).toHaveLength(102);
  expect(packet.subarray(96).toString('hex')).toBe('aabbccddeeff');
  expect(() => buildMagicPacket('nope')).toThrow();
});
