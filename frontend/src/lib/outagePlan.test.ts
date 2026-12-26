import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Automation, SwarmNode } from '../pages/settings/types.ts';
import { describeAction, findProblem, planOutage, planPhases, spreadLabels } from './outagePlan.ts';
import type { Ups, UpsSnapshot } from './ups.ts';

const automation = (trigger_type: Automation['trigger_type'], trigger_value: number, extra: Partial<Automation> = {}): Automation => ({
  id: 1, ups_id: 1, enabled: 1, action: 'shutdown_sequence', command: '', trigger_type, trigger_value, node_id: null, notify: 1, ...extra,
});
const node = (name: string, node_order: number, extra: Partial<SwarmNode> = {}) =>
  ({ id: node_order, ups_id: 1, name, node_order, enabled: 1, ups_cmd: null, ...extra }) as SwarmNode;
const plan = (item: Automation, charge: number | null, runtime: number | null, elapsed = 0) => planOutage([item], { charge, runtime, elapsed })[0];

test('estimates each trigger from the current charge and runtime', () => {
  assert.deepEqual([plan(automation('battery_percentage', 25), 100, 40)].map(step => [step.minutes, step.percent]), [[30, 25]]);
  assert.deepEqual([plan(automation('battery_time_remaining', 10), 100, 40)].map(step => [step.minutes, step.percent]), [[30, 25]]);
  assert.deepEqual([plan(automation('time_since_outage', 15), 50, 20, 5)].map(step => [step.minutes, step.percent]), [[10, 25]]);
});

test('conditions already met start now', () => {
  assert.equal(plan(automation('battery_percentage', 60), 40, 15).minutes, 0);
  assert.equal(plan(automation('battery_time_remaining', 30), 40, 15).minutes, 0);
  assert.equal(plan(automation('time_since_outage', 5), 40, 15, 9).minutes, 0);
  assert.equal(plan(automation('battery_percentage', 10), 0, 0).isReachable, true);
});

test('flags what the battery would not reach and skips disabled automations', () => {
  assert.equal(plan(automation('time_since_outage', 60), 100, 40).isReachable, false);
  assert.equal(plan(automation('battery_percentage', 0), 100, 40).isReachable, false);
  assert.equal(planOutage([automation('battery_percentage', 20, { enabled: 0 })], { charge: 100, runtime: 40, elapsed: 0 }).length, 0);
});

test('phases follow the server: highest order first, UPS controller last', () => {
  const nodes = [node('mira', 1), node('app-1', 3), node('app-2', 3), node('ups', 5, { ups_cmd: 'x' }), node('off', 9, { enabled: 0 })];
  assert.deepEqual(planPhases(nodes).map(phase => phase.map(item => item.name)), [['app-1', 'app-2'], ['mira'], ['ups']]);
  assert.equal(describeAction(automation('battery_percentage', 20), nodes), 'Se apagan 4 nodos por fases y el UPS');
  nodes[1].runs_mira = 1;
  assert.deepEqual(planPhases(nodes).map(phase => phase.map(item => item.name)), [['app-2'], ['mira'], ['ups'], ['app-1']]);
});

test('time triggers are planned even when the UPS reports neither charge nor runtime', () => {
  const step = plan(automation('time_since_outage', 5), null, null);
  assert.deepEqual([step.minutes, step.percent, step.isReachable], [5, null, true]);
  assert.equal(plan(automation('battery_percentage', 20), 100, null).minutes, null);
  assert.equal(plan(automation('battery_time_remaining', 20), 100, null), undefined);
});

test('says why an automation would not work', () => {
  const nodes = [node('a', 1), node('b', 2), node('off', 9, { enabled: 0 }), node('other', 8, { ups_id: 2 })];
  const read = (data: Record<string, string>) => ({ connected: true, data }) as unknown as UpsSnapshot;
  const full = read({ BCHARGE: '100', TIMELEFT: '40' });
  const check = (item: Automation, snapshot = full, extra = {}) =>
    findProblem(item, { nodes, ups: { enabled: 1 } as Ups, snapshot, inDocker: true, waitSeconds: 120, ...extra });
  const command = (node_id: number | null) => automation('battery_percentage', 50, { action: 'command', node_id });

  assert.equal(check(automation('battery_percentage', 50)), null);
  assert.match(check(automation('battery_percentage', 5))!, /Puede faltar batería.*2 fases.*4 min.*2 min/);
  assert.match(check(automation('battery_time_remaining', 10), read({ BCHARGE: '100' }))!, /no informa su autonomía/);
  assert.match(check(automation('battery_percentage', 10), read({ TIMELEFT: '40' }))!, /no informa su carga/);
  assert.equal(check(automation('time_since_outage', 10), read({})), null);
  assert.match(check(automation('battery_percentage', 50), full, { ups: { enabled: 0 } })!, /deshabilitado/);
  assert.match(check(command(null))!, /Docker/);
  assert.equal(check(command(null), full, { inDocker: false }), null);
  assert.match(check(command(9))!, /deshabilitado/);
  assert.match(check(command(8))!, /otro UPS/);
  assert.match(findProblem(automation('battery_percentage', 50), { nodes: [], ups: undefined, snapshot: null, inDocker: true, waitSeconds: 1 })!, /no tiene nodos/);
});

test('labels never overlap nor leave the bar', () => {
  assert.deepEqual(spreadLabels([0, 25, 60, 100], 16), [0, 25, 60, 84]);
  for (const marks of [[0, 15, 20, 50, 100], [0, 98, 99, 100], [0, 1, 2, 3]]) {
    const lefts = spreadLabels(marks, 16)!;
    lefts.forEach((left, i) => assert.ok(left >= 0 && left <= 84 && (!i || left - lefts[i - 1] >= 16), `${marks}: ${lefts}`));
  }
  assert.equal(spreadLabels([0, 1, 2, 3, 4, 5, 6], 16), null);
});
