import Database from 'better-sqlite3';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import { beforeAll, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { getNode, setSetting } from '../src/db';
import { attachLiveUpdates } from '../src/live';
import { nodeInput, startFakeMail, upsInput, waitFor } from './helpers';

const EMAIL = 'admin@test.test';
let port: number;
let token = '';
let mail: Awaited<ReturnType<typeof startFakeMail>>;

async function call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, text, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null };
}
const login = (password: string, email = EMAIL) => call('POST', '/api/auth/login', { email, password });

beforeAll(async () => {
  mail = await startFakeMail();
  process.env.RESEND_BASE_URL = `http://127.0.0.1:${mail.port}`;
  const server = http.createServer(createApp());
  attachLiveUpdates(server);
  await new Promise<void>(resolve => { server.listen(0, resolve); });
  port = (server.address() as AddressInfo).port;
  expect((await call('POST', '/api/auth/setup', { email: EMAIL, password: 'first-password' })).status).toBe(200);
  token = (await login('first-password')).json.token;
  expect((await call('POST', '/api/ups', upsInput({ enabled: 0 }))).json.id).toBe(1);
});

it('allows a single setup', async () => {
  expect((await call('POST', '/api/auth/setup', { email: 'b@test.test', password: 'other-password' })).status).toBe(403);
});

it('requires a session on every API route', async () => {
  for (const url of ['/api/settings', '/api/nodes', '/api/ups', '/api/automations', '/api/events?ups=1', '/api/meta']) {
    expect((await call('GET', url, undefined, { authorization: '' })).status, url).toBe(401);
  }
});

it('never returns secrets and only accepts known settings', async () => {
  await call('POST', '/api/settings', { resend_api_key: 're_test', webhook_token: 'hook-secret' });
  const { text, json } = await call('GET', '/api/settings');
  expect(json.resend_api_key).toBe('••••');
  expect(text).not.toMatch(/jwt_secret|vapid_private|re_test|hook-secret/);
  expect((await call('POST', '/api/settings', { jwt_secret: 'x' })).status).toBe(400);
  await call('POST', '/api/settings', { resend_api_key: '••••' });
  expect((await import('../src/db')).getSetting('resend_api_key')).toBe('re_test');
});

it('keeps node credentials when they are not sent, masks them and encrypts them at rest', async () => {
  const created = await call('POST', '/api/nodes', nodeInput());
  expect(created.json.password).toBe('••••');
  const { password: _omitted, ...withoutPassword } = nodeInput({ id: created.json.id, name: 'renamed' });
  await call('POST', '/api/nodes', withoutPassword);
  await call('POST', '/api/nodes', { ...withoutPassword, password: '••••' });
  expect(getNode(created.json.id)).toMatchObject({ name: 'renamed', password: 'secret' });
  const raw = new Database(path.join(config.dataDir, 'ups.db'), { readonly: true });
  expect(raw.prepare('SELECT password FROM nodes WHERE id = ?').pluck().get(created.json.id)).toMatch(/^enc:v1:/);
  await call('POST', '/api/nodes', { ...withoutPassword, password: '' });
  expect(getNode(created.json.id)!.password).toBeNull();
});

it('explains why a node or UPS in use cannot be deleted', async () => {
  const node = (await call('POST', '/api/nodes', nodeInput())).json;
  const automation = {
    ups_id: 1, enabled: 1, action: 'command', command: 'x', trigger_type: 'battery_percentage', trigger_value: 5, node_id: node.id, notify: 1,
  };
  expect((await call('POST', '/api/automations', automation)).status).toBe(200);
  expect((await call('DELETE', `/api/nodes/${node.id}`)).status).toBe(409);
  expect((await call('DELETE', '/api/ups/1')).status).toBe(409);
  expect((await call('POST', '/api/automations', { ...automation, node_id: null })).status).toBe(400);
});

it.each([
  ['/api/automations', { trigger_value: 'abc' }],
  ['/api/nodes', nodeInput({ private_key: 'garbage' })],
  ['/api/nodes', nodeInput({ ups_id: 99 })],
  ['/api/ups', upsInput({ kind: 'nut' })],
  ['/api/auth/login', { email: EMAIL, password: 123 }],
])('rejects invalid input on %s without leaking internals', async (url, body) => {
  const { status, text } = await call('POST', url, body);
  expect([400, 404]).toContain(status);
  expect(text).not.toMatch(/at .*\.ts|node_modules/);
});

it('rejects invalid queries and broken JSON', async () => {
  expect((await call('GET', '/api/history?ups=1&hours=abc')).status).toBe(400);
  const broken = await fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  expect(broken.status).toBe(400);
});

it('reports the real result of a test email', async () => {
  await call('POST', '/api/settings', { resend_to: EMAIL });
  mail.status = 403;
  const failed = await call('POST', '/api/alerts/test', {});
  expect(failed.json.results[0]).toEqual({ channel: 'Correo', ok: false, message: 'domain not verified' });
  mail.status = 200;
  expect((await call('POST', '/api/alerts/test', {})).json.results[0].ok).toBe(true);
});

it('only accepts live connections with a session', async () => {
  const connect = (protocols: string[]) => new Promise<string>(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, protocols);
    ws.on('message', data => { resolve(JSON.parse(String(data)).type); ws.close(); });
    ws.on('error', () => resolve('rejected'));
  });
  expect(await connect(['mira', token])).toBe('snapshots');
  expect(await connect(['mira', 'wrong'])).toBe('rejected');
});

it('serves health publicly and metrics only with their token', async () => {
  expect((await call('GET', '/health', undefined, { authorization: '' })).json).toEqual({ status: 'ok' });
  expect((await call('GET', '/metrics')).status).toBe(401);
  expect((await call('GET', '/metrics', undefined, { authorization: 'Bearer metrics-test' })).text).toContain('# TYPE mira_ups_connected gauge');
});

it('sends reset links only to the configured address, and revokes open sessions', async () => {
  const forgot = () => call('POST', '/api/auth/forgot-password', { email: EMAIL }, { origin: 'https://evil.test', host: 'evil.test' });
  mail.sent.length = 0;
  await forgot();
  await new Promise(resolve => { setTimeout(resolve, 200); });
  expect(mail.sent).toEqual([]);

  setSetting('public_url', 'https://mira.test/');
  await forgot();
  await waitFor(() => mail.sent.length === 1);
  expect(mail.sent[0].html).not.toContain('evil.test');
  const resetToken = /https:\/\/mira\.test\/reset-password\?token=(\w+)/.exec(mail.sent[0].html)![1];

  const reset = () => call('POST', '/api/auth/reset-password', { token: resetToken, password: 'second-password' });
  expect((await reset()).status).toBe(200);
  expect((await reset()).status).toBe(400);
  expect((await call('GET', '/api/auth/me')).status).toBe(401);
  token = (await login('second-password')).json.token;
  expect((await call('GET', '/api/auth/me')).json.email).toBe(EMAIL);
});

it('blocks repeated login failures', async () => {
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await login(`wrong-${i}`, 'victim@test.test')).status);
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
  expect(statuses.slice(10)).toEqual([429, 429]);
});
