import Database from 'better-sqlite3';
import http from 'http';
import net, { type AddressInfo } from 'net';
import path from 'path';
import { beforeAll, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app';
import { announceSetupCode } from '../src/auth';
import { config } from '../src/config';
import { getNode, getSetting, getUps, setSetting, upsertUps } from '../src/db';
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
  const logged = vi.spyOn(console, 'log');
  announceSetupCode();
  const code = /: (\w+)$/.exec(String(logged.mock.lastCall))![1];
  logged.mockRestore();
  mail = await startFakeMail();
  process.env.RESEND_BASE_URL = `http://127.0.0.1:${mail.port}`;
  const server = http.createServer(createApp());
  attachLiveUpdates(server);
  await new Promise<void>(resolve => { server.listen(0, resolve); });
  port = (server.address() as AddressInfo).port;
  expect((await call('POST', '/api/auth/setup', { email: EMAIL, password: 'first-password', code: 'WRONG' })).status).toBe(400);
  expect((await call('POST', '/api/auth/setup', { email: EMAIL, password: 'first-password', code })).status).toBe(200);
  token = (await login('first-password')).json.token;
  expect((await call('POST', '/api/ups', upsInput({ enabled: 0 }))).json.id).toBe(1);
});

it('allows a single setup', async () => {
  expect((await call('POST', '/api/auth/setup', { email: 'b@test.test', password: 'other-password', code: 'X' })).status).toBe(403);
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

it('does not hand a stored credential to a new address', async () => {
  const node = (await call('POST', '/api/nodes', nodeInput())).json;
  const { password: _omitted, ...moved } = nodeInput({ id: node.id, host: '127.0.0.9' });
  expect((await call('POST', '/api/nodes', moved)).status).toBe(400);
  expect((await call('POST', '/api/nodes', { ...moved, password: '••••' })).status).toBe(400);
  expect(getNode(node.id)!.host).toBe('127.0.0.1');
  expect((await call('POST', '/api/nodes', { ...moved, password: 'new' })).status).toBe(200);

  const ups = (await call('POST', '/api/ups', { ...upsInput({ enabled: 0 }), password: 'nut-secret' })).json;
  expect((await call('POST', '/api/ups', { ...ups, host: '127.0.0.9' })).status).toBe(400);
  expect(getUps(ups.id)!.host).toBe('127.0.0.1');

  await call('POST', '/api/settings', { webhook_url: 'https://a.test/x', webhook_token: 'hook-secret' });
  expect((await call('POST', '/api/settings', { webhook_url: 'https://a.test/y' })).status).toBe(200);
  await call('POST', '/api/settings', { webhook_url: '' });
  expect((await call('POST', '/api/settings', { webhook_url: 'https://evil.test' })).status).toBe(400);
  expect(getSetting('webhook_url')).toBe('');
});

it('rejects text typed next to the mask of a secret', async () => {
  expect((await call('POST', '/api/nodes', nodeInput({ password: '••••new' }))).status).toBe(400);
  expect((await call('POST', '/api/settings', { resend_api_key: 're_x••••' })).status).toBe(400);
});

it('measures passwords in bytes, like bcrypt', async () => {
  const change = (password: string) => call('POST', '/api/auth/change-password', { current: 'wrong', password });
  expect((await change('ñ'.repeat(60))).text).toContain('demasiado larga');
  expect((await change('ñ'.repeat(36))).text).toContain('contraseña actual');
});

it('only links automations with nodes of the same UPS', async () => {
  const other = (await call('POST', '/api/ups', upsInput({ enabled: 0 }))).json;
  const node = (await call('POST', '/api/nodes', nodeInput())).json;
  const automation = { ups_id: other.id, enabled: 1, action: 'command', command: 'x', trigger_type: 'battery_percentage', trigger_value: 5, node_id: node.id, notify: 1 };
  expect((await call('POST', '/api/automations', automation)).status).toBe(400);
  expect((await call('POST', '/api/automations', { ...automation, ups_id: 1 })).status).toBe(200);
  expect((await call('POST', '/api/nodes', { ...node, ups_id: other.id })).status).toBe(409);
});

it('logs who changed what, without values', async () => {
  const logged = vi.spyOn(console, 'log');
  await call('POST', '/api/settings', { resend_to: 'private@test.test' });
  await login('wrong-password-x');
  const lines = logged.mock.calls.map(String).filter(line => line.startsWith('[AUDIT]'));
  logged.mockRestore();
  expect(lines[0]).toMatch(/POST \/api\/settings → 200 \(usuario 1, .*127\.0\.0\.1\)/);
  expect(lines[1]).toMatch(/login → 401 \(sin sesión/);
  expect(lines.join()).not.toMatch(/private@|wrong-password/);
});

it('survives clients that hang up during a rejected live connection', async () => {
  const request = 'GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n';
  for (let i = 0; i < 300; i++) {
    await new Promise<void>(resolve => {
      const socket = net.connect(port, '127.0.0.1', () => socket.write(request, () => { socket.resetAndDestroy(); }));
      socket.on('error', () => {});
      socket.on('close', () => resolve());
    });
  }
  expect((await call('GET', '/health')).status).toBe(200);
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

it('changes the password and closes the other sessions', async () => {
  const old = token;
  const wrong = await call('POST', '/api/auth/change-password', { current: 'nope', password: 'third-password' });
  expect(wrong.status).toBe(400);
  token = (await call('POST', '/api/auth/change-password', { current: 'second-password', password: 'third-password' })).json.token;
  expect((await call('GET', '/api/auth/me')).status).toBe(200);
  expect((await call('GET', '/api/auth/me', undefined, { authorization: `Bearer ${old}` })).status).toBe(401);
  const before = token;
  token = (await call('POST', '/api/auth/revoke-sessions')).json.token;
  expect((await call('GET', '/api/auth/me')).status).toBe(200);
  expect((await call('GET', '/api/auth/me', undefined, { authorization: `Bearer ${before}` })).status).toBe(401);
});

it('blocks repeated login failures', async () => {
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await login(`wrong-${i}`, 'victim@test.test')).status);
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
  expect(statuses.slice(10)).toEqual([429, 429]);
});

/** A server of its own, so that these requests do not use up the limits of the others. */
async function listenApp() {
  const server = http.createServer(createApp()).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

it('sees the real client behind trusted proxies, and only behind those', async () => {
  config.trustedProxies = ['10.0.0.0/8'];
  const url = await listenApp();
  config.trustedProxies = [];
  const logged = vi.spyOn(console, 'log');
  for (const chain of ['203.0.113.7, 10.0.0.5', '203.0.113.7, 198.51.100.9']) {
    await fetch(`${url}/api/settings`, { method: 'POST', headers: { 'x-forwarded-for': chain } });
  }
  const lines = logged.mock.calls.map(String).filter(line => line.startsWith('[AUDIT]'));
  logged.mockRestore();
  expect(lines[0]).toContain('203.0.113.7');
  expect(lines[1]).toContain('198.51.100.9');
});

it('does not follow webhook redirects', async () => {
  let isReached = false;
  const target = http.createServer((_req, res) => { isReached = true; res.end(); }).listen(0, '127.0.0.1');
  await new Promise(resolve => target.once('listening', resolve));
  const hook = http.createServer((_req, res) => res.writeHead(307, { location: `http://127.0.0.1:${(target.address() as AddressInfo).port}` }).end()).listen(0, '127.0.0.1');
  await new Promise(resolve => hook.once('listening', resolve));
  setSetting('webhook_url', `http://127.0.0.1:${(hook.address() as AddressInfo).port}`);
  setSetting('webhook_token', '');
  const { results } = (await call('POST', '/api/alerts/test')).json;
  setSetting('webhook_url', '');
  expect(results.some((result: { ok: boolean; message: string }) => !result.ok && result.message !== 'sin configurar')).toBe(true);
  expect(isReached).toBe(false);
});

it('keeps one metric per line whatever the name of the UPS', async () => {
  const { renderMetrics } = await import('../src/metrics');
  const { startMonitors } = await import('../src/monitor');
  upsertUps({ ...upsInput({ enabled: 1 }), name: 'a\n"b"' } as Parameters<typeof upsertUps>[0]);
  startMonitors();
  expect(renderMetrics()).toContain('a\\n\\"b\\"');
});
