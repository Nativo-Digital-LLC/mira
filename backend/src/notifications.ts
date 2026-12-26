import { Resend } from 'resend';
import webpush from 'web-push';
import {
  enqueueNotification, getDueNotifications, getPushSubscriptions, getSetting, getUps, postponeNotification,
  removeNotification, removePushSubscription, setSetting,
  type EventSeverity, type QueuedNotification, type UPSEvent,
} from './db';
import { errorMessage, reportError } from './instrument';

const SEND_TIMEOUT_MS = 15_000;
const QUEUE_INTERVAL_MS = 15_000;
const RETRY_BASE_MS = 30_000;
const RETRY_MAX_MS = 60 * 60_000;
const GIVE_UP_AFTER_MS = 24 * 60 * 60_000;

function ensureVapidKeys(): string {
  let publicKey = getSetting('vapid_public_key');
  let privateKey = getSetting('vapid_private_key');
  if (!publicKey || !privateKey) {
    ({ publicKey, privateKey } = webpush.generateVAPIDKeys());
    setSetting('vapid_public_key', publicKey);
    setSetting('vapid_private_key', privateKey);
  }
  webpush.setVapidDetails('mailto:admin@example.com', publicKey, privateKey);
  return publicKey;
}

/** Public key browsers need to subscribe to push alerts. */
export const vapidPublicKey = ensureVapidKeys();

// ── Alert definitions ─────────────────────────────────────────────────────────

export const CHANNELS = ['email', 'push', 'webhook'] as const;
export type Channel = typeof CHANNELS[number];

interface AlertDefaults {
  email: boolean;
  push: boolean;
  /** Minutes during which a repeated alert about the same subject is dropped */
  cooldown: number;
}

const ALERTS: Record<string, AlertDefaults> = {
  TRANSFER_TO_BATTERY: { email: true, push: true, cooldown: 0 },
  TRANSFER_TO_LINE: { email: true, push: true, cooldown: 0 },
  COMM_LOST: { email: true, push: true, cooldown: 0 },
  COMM_RESTORED: { email: true, push: true, cooldown: 0 },
  BATTERY_80: { email: false, push: true, cooldown: 10 },
  BATTERY_HALF: { email: true, push: true, cooldown: 10 },
  BATTERY_LOW: { email: true, push: true, cooldown: 10 },
  BATTERY_RECOVERED: { email: true, push: true, cooldown: 10 },
  BATTERY_REPLACE: { email: true, push: true, cooldown: 60 },
  VOLTAGE_LOW: { email: true, push: true, cooldown: 5 },
  VOLTAGE_HIGH: { email: true, push: true, cooldown: 5 },
  SELF_TEST: { email: false, push: false, cooldown: 0 },
  STATUS_CHANGE: { email: false, push: false, cooldown: 10 },
  POWER_TRANSFER: { email: false, push: false, cooldown: 10 },
  NODE_SHUTDOWN: { email: true, push: true, cooldown: 1 },
  NODE_SHUTDOWN_CONFIRMED: { email: false, push: true, cooldown: 0 },
  NODE_SHUTDOWN_SKIPPED: { email: true, push: true, cooldown: 5 },
  NODE_WAKE: { email: false, push: true, cooldown: 0 },
  UPS_POWEROUT: { email: true, push: true, cooldown: 0 },
  AUTOMATION_EXECUTED: { email: false, push: true, cooldown: 0 },
  AUTOMATION_FAILED: { email: true, push: true, cooldown: 5 },
  AUTOMATION_SKIPPED: { email: true, push: true, cooldown: 5 },
};

export const ALERT_TYPES = Object.keys(ALERTS);

function defaultToggle(type: string, channel: Channel): '0' | '1' {
  return ALERTS[type][channel === 'email' ? 'email' : 'push'] ? '1' : '0'; // Webhook follows push
}

/** Returns every alert toggle with its effective value, stored or default. */
export function getAlertToggles(): Record<string, string> {
  return Object.fromEntries(ALERT_TYPES.flatMap(type => CHANNELS.map(channel => {
    const key = `alert_${channel}_${type}`;
    return [key, getSetting(key, defaultToggle(type, channel))];
  })));
}

