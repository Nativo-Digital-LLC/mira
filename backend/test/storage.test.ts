import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { expect, it, vi } from 'vitest';

const dataDir = process.env.DATA_DIR!;
const file = path.join(dataDir, 'ups.db');
const HOUR = 3_600_000;

it('migrates a v1 database without losing data, encrypts its secrets and aggregates history', async () => {
  const old = new Database(file);
  old.exec(`
    CREATE TABLE history (id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp INTEGER NOT NULL, bcharge REAL NOT NULL, loadpct REAL NOT NULL, linev REAL NOT NULL, battv REAL NOT NULL, timeleft REAL NOT NULL, status TEXT NOT NULL);
    CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp INTEGER NOT NULL, type TEXT NOT NULL, severity TEXT NOT NULL, description TEXT NOT NULL, value TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, reset_token TEXT, reset_token_expires INTEGER);
    CREATE TABLE nodes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL DEFAULT 22, user TEXT NOT NULL, private_key TEXT, password TEXT, shutdown_cmd TEXT NOT NULL DEFAULT 'x', ups_cmd TEXT, node_order INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE automations (id INTEGER PRIMARY KEY AUTOINCREMENT, enabled INTEGER NOT NULL DEFAULT 1, command TEXT NOT NULL, trigger_type TEXT NOT NULL, trigger_value INTEGER NOT NULL, node_id INTEGER, notify INTEGER NOT NULL DEFAULT 1, FOREIGN KEY (node_id) REFERENCES nodes(id));
    INSERT INTO settings VALUES ('jwt_secret', 'legacy-jwt-secret'), ('resend_from', 'x');
    INSERT INTO users (email, password_hash) VALUES ('a@test.test', 'h');
    INSERT INTO nodes (name, host, user, password) VALUES ('n', 'h', 'u', 'legacy-password');
    INSERT INTO automations (command, trigger_type, trigger_value, node_id) VALUES ('c', 'battery_percentage', 10, 1);
    INSERT INTO events (timestamp, type, severity, description) VALUES (${Date.now()}, 'SELF_TEST', 'info', 'd');
  `);
  const hour = Math.floor((Date.now() - 2 * HOUR) / HOUR) * HOUR;
  const insert = old.prepare("INSERT INTO history (timestamp, bcharge, loadpct, linev, battv, timeleft, status) VALUES (?, ?, 1, 120, 27, 40, ?)");
  insert.run(hour, 100, 'ONLINE');
  insert.run(hour + 60_000, 50, 'ONBATT');
  insert.run(hour - 72 * HOUR, 90, 'ONLINE');
  old.close();

  const db = await import('../src/db');
  db.syncEnvUps('10.0.0.1', 3551);
  expect(db.getUpsList()).toMatchObject([{ id: 1, host: '10.0.0.1', from_env: 1 }]);
  expect(db.getNodes()).toMatchObject([{ ups_id: 1, password: 'legacy-password' }]);
  expect(db.getAutomations()).toMatchObject([{ ups_id: 1, action: 'command', command: 'c' }]);
  expect(db.getEvents(1)).toHaveLength(1);
  expect(db.getSetting('jwt_secret')).toBe('legacy-jwt-secret');
  const bytes = fs.readFileSync(file).toString('latin1');
  expect(bytes).not.toContain('legacy-password');
  expect(bytes).not.toContain('legacy-jwt-secret');
  for (const name of ['secret.key', 'ups.db']) expect(fs.statSync(path.join(dataDir, name)).mode & 0o777, name).toBe(0o600);

  db.rollUpAndPrune();
  db.rollUpAndPrune();
  expect(db.getHistory(1, 0)).toHaveLength(2);
  expect(db.getHourlyHistory(1, 0)).toMatchObject([{ bcharge: 90 }, { timestamp: hour, bcharge: 75, bcharge_min: 50, online_ratio: 0.5 }]);
});

it('keeps env and manual UPS definitions apart', async () => {
  const db = await import('../src/db');
  db.syncEnvUps('10.0.0.2', 3551);
  expect(db.getUps(1)!.host).toBe('10.0.0.2');
  const input = { ...db.getUps(1)!, host: 'hacked', name: 'Rack' };
  expect(db.upsertUps(input)).toMatchObject({ name: 'Rack', host: '10.0.0.2' });
  db.syncEnvUps('', 3551);
  expect(db.upsertUps(input)!.host).toBe('hacked');
});

it('refuses to start empty next to a 1.x database', async () => {
  const { assertNoOrphanDatabase } = await import('../src/schema');
  const missing = path.join(dataDir, 'nowhere', 'ups.db');
  expect(() => assertNoOrphanDatabase(missing, file)).toThrow('1.x');
  expect(() => assertNoOrphanDatabase(file, file)).not.toThrow();
  expect(() => assertNoOrphanDatabase(missing, missing)).not.toThrow();
});

it('moves existing secrets to a new ENCRYPTION_KEY, and only uses strong ones', async () => {
  const reload = async (key?: string) => {
    if (key) vi.stubEnv('ENCRYPTION_KEY', key);
    (await import('../src/schema')).db.close();
    vi.resetModules();
    return import('../src/db');
  };
  const stored = () => new Database(file, { readonly: true }).prepare('SELECT password FROM nodes').pluck().get();
  const original = stored();

  expect((await reload('short')).getNodes()[0].password).toBe('legacy-password');
  expect(stored()).toBe(original);

  await reload('a-long-enough-key-for-this-test-0123456789');
  expect(stored()).not.toBe(original);
  fs.rmSync(path.join(dataDir, 'secret.key'));
  expect((await reload()).getNodes()[0].password).toBe('legacy-password');
  vi.unstubAllEnvs();
});
