import express, { type Response } from 'express';
import { getPublicUrl } from './auth';
import { config } from './config';
import {
  addPushSubscription, deleteAutomation, deleteNode, deleteUps, getAutomation, getAutomations, getEvents, getHistory, getHourlyHistory,
  getNode, getNodes, getSetting, getUps, getUpsList, isNodeInUse, isNodeUsedByOtherUps, isUpsInUse, keepsSecret,
  removePushSubscription, setNodeHostKey,
  setSetting, upsertAutomation, upsertNode, upsertUps, SECRET_SETTINGS, type SwarmNode, type Ups,
} from './db';
import { errorMessage } from './instrument';
import { getSnapshots, restartMonitor } from './monitor';
import { ALERT_TYPES, getAlertToggles, sendTestAlert, vapidPublicKey } from './notifications';
import {
  automationSchema, eventsQuery, historyQuery, idParam, nodeSchema, settingsSchema, subscriptionSchema,
  unsubscribeSchema, upsQuery, upsSchema, validateBody,
} from './schemas';
import { SECRET_MASK } from './secrets';
import { simulateSequence } from './shutdown';
import { findPrivateKeyProblem, formatFingerprint, testConnection } from './ssh';
import { sendWake } from './wake';

const RAW_HISTORY_HOURS = 24;
const HOUR_MS = 60 * 60_000;

/** Routes that require a session. */
export const apiRouter = express.Router();

const mask = (secret: string | null) => (secret ? SECRET_MASK : null);
const toClientUps = (ups: Ups) => ({ ...ups, password: mask(ups.password) });
const toClientNode = (node: SwarmNode) => ({
  ...node, password: mask(node.password), private_key: mask(node.private_key), host_key: node.host_key && formatFingerprint(node.host_key),
});

/** Otherwise a stolen session could have Mira hand a stored credential to another machine. */
const SECRET_NEEDED = 'Al cambiar la dirección hay que volver a escribir la contraseña o el token guardado.';

function sendNotFound(res: Response, what: string): void {
  res.status(404).json({ error: `${what} no existe` });
}

// ── UPS ───────────────────────────────────────────────────────────────────────

apiRouter.get('/meta', (_req, res) => {
  res.json({ inDocker: config.inDocker, publicUrlFromEnv: !!config.publicUrl, hasPublicUrl: !!getPublicUrl() });
});

apiRouter.get('/ups', (_req, res) => {
  res.json(getUpsList().map(toClientUps));
});

apiRouter.post('/ups', validateBody(upsSchema), (req, res) => {
  const stored = req.body.id ? getUps(req.body.id) : undefined;
  const isMoved = !!stored && !stored.from_env
    && (stored.host !== req.body.host || stored.port !== req.body.port || stored.kind !== req.body.kind);
  if (isMoved && stored.password && keepsSecret(req.body.password)) {
    res.status(400).json({ error: SECRET_NEEDED });
    return;
  }
  const ups = upsertUps(req.body);
  if (!ups) return sendNotFound(res, 'El UPS');
  restartMonitor(ups.id);
  res.json(toClientUps(ups));
});

apiRouter.delete('/ups/:id', (req, res) => {
  const id = idParam.parse(req.params.id);
  const ups = getUps(id);
  if (!ups) return sendNotFound(res, 'El UPS');
  if (ups.from_env) {
    res.status(409).json({ error: 'Este UPS viene de UPS_IP. Quita esa variable y reinicia para poder eliminarlo.' });
    return;
  }
  if (isUpsInUse(id)) {
    res.status(409).json({ error: 'El UPS tiene nodos o automatizaciones. Elimínalos o muévelos primero.' });
    return;
  }
  deleteUps(id);
  restartMonitor(id);
  res.json({ ok: true });
});

apiRouter.post('/ups/:id/simulate', async (req, res) => {
  const id = idParam.parse(req.params.id);
  if (!getUps(id)) return sendNotFound(res, 'El UPS');
  res.json(await simulateSequence(id));
});

// ── Readings ──────────────────────────────────────────────────────────────────

apiRouter.get('/status', (req, res) => {
  const { ups } = upsQuery.parse(req.query);
  const snapshot = getSnapshots().find(item => item.upsId === ups);
  if (!snapshot) return sendNotFound(res, 'El UPS');
  res.json(snapshot);
});

apiRouter.get('/history', (req, res) => {
  const { ups, hours } = historyQuery.parse(req.query);
  if (!getUps(ups)) return sendNotFound(res, 'El UPS');
  const since = Date.now() - hours * HOUR_MS;
  res.json(hours <= RAW_HISTORY_HOURS ? getHistory(ups, since) : getHourlyHistory(ups, since));
});

apiRouter.get('/events', (req, res) => {
  const { ups, limit } = eventsQuery.parse(req.query);
  if (!getUps(ups)) return sendNotFound(res, 'El UPS');
  res.json(getEvents(ups, limit));
});

// ── Settings ──────────────────────────────────────────────────────────────────

const VISIBLE_SETTINGS: Record<string, string> = {
  resend_api_key: '', resend_from: '', resend_to: '', webhook_url: '', webhook_format: 'json', webhook_token: '',
  public_url: '', automation_enabled: '0', shutdown_wait_seconds: '120', command_timeout_seconds: '300', wol_min_charge: '50', wol_broadcast: '',
};

apiRouter.get('/settings', (_req, res) => {
  const settings = Object.entries(VISIBLE_SETTINGS).map(([key, fallback]) => {
    const value = getSetting(key, fallback);
    return [key, value && SECRET_SETTINGS.has(key) ? SECRET_MASK : value];
  });
  res.json({ ...Object.fromEntries(settings), ...getAlertToggles() });
});