// ── Senders: throw to retry later, throw PermanentError to give up ────────────

class PermanentError extends Error {}

/** 4xx answers will not improve by retrying, except timeouts and rate limits. */
function failWithStatus(status: number | null | undefined, message: string): never {
  const isPermanent = !!status && status >= 400 && status < 500 && status !== 408 && status !== 429;
  throw isPermanent ? new PermanentError(message) : new Error(message);
}

interface EmailPayload { subject: string; html: string; to?: string }
interface MessagePayload { title: string; body: string; severity: EventSeverity; event?: UPSEvent }

/** Sends an email through Resend. Throws with the provider's reason when it is rejected. */
export async function sendEmail({ subject, html, to }: EmailPayload): Promise<void> {
  const apiKey = getSetting('resend_api_key');
  const recipients = (to ?? getSetting('resend_to')).split(',').map(address => address.trim()).filter(Boolean);
  if (!apiKey) throw new PermanentError('falta la API key de Resend');
  if (!recipients.length) throw new PermanentError('no hay destinatarios');
  const from = getSetting('resend_from') || 'Mira <noreply@example.com>';
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Resend no respondió a tiempo')), SEND_TIMEOUT_MS);
  });
  try {
    const { error } = await Promise.race([new Resend(apiKey).emails.send({ from, to: recipients, subject, html }), timeout]);
    if (error) failWithStatus(error.statusCode, error.message);
  } finally {
    clearTimeout(timer);
  }
}

async function sendPush(endpoint: string, payload: MessagePayload): Promise<void> {
  const sub = getPushSubscriptions().find(item => item.endpoint === endpoint);
  if (!sub) return;
  try {
    await webpush.sendNotification(
      { endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify({ title: payload.title, body: payload.body }),
      { timeout: SEND_TIMEOUT_MS },
    );
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      removePushSubscription(endpoint);
      throw new PermanentError('la suscripción del navegador caducó');
    }
    failWithStatus(status, errorMessage(err));
  }
}

const NTFY_PRIORITY: Record<EventSeverity, string> = { info: '3', warning: '4', critical: '5' };

