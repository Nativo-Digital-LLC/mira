import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from './config';

const dbPath = path.join(config.dataDir, 'ups.db');

/** Where the 1.x image kept its data when DATA_DIR was not set. */
const LEGACY_DB_PATH = '/app/backend/data/ups.db';

/**
 * Throws when a 1.x database would be left behind. Starting empty would protect nothing,
 * without saying so, and would offer the administrator account to the first visitor.
 */
export function assertNoOrphanDatabase(target: string, legacy = LEGACY_DB_PATH): void {
  if (fs.existsSync(target) || !fs.existsSync(legacy)) return;
  throw new Error(
    `Hay una base de datos de Mira 1.x en ${legacy}, pero DATA_DIR apunta a ${path.dirname(target)}, que está vacía. `
    + `Monta el volumen de datos en ${path.dirname(target)} o define DATA_DIR=${path.dirname(legacy)}. Mira no arranca para no dejar tus equipos sin protección.`,
  );
}

assertNoOrphanDatabase(path.resolve(dbPath));
fs.mkdirSync(config.dataDir, { recursive: true });

/** Shared SQLite connection, already migrated. */
export const db = new Database(dbPath);
fs.chmodSync(dbPath, 0o600);
db.pragma('secure_delete = ON');

// Schema as of v1.x. New installs start here too, so there is a single migration path.
const BASE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp INTEGER NOT NULL,
    bcharge REAL NOT NULL, loadpct REAL NOT NULL, linev REAL NOT NULL,
    battv REAL NOT NULL, timeleft REAL NOT NULL, status TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp INTEGER NOT NULL, type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')),
    description TEXT NOT NULL, value TEXT
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL, reset_token TEXT, reset_token_expires INTEGER
  );
  CREATE TABLE IF NOT EXISTS nodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 22, user TEXT NOT NULL, private_key TEXT, password TEXT,
    shutdown_cmd TEXT NOT NULL DEFAULT 'sudo shutdown -h now', ups_cmd TEXT,
    node_order INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS automations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, enabled INTEGER NOT NULL DEFAULT 1, command TEXT NOT NULL,
    trigger_type TEXT NOT NULL CHECK(trigger_type IN ('time_since_outage', 'battery_time_remaining', 'battery_percentage')),
    trigger_value INTEGER NOT NULL, node_id INTEGER, notify INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (node_id) REFERENCES nodes(id)
  );
`;

// v2: several UPS, nullable readings, hourly history, staged shutdown, wake-on-LAN, alert queue.
// Existing rows belong to UPS 1, the one that came from UPS_IP.
const MIGRATION_2 = `
  CREATE TABLE ups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('apcupsd', 'nut')),
    host TEXT NOT NULL, port INTEGER NOT NULL, ups_name TEXT, username TEXT, password TEXT,
    enabled INTEGER NOT NULL DEFAULT 1, from_env INTEGER NOT NULL DEFAULT 0, on_battery_since INTEGER
  );

  ALTER TABLE history RENAME TO history_v1;
  CREATE TABLE history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ups_id INTEGER NOT NULL DEFAULT 1, timestamp INTEGER NOT NULL,
    bcharge REAL, loadpct REAL, linev REAL, battv REAL, timeleft REAL, status TEXT NOT NULL
  );
  INSERT INTO history (timestamp, bcharge, loadpct, linev, battv, timeleft, status)
    SELECT timestamp, bcharge, loadpct, linev, battv, timeleft, status FROM history_v1;
  DROP TABLE history_v1;
  CREATE INDEX idx_history_ups_time ON history(ups_id, timestamp);

  CREATE TABLE history_hourly (
    ups_id INTEGER NOT NULL, timestamp INTEGER NOT NULL,
    bcharge REAL, bcharge_min REAL, loadpct REAL, linev REAL, linev_min REAL, linev_max REAL,
    battv REAL, timeleft REAL, online_ratio REAL NOT NULL,
    PRIMARY KEY (ups_id, timestamp)
  );

  ALTER TABLE events ADD COLUMN ups_id INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX idx_events_ups_time ON events(ups_id, timestamp);

  ALTER TABLE nodes ADD COLUMN ups_id INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE nodes ADD COLUMN mac TEXT;
  ALTER TABLE nodes ADD COLUMN host_key TEXT;
  ALTER TABLE nodes ADD COLUMN shutdown_at INTEGER;

  ALTER TABLE automations ADD COLUMN ups_id INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE automations ADD COLUMN action TEXT NOT NULL DEFAULT 'command';

  ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET reset_token = NULL, reset_token_expires = NULL;

  CREATE TABLE notification_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, target TEXT, payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
`;

// v3: marks the node that runs Mira, which must be the last one to go down
const MIGRATION_3 = 'ALTER TABLE nodes ADD COLUMN runs_mira INTEGER NOT NULL DEFAULT 0;';

function migrate(): void {
  const version = db.pragma('user_version', { simple: true }) as number;
  if (version >= 3) return;
  db.transaction(() => {
    if (version < 2) {
      db.exec(BASE_SCHEMA);
      db.exec(MIGRATION_2);
    }
    db.exec(MIGRATION_3);
    db.pragma('user_version = 3');
  })();
}

migrate();
console.log(`[SQLite] Database opened at ${dbPath}`);
