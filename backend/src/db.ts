import { db } from './schema';
import { decryptSecret, encryptSecret, hasSpareKeyFile, needsEncryption, SECRET_MASK } from './secrets';

const HOUR_MS = 60 * 60_000;
const RAW_HISTORY_MS = 48 * HOUR_MS;
const LONG_RETENTION_MS = 365 * 24 * HOUR_MS;
const MAX_EVENTS = 10_000;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Ups {
  id: number;
  name: string;
  kind: 'apcupsd' | 'nut';
  host: string;
  port: number;
  ups_name: string | null;
  username: string | null;
  password: string | null;
  enabled: number;
  /** 1 when host and port come from UPS_IP / UPS_PORT */
  from_env: number;
  on_battery_since: number | null;
}

export interface HistoryEntry {
  ups_id: number;
  timestamp: number;
  bcharge: number | null;
  loadpct: number | null;
  linev: number | null;
  battv: number | null;
  timeleft: number | null;
  status: string;
}

export interface HourlyEntry extends Omit<HistoryEntry, 'status'> {
  bcharge_min: number | null;
  linev_min: number | null;
  linev_max: number | null;
  online_ratio: number;
}

export type EventSeverity = 'info' | 'warning' | 'critical';

export interface UPSEvent {
  id: number;
  ups_id: number;
  timestamp: number;
  type: string;
  severity: EventSeverity;
  description: string;
  value?: string | null;
}

export interface PushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at: number;
}

export interface SwarmNode {
  id: number;
  ups_id: number;
  name: string;
  host: string;
  port: number;
  user: string;
  private_key: string | null;
  password: string | null;
  shutdown_cmd: string;
  ups_cmd: string | null;
  node_order: number;
  enabled: number;
  mac: string | null;
  host_key: string | null;
  /** 1 on the machine where Mira itself runs */
  runs_mira: number;
  shutdown_at: number | null;
}

/** Node fields a client may write. Credentials left undefined or masked keep their stored value. */
export interface NodeInput {
  id?: number;
  ups_id: number;
  name: string;
  host: string;
  port: number;
  user: string;
  private_key?: string | null;
  password?: string | null;
  shutdown_cmd: string;
  ups_cmd?: string | null;
  node_order: number;
  enabled: number;
  mac?: string | null;
  runs_mira?: number;
}

export type AutomationTriggerType = 'time_since_outage' | 'battery_time_remaining' | 'battery_percentage';

export interface Automation {
  id: number;
  ups_id: number;
  enabled: number;
  action: 'command' | 'shutdown_sequence';
  command: string;
  trigger_type: AutomationTriggerType;
  trigger_value: number;
  node_id: number | null;
  notify: number;
}

export type AutomationInput = Omit<Automation, 'id'> & { id?: number };

export interface User {
  id: number;
  email: string;
  password_hash: string;
  reset_token: string | null;
  reset_token_expires: number | null;
  token_version: number;
}

export interface QueuedNotification {
  id: number;
  channel: string;
  target: string | null;
  payload: string;
  attempts: number;
  next_at: number;
  created_at: number;
}

// ── Secret helpers ────────────────────────────────────────────────────────────

/** Settings that are encrypted at rest and never sent to clients. */
export const SECRET_SETTINGS = new Set(['jwt_secret', 'vapid_private_key', 'resend_api_key', 'webhook_token']);

/** True when the client left the credential untouched. */
export function keepsSecret(incoming: string | null | undefined): boolean {
  return incoming === undefined || incoming === SECRET_MASK;
}

/** Resolves an incoming credential: undefined or masked keeps the stored one, empty clears it. */
function resolveSecret(incoming: string | null | undefined, stored: string | null): string | null {
  if (keepsSecret(incoming)) return stored;
  return incoming ? encryptSecret(incoming) : null;
}