async function sendWebhook(payload: MessagePayload): Promise<void> {
  const url = getSetting('webhook_url');
  if (!url) throw new PermanentError('falta la URL del webhook');
  const token = getSetting('webhook_token');
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const target = new URL(url);
  let body = payload.body;
  if (getSetting('webhook_format') === 'ntfy') {
    // Query parameters instead of headers: headers cannot carry accents
    target.searchParams.set('title', payload.title);
    target.searchParams.set('priority', NTFY_PRIORITY[payload.severity]);
  } else {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(payload);
  }
  // A redirect could lead the token and the alert to an address nobody chose
  const response = await fetch(target, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  if (!response.ok) failWithStatus(response.status, `el servidor respondió ${response.status}`);
}

// ── Queue: alerts survive restarts and Internet outages ───────────────────────

async function deliver(item: QueuedNotification): Promise<void> {
  const payload = JSON.parse(item.payload);
  if (item.channel === 'email') await sendEmail(payload);
  else if (item.channel === 'push') await sendPush(item.target ?? '', payload);
  else await sendWebhook(payload);
}

async function deliverOrPostpone(item: QueuedNotification): Promise<void> {
  try {
    await deliver(item);
    removeNotification(item.id);
  } catch (err) {
    const expired = Date.now() - item.created_at > GIVE_UP_AFTER_MS;
    if (err instanceof PermanentError || expired) {
      removeNotification(item.id);
      console.error(`[Alertas] ${item.channel} descartada: ${errorMessage(err)}`);
    } else {
      postponeNotification(item.id, Date.now() + Math.min(RETRY_BASE_MS * 2 ** item.attempts, RETRY_MAX_MS));
      console.warn(`[Alertas] ${item.channel} se reintentará: ${errorMessage(err)}`);
    }
  }
}

let processing = false;

/** Sends every queued alert that is due. Failed ones are retried for up to 24 hours. */
export async function processQueue(): Promise<void> {
  if (processing) return;
  processing = true;
  try {
    for (let due = getDueNotifications(Date.now()); due.length; due = getDueNotifications(Date.now())) {
      await Promise.all(due.map(deliverOrPostpone));
    }
  } catch (err) {
    reportError('Cola de alertas', err);
  } finally {
    processing = false;
  }
}

/** Starts the periodic delivery of queued alerts. */
export function startNotificationWorker(): NodeJS.Timeout {
  void processQueue();
  return setInterval(processQueue, QUEUE_INTERVAL_MS);
}

// ── Building alerts ───────────────────────────────────────────────────────────

const SEVERITY_LABELS: Record<EventSeverity, string> = { info: 'Información', warning: 'Advertencia', critical: 'Crítico' };

/** Escapes text for safe use inside HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

function buildEventHtml(event: UPSEvent, upsName: string): string {
  const rows = [
    ['UPS', upsName],
    ['Severidad', SEVERITY_LABELS[event.severity]],
    ['Detalle', event.value ?? ''],
    ['Hora', new Date(event.timestamp).toLocaleString('es-DO')],
  ].filter(([, value]) => value);
  return `<div style="font-family: sans-serif; padding: 20px;">
    <h2>${escapeHtml(event.description)}</h2>
    ${rows.map(([label, value]) => `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`).join('')}
    <p style="color:#666; font-size:12px;">Enviado por Mira</p>
  </div>`;
}

const lastAlertAt = new Map<string, number>();

/** Queues the alerts of an event on each enabled channel. */
export function notify(event: UPSEvent, subject: string | number = ''): void {
  const alert = ALERTS[event.type];
  if (!alert) return;
  const key = `${event.type}:${event.ups_id}:${subject}`;
  if (Date.now() - (lastAlertAt.get(key) ?? 0) < alert.cooldown * 60_000) return;
  lastAlertAt.set(key, Date.now());

  const toggles = getAlertToggles();
  const isOn = (channel: Channel) => toggles[`alert_${channel}_${event.type}`] === '1';
  const label = SEVERITY_LABELS[event.severity];
  const message = JSON.stringify({ title: `Mira: ${label}`, body: event.description, severity: event.severity, event } satisfies MessagePayload);

  if (isOn('email') && getSetting('resend_api_key')) {
    const html = buildEventHtml(event, getUps(event.ups_id)?.name ?? '');
    enqueueNotification('email', null, JSON.stringify({ subject: `[${label}] ${event.description}`, html } satisfies EmailPayload));
  }
  if (isOn('push')) {
    for (const sub of getPushSubscriptions()) enqueueNotification('push', sub.endpoint, message);
  }
  if (isOn('webhook') && getSetting('webhook_url')) enqueueNotification('webhook', null, message);
  void processQueue();
}

/** Sends a test through every configured channel and reports what really happened. */
export async function sendTestAlert(): Promise<{ channel: string; ok: boolean; message: string }[]> {
  const attempt = async (channel: string, isConfigured: boolean, send: () => Promise<unknown>) => {
    if (!isConfigured) return { channel, ok: false, message: 'sin configurar' };
    try {
      await send();
      return { channel, ok: true, message: 'enviado' };
    } catch (err) {
      return { channel, ok: false, message: errorMessage(err) };
    }
  };
  const payload: MessagePayload = { title: 'Mira: prueba', body: 'Alerta de prueba', severity: 'info' };
  const subs = getPushSubscriptions();
  return Promise.all([
    attempt('Correo', !!getSetting('resend_api_key'), () => sendEmail({ subject: 'Alerta de prueba de Mira', html: '<p>El correo de Mira funciona.</p>' })),
    attempt('Push', subs.length > 0, () => Promise.all(subs.map(sub => sendPush(sub.endpoint, payload)))),
    attempt('Webhook', !!getSetting('webhook_url'), () => sendWebhook(payload)),
  ]);
}
