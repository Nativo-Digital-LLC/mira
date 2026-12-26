import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatStatus, isHealthy, isStatusCritical, mergeNewest } from './ups.ts';

test('the power source goes first, whatever the order of the flags', () => {
  assert.equal(formatStatus('TRIM ONLINE'), 'En línea, reduciendo voltaje');
  assert.equal(formatStatus('LOWBATT ONBATT SHUTTING DOWN'), 'En batería, apagándose, batería baja');
  assert.equal(formatStatus('ONLINE NOBATT NEWFLAG'), 'En línea, sin batería, NEWFLAG');
  assert.equal(formatStatus(''), '—');
});

test('a missing battery is critical', () => {
  assert.equal(isStatusCritical('ONLINE NOBATT'), true);
  assert.equal(isStatusCritical('ONBATT SHUTTING DOWN'), true);
  assert.equal(isStatusCritical('ONLINE'), false);
});

test('only mains power without faults is healthy', () => {
  for (const STATUS of ['ONLINE', 'BOOST ONLINE']) assert.equal(isHealthy({ STATUS }), true, STATUS);
  for (const STATUS of ['ONBATT', 'ONLINE REPLACEBATT', 'ONLINE OVERLOAD', 'ONLINE NOBATT', 'COMMLOST', '']) assert.equal(isHealthy({ STATUS }), false, STATUS);
  assert.equal(isHealthy(null), false);
});

test('updates received while loading are kept once and in order', () => {
  const at = (timestamp: number) => ({ id: timestamp, timestamp });
  assert.deepEqual(mergeNewest([at(3), at(1)], [at(4), at(3)], item => item.id).map(item => item.id), [4, 3, 1]);
});