/** Encrypts plaintext secrets from 1.x, and those written with a key that was replaced since. */
function encryptPendingSecrets(): void {
  let changed = 0;
  let unreadable = 0;
  const encryptColumn = (table: string, key: string, column: string, where = '1=1') => {
    const rows = db.prepare<[], { key: string | number; value: string | null }>(
      `SELECT ${key} AS key, ${column} AS value FROM ${table} WHERE ${where}`,
    ).all();
    for (const row of rows) {
      if (!row.value || !needsEncryption(row.value)) continue;
      const plain = decryptSecret(row.value);
      if (plain === null) {
        unreadable++;
        continue;
      }
      db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`).run(encryptSecret(plain), row.key);
      changed++;
    }
  };
  db.transaction(() => {
    encryptColumn('nodes', 'id', 'password');
    encryptColumn('nodes', 'id', 'private_key');
    encryptColumn('ups', 'id', 'password');
    encryptColumn('settings', 'key', 'value', `key IN (${[...SECRET_SETTINGS].map(k => `'${k}'`).join(',')})`);
  })();
  if (changed) {
    db.exec('VACUUM'); // Drop pages that still hold the plaintext
    console.log(`[Secrets] ${changed} secreto(s) cifrado(s)`);
  }
  if (hasSpareKeyFile() && !unreadable) {
    console.log('[Secrets] Todo está cifrado con ENCRYPTION_KEY: guarda una copia de esa clave y borra secret.key');
  }
}

encryptPendingSecrets();

// ── UPS ───────────────────────────────────────────────────────────────────────

function decryptUps(row: Ups): Ups {
  return { ...row, password: row.password && decryptSecret(row.password) };
}

/** Lists every configured UPS, with decrypted passwords. */
export function getUpsList(): Ups[] {
  return db.prepare<[], Ups>('SELECT * FROM ups ORDER BY id').all().map(decryptUps);
}

export function getUps(id: number): Ups | undefined {
  const row = db.prepare<[number], Ups>('SELECT * FROM ups WHERE id = ?').get(id);
  return row && decryptUps(row);
}

export type UpsInput = Pick<Ups, 'name' | 'kind' | 'host' | 'port' | 'ups_name' | 'username' | 'enabled'> & {
  id?: number;
  password?: string | null;
};

/** Creates or updates a UPS. The address of an env-defined UPS cannot be changed here. */
export function upsertUps(input: UpsInput): Ups | undefined {
  const { id, ...fields } = input;
  if (!id) {
    const info = db.prepare(`
      INSERT INTO ups (name, kind, host, port, ups_name, username, password, enabled)
      VALUES (@name, @kind, @host, @port, @ups_name, @username, @password, @enabled)
    `).run({ ...fields, password: resolveSecret(input.password, null) });
    return getUps(Number(info.lastInsertRowid));
  }
  const stored = db.prepare<[number], Ups>('SELECT * FROM ups WHERE id = ?').get(id);
  if (!stored) return undefined;
  const address = stored.from_env ? { kind: stored.kind, host: stored.host, port: stored.port } : {};
  db.prepare(`
    UPDATE ups SET name=@name, kind=@kind, host=@host, port=@port, ups_name=@ups_name,
      username=@username, password=@password, enabled=@enabled WHERE id=@id
  `).run({ ...fields, ...address, id, password: resolveSecret(input.password, stored.password) });
  return getUps(id);
}

/** Keeps the UPS defined by environment variables in sync with them. */
export function syncEnvUps(host: string, port: number): void {
  const stored = db.prepare<[], Ups>('SELECT * FROM ups WHERE from_env = 1').get();
  if (!host) {
    // The variable was removed: the UPS stays, but becomes editable
    if (stored) db.prepare('UPDATE ups SET from_env = 0 WHERE id = ?').run(stored.id);
  } else if (stored) {
    db.prepare('UPDATE ups SET host = ?, port = ? WHERE id = ?').run(host, port, stored.id);
  } else {
    const same = db.prepare<[string, number], Ups>("SELECT * FROM ups WHERE kind = 'apcupsd' AND host = ? AND port = ?").get(host, port);
    if (same) db.prepare('UPDATE ups SET from_env = 1 WHERE id = ?').run(same.id);
    else db.prepare("INSERT INTO ups (name, kind, host, port, from_env) VALUES ('UPS principal', 'apcupsd', ?, ?, 1)").run(host, port);
  }
}

/** True when nodes or automations still reference the UPS. */
export function isUpsInUse(id: number): boolean {
  return !!db.prepare('SELECT 1 FROM nodes WHERE ups_id = @id UNION ALL SELECT 1 FROM automations WHERE ups_id = @id LIMIT 1').get({ id });
}

/** Deletes a UPS together with its history and events. */
export function deleteUps(id: number): void {
  db.transaction(() => {
    for (const table of ['history', 'history_hourly', 'events']) {
      db.prepare(`DELETE FROM ${table} WHERE ups_id = ?`).run(id);
    }
    db.prepare('DELETE FROM ups WHERE id = ?').run(id);
  })();
}

/** Persists when the current outage began, so a restart does not lose it. */
export function setOnBatterySince(id: number, since: number | null): void {
  db.prepare('UPDATE ups SET on_battery_since = ? WHERE id = ?').run(since, id);
}

// ── History ───────────────────────────────────────────────────────────────────

const insertHistory = db.prepare<HistoryEntry>(`
  INSERT INTO history (ups_id, timestamp, bcharge, loadpct, linev, battv, timeleft, status)
  VALUES (@ups_id, @timestamp, @bcharge, @loadpct, @linev, @battv, @timeleft, @status)
`);

/** Saves a one-minute history snapshot. */
export function saveHistory(entry: HistoryEntry): void {
  insertHistory.run(entry);
}

/** Returns one-minute snapshots newer than `sinceMs`, oldest first. */
export function getHistory(upsId: number, sinceMs: number): HistoryEntry[] {
  return db.prepare<[number, number], HistoryEntry>(
    'SELECT * FROM history WHERE ups_id = ? AND timestamp >= ? ORDER BY timestamp ASC',
  ).all(upsId, sinceMs);
}

/** Returns hourly averages newer than `sinceMs`, oldest first. */
export function getHourlyHistory(upsId: number, sinceMs: number): HourlyEntry[] {
  return db.prepare<[number, number], HourlyEntry>(
    'SELECT * FROM history_hourly WHERE ups_id = ? AND timestamp >= ? ORDER BY timestamp ASC',
  ).all(upsId, sinceMs);
}

export function getLastHistoryTimestamp(upsId: number): number | null {
  return db.prepare<[number], { ts: number | null }>(
    'SELECT MAX(timestamp) AS ts FROM history WHERE ups_id = ?',
  ).get(upsId)?.ts ?? null;
}

/** Aggregates raw history into hourly rows, then applies the retention limits. */
export function rollUpAndPrune(now = Date.now()): void {
  // Cut on an hour boundary: a half-pruned hour would overwrite its own aggregate
  const rawCutoff = Math.floor((now - RAW_HISTORY_MS) / HOUR_MS) * HOUR_MS;
  const longCutoff = now - LONG_RETENTION_MS;
  db.transaction(() => {
    db.prepare(`
      INSERT OR REPLACE INTO history_hourly
      SELECT ups_id, (timestamp / ${HOUR_MS}) * ${HOUR_MS}, AVG(bcharge), MIN(bcharge), AVG(loadpct),
        AVG(linev), MIN(linev), MAX(linev), AVG(battv), AVG(timeleft),
        AVG(CASE WHEN status LIKE '%ONLINE%' THEN 1.0 ELSE 0.0 END)
      FROM history GROUP BY 1, 2
    `).run();
    db.prepare('DELETE FROM history WHERE timestamp < ?').run(rawCutoff);
    db.prepare('DELETE FROM history_hourly WHERE timestamp < ?').run(longCutoff);
    db.prepare('DELETE FROM events WHERE timestamp < ?').run(longCutoff);
    db.prepare('DELETE FROM events WHERE id <= (SELECT MAX(id) FROM events) - ?').run(MAX_EVENTS);
  })();
}

// ── Events ────────────────────────────────────────────────────────────────────

/** Saves an event and returns it with its id. */
export function saveEvent(event: Omit<UPSEvent, 'id'>): UPSEvent {
  const info = db.prepare(`
    INSERT INTO events (ups_id, timestamp, type, severity, description, value)
    VALUES (@ups_id, @timestamp, @type, @severity, @description, @value)
  `).run({ ...event, value: event.value ?? null });
  return { ...event, id: Number(info.lastInsertRowid) };
}

/** Returns the latest events of a UPS, newest first. */
export function getEvents(upsId: number, limit = 200): UPSEvent[] {
  return db.prepare<[number, number], UPSEvent>(
    'SELECT * FROM events WHERE ups_id = ? ORDER BY id DESC LIMIT ?',
  ).all(upsId, limit);
}

/** Finds the most recent event among the given types. */
export function getLastEventOf(upsId: number, ...types: string[]): UPSEvent | undefined {
  return db.prepare<(string | number)[], UPSEvent>(
    `SELECT * FROM events WHERE ups_id = ? AND type IN (${types.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`,
  ).get(upsId, ...types);
}

// ── Settings ──────────────────────────────────────────────────────────────────

/** Reads a setting, decrypting it when needed. */
export function getSetting(key: string, defaultValue = ''): string {
  const row = db.prepare<[string], { value: string | null }>('SELECT value FROM settings WHERE key = ?').get(key);
  if (row?.value == null) return defaultValue;
  return decryptSecret(row.value) ?? defaultValue;
}

/** Writes a setting, encrypting it when it is a secret. */
export function setSetting(key: string, value: string): void {
  const stored = value && SECRET_SETTINGS.has(key) ? encryptSecret(value) : value;
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, stored);
}

// ── Push subscriptions ────────────────────────────────────────────────────────

export function getPushSubscriptions(): PushSubscription[] {
  return db.prepare<[], PushSubscription>('SELECT * FROM push_subscriptions').all();
}

export function addPushSubscription(sub: PushSubscription): void {
  db.prepare(`
    INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (@endpoint, @p256dh, @auth, @created_at)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
  `).run(sub);
}

export function removePushSubscription(endpoint: string): void {
  db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

// ── Notification queue ────────────────────────────────────────────────────────

export function enqueueNotification(channel: string, target: string | null, payload: string): void {
  const now = Date.now();
  db.prepare('INSERT INTO notification_queue (channel, target, payload, next_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(channel, target, payload, now, now);
}

export function getDueNotifications(now: number): QueuedNotification[] {
  return db.prepare<[number], QueuedNotification>('SELECT * FROM notification_queue WHERE next_at <= ? ORDER BY id LIMIT 50').all(now);
}

export function postponeNotification(id: number, nextAt: number): void {
  db.prepare('UPDATE notification_queue SET attempts = attempts + 1, next_at = ? WHERE id = ?').run(nextAt, id);
}

export function removeNotification(id: number): void {
  db.prepare('DELETE FROM notification_queue WHERE id = ?').run(id);
}

// ── Nodes ─────────────────────────────────────────────────────────────────────

function decryptNode(row: SwarmNode): SwarmNode {
  return {
    ...row,
    password: row.password && decryptSecret(row.password),
    private_key: row.private_key && decryptSecret(row.private_key),
  };
}

/** Lists nodes with decrypted credentials. Never send the result to a client. */
export function getNodes(): SwarmNode[] {
  return db.prepare<[], SwarmNode>('SELECT * FROM nodes ORDER BY node_order ASC, id ASC').all().map(decryptNode);
}

export function getNode(id: number): SwarmNode | undefined {
  const row = db.prepare<[number], SwarmNode>('SELECT * FROM nodes WHERE id = ?').get(id);
  return row && decryptNode(row);
}

/** Creates or updates a node. Returns undefined when the id does not exist. */
export function upsertNode(input: NodeInput): SwarmNode | undefined {
  const { id, ...fields } = input;
  const stored = id ? db.prepare<[number], SwarmNode>('SELECT * FROM nodes WHERE id = ?').get(id) : undefined;
  if (id && !stored) return undefined;
  const sameAddress = stored?.host === input.host && stored?.port === input.port;
  const row = {
    ...fields,
    ups_cmd: input.ups_cmd || null,
    mac: input.mac || null,
    password: resolveSecret(input.password, stored?.password ?? null),
    private_key: resolveSecret(input.private_key, stored?.private_key ?? null),
    host_key: sameAddress ? stored!.host_key : null,
    runs_mira: input.runs_mira ?? stored?.runs_mira ?? 0,
  };
  // Mira runs on a single machine
  if (row.runs_mira) db.prepare('UPDATE nodes SET runs_mira = 0').run();
  if (stored) {
    db.prepare(`
      UPDATE nodes SET ups_id=@ups_id, name=@name, host=@host, port=@port, user=@user, private_key=@private_key,
        password=@password, shutdown_cmd=@shutdown_cmd, ups_cmd=@ups_cmd, node_order=@node_order,
        enabled=@enabled, mac=@mac, host_key=@host_key, runs_mira=@runs_mira WHERE id=@id
    `).run({ ...row, id: stored.id });
    return getNode(stored.id);
  }
  const info = db.prepare(`
    INSERT INTO nodes (ups_id, name, host, port, user, private_key, password, shutdown_cmd, ups_cmd, node_order, enabled, mac, host_key, runs_mira)
    VALUES (@ups_id, @name, @host, @port, @user, @private_key, @password, @shutdown_cmd, @ups_cmd, @node_order, @enabled, @mac, @host_key, @runs_mira)
  `).run(row);
  return getNode(Number(info.lastInsertRowid));
}

/** Stores the SSH host key fingerprint, or clears it with null. */
export function setNodeHostKey(id: number, hostKey: string | null): void {
  db.prepare('UPDATE nodes SET host_key = ? WHERE id = ?').run(hostKey, id);
}

/** Records that Mira shut the node down, so it can be woken later. */
export function setNodeShutdownAt(id: number, at: number | null): void {
  db.prepare('UPDATE nodes SET shutdown_at = ? WHERE id = ?').run(at, id);
}

export function isNodeInUse(id: number): boolean {
  return !!db.prepare('SELECT 1 FROM automations WHERE node_id = ? LIMIT 1').get(id);
}

export function deleteNode(id: number): void {
  db.prepare('DELETE FROM nodes WHERE id = ?').run(id);
}

// ── Automations ───────────────────────────────────────────────────────────────

export function getAutomations(): Automation[] {
  return db.prepare<[], Automation>('SELECT * FROM automations ORDER BY id ASC').all();
}

export function getAutomation(id: number): Automation | undefined {
  return db.prepare<[number], Automation>('SELECT * FROM automations WHERE id = ?').get(id);
}

/** Creates or updates an automation. Returns undefined when the id does not exist. */
export function upsertAutomation(input: AutomationInput): Automation | undefined {
  if (input.id) {
    db.prepare(`
      UPDATE automations SET ups_id=@ups_id, enabled=@enabled, action=@action, command=@command,
        trigger_type=@trigger_type, trigger_value=@trigger_value, node_id=@node_id, notify=@notify WHERE id=@id
    `).run(input);
    return getAutomation(input.id);
  }
  const info = db.prepare(`
    INSERT INTO automations (ups_id, enabled, action, command, trigger_type, trigger_value, node_id, notify)
    VALUES (@ups_id, @enabled, @action, @command, @trigger_type, @trigger_value, @node_id, @notify)
  `).run(input);
  return getAutomation(Number(info.lastInsertRowid));
}

export function deleteAutomation(id: number): void {
  db.prepare('DELETE FROM automations WHERE id = ?').run(id);
}

// ── Users ─────────────────────────────────────────────────────────────────────

export function hasAdminUser(): boolean {
  return !!db.prepare('SELECT 1 FROM users LIMIT 1').get();
}

/** Creates the first user. Returns false when one already exists. */
export function createFirstUser(email: string, passwordHash: string): boolean {
  return db.prepare('INSERT INTO users (email, password_hash) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)')
    .run(email, passwordHash).changes === 1;
}

export function getUserByEmail(email: string): User | undefined {
  return db.prepare<[string], User>('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email);
}

export function getUserById(id: number): User | undefined {
  return db.prepare<[number], User>('SELECT * FROM users WHERE id = ?').get(id);
}

/** Finds the user that owns an unexpired reset token, given the token's hash. */
export function getUserByResetToken(tokenHash: string): User | undefined {
  return db.prepare<[string, number], User>('SELECT * FROM users WHERE reset_token = ? AND reset_token_expires > ?').get(tokenHash, Date.now());
}

/** Returns the first user, the only one Mira creates. */
export function getFirstUser(): User | undefined {
  return db.prepare<[], User>('SELECT * FROM users ORDER BY id LIMIT 1').get();
}

/** Invalidates every open session of a user. */
export function revokeSessions(id: number): void {
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(id);
}

/** True when an automation of a different UPS acts on the node. */
export function isNodeUsedByOtherUps(nodeId: number, upsId: number): boolean {
  return !!db.prepare('SELECT 1 FROM automations WHERE node_id = ? AND ups_id <> ? LIMIT 1').get(nodeId, upsId);
}

/** Changes the password, consumes the reset token and invalidates every open session. */
export function updateUserPassword(id: number, passwordHash: string): void {
  db.prepare(`
    UPDATE users SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL,
      token_version = token_version + 1 WHERE id = ?
  `).run(passwordHash, id);
}

export function setUserResetToken(id: number, tokenHash: string, expires: number): void {
  db.prepare('UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE id = ?').run(tokenHash, expires, id);
}

/** Throws when the database cannot be read. Used by the health check. */
export function pingDatabase(): void {
  db.prepare('SELECT 1').get();
}
