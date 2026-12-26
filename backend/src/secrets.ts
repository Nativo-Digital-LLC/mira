import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from './config';

const PREFIX = 'enc:v1:';

/** Placeholder sent to clients instead of a stored secret. */
export const SECRET_MASK = '••••';

function loadKeys(): Buffer[] {
  const keys: Buffer[] = [];
  if (process.env.ENCRYPTION_KEY) {
    keys.push(crypto.scryptSync(process.env.ENCRYPTION_KEY, 'mira', 32));
  }
  const file = path.join(config.dataDir, 'secret.key');
  if (fs.existsSync(file)) {
    keys.push(Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'));
  } else if (!keys.length) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const key = crypto.randomBytes(32);
    fs.writeFileSync(file, key.toString('hex'), { mode: 0o600 });
    keys.push(key);
  }
  return keys;
}

// The first key encrypts; the others only decrypt, so ENCRYPTION_KEY can be added later
const keys = loadKeys();

/** True when the value was produced by `encryptSecret`. */
export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX);
}

/** Encrypts a secret with AES-256-GCM for storage. */
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keys[0], iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** Decrypts a stored secret. Returns null when no available key can read it. */
export function decryptSecret(stored: string): string | null {
  if (!isEncrypted(stored)) return stored;
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  for (const key of keys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      return decipher.update(raw.subarray(28), undefined, 'utf8') + decipher.final('utf8');
    } catch {
      continue; // Wrong key: try the next one
    }
  }
  console.error('[Secrets] No se pudo descifrar un secreto: falta la clave con la que se guardó');
  return null;
}
