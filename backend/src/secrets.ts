import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config, MIN_KEY_LENGTH } from './config';

const PREFIX = 'enc:v1:';

/** Placeholder sent to clients instead of a stored secret. */
export const SECRET_MASK = '••••';

const KEY_FILE = path.join(config.dataDir, 'secret.key');

function loadKeys(): Buffer[] {
  const phrase = process.env.ENCRYPTION_KEY;
  const envKey = phrase ? [crypto.scryptSync(phrase, 'mira', 32)] : [];
  const isStrong = !!phrase && phrase.length >= MIN_KEY_LENGTH;
  if (phrase && !isStrong) {
    console.warn(`[Secrets] ENCRYPTION_KEY tiene menos de ${MIN_KEY_LENGTH} caracteres: solo se usa para leer. Se cifra con secret.key`);
  }
  if (!isStrong && !fs.existsSync(KEY_FILE)) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  const fileKey = fs.existsSync(KEY_FILE) ? [Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex')] : [];
  return isStrong ? [...envKey, ...fileKey] : [...fileKey, ...envKey];
}

// The first key encrypts; the others only decrypt, so ENCRYPTION_KEY can be added later
const keys = loadKeys();

/** True when `secret.key` is still on disk although ENCRYPTION_KEY replaced it. */
export function hasSpareKeyFile(): boolean {
  return keys.length > 1 && (process.env.ENCRYPTION_KEY ?? '').length >= MIN_KEY_LENGTH;
}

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

function decryptWith(key: Buffer, stored: string): string | null {
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return decipher.update(raw.subarray(28), undefined, 'utf8') + decipher.final('utf8');
  } catch {
    return null; // Another key encrypted it
  }
}

/** Decrypts a stored secret. Returns null when no available key can read it. */
export function decryptSecret(stored: string): string | null {
  if (!isEncrypted(stored)) return stored;
  for (const key of keys) {
    const plain = decryptWith(key, stored);
    if (plain !== null) return plain;
  }
  console.error('[Secrets] No se pudo descifrar un secreto: falta la clave con la que se guardó');
  return null;
}

/** True when the stored value is plaintext or was encrypted with a key that is no longer the main one. */
export function needsEncryption(stored: string): boolean {
  return !isEncrypted(stored) || decryptWith(keys[0], stored) === null;
}