apiRouter.post('/settings', validateBody(settingsSchema), (req, res) => {
  const { webhook_url: url, webhook_token: webhookToken } = req.body;
  const originOf = (address: string) => (address ? new URL(address).origin : '');
  const isWebhookMoved = !!url && originOf(url) !== originOf(getSetting('webhook_url'));
  if (isWebhookMoved && getSetting('webhook_token') && keepsSecret(webhookToken)) {
    res.status(400).json({ error: SECRET_NEEDED });
    return;
  }
  for (const [key, value] of Object.entries(req.body as Record<string, string | undefined>)) {
    if (value === undefined || value === SECRET_MASK) continue;
    setSetting(key, value);
  }
  res.json({ ok: true });
});

// ── Nodes ─────────────────────────────────────────────────────────────────────

apiRouter.get('/nodes', (_req, res) => {
  res.json(getNodes().map(toClientNode));
});

apiRouter.post('/nodes', validateBody(nodeSchema), (req, res) => {
  const { ups_id: upsId, private_key: privateKey } = req.body;
  if (!getUps(upsId)) return sendNotFound(res, 'El UPS');
  const keyProblem = privateKey && privateKey !== SECRET_MASK ? findPrivateKeyProblem(privateKey) : null;
  if (keyProblem) {
    res.status(400).json({ error: keyProblem });
    return;
  }
  const stored = req.body.id ? getNode(req.body.id) : undefined;
  const isMoved = !!stored && (stored.host !== req.body.host || stored.port !== req.body.port);
  if (isMoved && stored.password && keepsSecret(req.body.password)) {
    res.status(400).json({ error: SECRET_NEEDED });
    return;
  }
  if (stored && isNodeUsedByOtherUps(stored.id, upsId)) {
    res.status(409).json({ error: 'El nodo tiene automatizaciones de otro UPS. Elimínalas o cámbialas primero.' });
    return;
  }
  const node = upsertNode(req.body);
  if (!node) return sendNotFound(res, 'El nodo');
  res.json(toClientNode(node));
});

apiRouter.delete('/nodes/:id', (req, res) => {
  const id = idParam.parse(req.params.id);
  if (!getNode(id)) return sendNotFound(res, 'El nodo');
  if (isNodeInUse(id)) {
    res.status(409).json({ error: 'El nodo tiene automatizaciones. Elimínalas o cámbialas de nodo primero.' });
    return;
  }
  deleteNode(id);
  res.json({ ok: true });
});

apiRouter.post('/nodes/:id/test-ssh', async (req, res) => {
  const node = getNode(idParam.parse(req.params.id));
  if (!node) return sendNotFound(res, 'El nodo');
  res.json(await testConnection(node));
});

apiRouter.post('/nodes/:id/forget-host-key', (req, res) => {
  const id = idParam.parse(req.params.id);
  if (!getNode(id)) return sendNotFound(res, 'El nodo');
  setNodeHostKey(id, null);
  res.json({ ok: true });
});

apiRouter.post('/nodes/:id/wake', async (req, res) => {
  const node = getNode(idParam.parse(req.params.id));
  if (!node) return sendNotFound(res, 'El nodo');
  if (!node.mac) {
    res.status(400).json({ error: 'El nodo no tiene dirección MAC' });
    return;
  }
  try {
    await sendWake(node);
    res.json({ ok: true });
  } catch (err) {
    res.status(502).json({ error: `No se pudo enviar el paquete: ${errorMessage(err)}` });
  }
});

// ── Automations ───────────────────────────────────────────────────────────────

apiRouter.get('/automations', (_req, res) => {
  res.json(getAutomations());
});

apiRouter.post('/automations', validateBody(automationSchema), (req, res) => {
  const { ups_id: upsId, action, node_id: nodeId } = req.body;
  if (!getUps(upsId)) return sendNotFound(res, 'El UPS');
  if (action === 'command' && nodeId === null && config.inDocker) {
    res.status(400).json({ error: 'Dentro de Docker no se puede controlar el equipo anfitrión. Elige un nodo.' });
    return;
  }
  if (nodeId !== null) {
    const node = getNode(nodeId);
    if (!node) return sendNotFound(res, 'El nodo');
    // Mira would turn it back on as soon as its own UPS had power, in the middle of the outage
    if (node.ups_id !== upsId) {
      res.status(400).json({ error: 'El nodo está conectado a otro UPS. Elige uno de este UPS.' });
      return;
    }
  }
  const automation = upsertAutomation(req.body);
  if (!automation) return sendNotFound(res, 'La automatización');
  res.json(automation);
});

apiRouter.delete('/automations/:id', (req, res) => {
  const id = idParam.parse(req.params.id);
  if (!getAutomation(id)) return sendNotFound(res, 'La automatización');
  deleteAutomation(id);
  res.json({ ok: true });
});

// ── Alerts ────────────────────────────────────────────────────────────────────

apiRouter.get('/push/vapid-public-key', (_req, res) => {
  res.json({ publicKey: vapidPublicKey });
});

apiRouter.post('/push/subscribe', validateBody(subscriptionSchema), (req, res) => {
  const { endpoint, keys } = req.body;
  addPushSubscription({ endpoint, p256dh: keys.p256dh, auth: keys.auth, created_at: Date.now() });
  res.json({ ok: true });
});

apiRouter.delete('/push/unsubscribe', validateBody(unsubscribeSchema), (req, res) => {
  removePushSubscription(req.body.endpoint);
  res.json({ ok: true });
});

apiRouter.get('/alerts/types', (_req, res) => {
  res.json(ALERT_TYPES);
});

apiRouter.post('/alerts/test', async (_req, res) => {
  res.json({ results: await sendTestAlert() });
});
