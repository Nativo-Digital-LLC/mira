import http from 'http';
import type { AddressInfo } from 'net';
import { beforeAll, expect, it } from 'vitest';
import { getDueNotifications, setSetting, upsertUps } from '../src/db';
import { emitEvent } from '../src/events';
import { getAlertToggles, processQueue } from '../src/notifications';
import { startFakeMail, upsInput, waitFor } from './helpers';

const FAR_FUTURE = Date.now() + 365 * 24 * 3_600_000;
let mail: Awaited<ReturnType<typeof startFakeMail>>;
const received: { url: string; body: string }[] = [];
const emit = (type: string, extra: object = {}) => emitEvent({ upsId: 1, type, severity: 'critical', description: 'Se cayó <b>', ...extra });

beforeAll(async () => {
  mail = await startFakeMail();
  process.env.RESEND_BASE_URL = `http://127.0.0.1:${mail.port}`;
  const hook = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; }).on('end', () => { received.push({ url: req.url!, body }); res.end(); });
  });
  await new Promise<void>(resolve => { hook.listen(0, '127.0.0.1', resolve); });
  upsertUps(upsInput());
  setSetting('resend_api_key', 're_test');
  setSetting('resend_to', 'a@test.test');
  setSetting('webhook_url', `http://127.0.0.1:${(hook.address() as AddressInfo).port}/mira`);
  setSetting('webhook_format', 'ntfy');
});

it('delivers by email and ntfy, escaping HTML and keeping accents', async () => {
  emit('COMM_LOST');
  await waitFor(() => mail.sent.length === 1 && received.length === 1);
  expect(mail.sent[0].html).toContain('Se cayó &#60;b&#62;');
  expect(received[0].body).toBe('Se cayó <b>');
  expect(new URL(received[0].url, 'http://x').searchParams.get('title')).toBe('Mira: Crítico');
});

it('keeps alerts queued while the provider is down', async () => {
  mail.status = 500;
  mail.sent.length = 0;
  emit('TRANSFER_TO_BATTERY');
  await waitFor(() => getDueNotifications(FAR_FUTURE).some(item => item.attempts === 1));
  mail.status = 200;
  const { db } = await import('../src/schema');
  db.prepare('UPDATE notification_queue SET next_at = 0').run();
  await processQueue();
  expect(mail.sent).toHaveLength(1);
  expect(getDueNotifications(FAR_FUTURE)).toEqual([]);
});

it('applies cooldowns per subject and honours silenced events', async () => {
  mail.sent.length = 0;
  emit('AUTOMATION_FAILED', { subject: 1 });
  emit('AUTOMATION_FAILED', { subject: 1 });
  emit('AUTOMATION_FAILED', { subject: 2 });
  emit('AUTOMATION_FAILED', { subject: 3, alert: false });
  await waitFor(() => mail.sent.length >= 2 && !getDueNotifications(FAR_FUTURE).length);
  expect(mail.sent).toHaveLength(2);
});

it('exposes effective toggles', () => {
  setSetting('alert_push_SELF_TEST', '1');
  expect(getAlertToggles()).toMatchObject({ alert_push_SELF_TEST: '1', alert_email_SELF_TEST: '0', alert_push_AUTOMATION_EXECUTED: '1' });
});
