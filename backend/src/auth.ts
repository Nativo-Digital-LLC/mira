import bcrypt from 'bcrypt';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { config, MIN_KEY_LENGTH } from './config';
import {
  createFirstUser, getSetting, getUserByEmail, getUserById, getUserByResetToken, hasAdminUser, revokeSessions,
  setSetting, setUserResetToken, updateUserPassword, type User,
} from './db';
import { errorMessage, reportError } from './instrument';
import { sendEmail } from './notifications';
import { rateLimit } from './rateLimit';
import { changePasswordSchema, forgotSchema, loginSchema, resetSchema, setupSchema, validateBody } from './schemas';

const BCRYPT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 60 * 60_000;
const LIMIT_WINDOW_MS = 15 * 60_000;
// Compared when the email is unknown, so both cases take the same time
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

export const authRouter = express.Router();

const limitByIp = rateLimit(50, LIMIT_WINDOW_MS, req => req.ip ?? '');
const limitByAccount = rateLimit(10, LIMIT_WINDOW_MS, req => `${req.ip}|${String(req.body?.email).toLowerCase()}`);
// Slows down guessing spread over many addresses. Addresses that logged in before are exempt,
// so an attacker cannot lock the administrator out
const knownIps = new Set<string>();
const limitByEmail = rateLimit(100, LIMIT_WINDOW_MS, req => (knownIps.has(req.ip ?? '') ? null : String(req.body?.email).toLowerCase()));
// Always answers 200, so successes must count too
const limitResetEmails = rateLimit(5, LIMIT_WINDOW_MS, req => req.ip ?? '', false);

const envJwtSecret = process.env.JWT_SECRET ?? '';
const isJwtSecretStrong = envJwtSecret.length >= MIN_KEY_LENGTH;
if (envJwtSecret && !isJwtSecretStrong) {
  console.warn(`[Auth] Se ignora JWT_SECRET porque tiene menos de ${MIN_KEY_LENGTH} caracteres; se usa una clave generada`);
}

// Proves that whoever creates the account can read the server log
const setupCode = crypto.randomBytes(5).toString('hex').toUpperCase();

/** Prints the code that creates the administrator account, while there is none. */
export function announceSetupCode(): void {
  if (!hasAdminUser()) console.log(`[Mira] Código para crear la cuenta de administración: ${setupCode}`);
}

function isSetupCode(code: string): boolean {
  return crypto.timingSafeEqual(Buffer.from(hashToken(code.toUpperCase())), Buffer.from(hashToken(setupCode)));
}

function getJwtSecret(): string {
  const stored = isJwtSecretStrong ? envJwtSecret : getSetting('jwt_secret');
  if (stored) return stored;
  const secret = crypto.randomBytes(64).toString('hex');
  setSetting('jwt_secret', secret);
  return secret;
}

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/** Returns the address used in emailed links, or an empty string when none was configured. */
export function getPublicUrl(): string {
  return (config.publicUrl || getSetting('public_url')).replace(/\/+$/, '');
}

/** Returns the session owner, or null when the token is invalid, expired or revoked. */
export function getSessionUser(token: string): Pick<User, 'id' | 'email'> | null {
  try {
    const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (typeof payload === 'string') return null;
    const user = getUserById(payload.id);
    // Tokens issued before v2 carry no version and count as version 0
    if (!user || user.token_version !== (payload.v ?? 0)) return null;
    return { id: user.id, email: user.email };
  } catch {
    return null; // Any verification error means there is no session
  }
}

/** Rejects requests without a valid session. */
export function authenticateToken(req: Request, res: Response, next: NextFunction): void {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  const user = token ? getSessionUser(token) : null;
  if (!user) {
    res.status(401).json({ error: 'La sesión no es válida o caducó.' });
    return;
  }
  res.locals.user = user;
  next();
}

authRouter.get('/setup-status', (_req, res) => {
  res.json({ isSetup: hasAdminUser() });
});

function createSession(user: Pick<User, 'id' | 'token_version'>): string {
  return jwt.sign({ id: user.id, v: user.token_version }, getJwtSecret(), { expiresIn: '7d' });
}

authRouter.post('/setup', limitByIp, validateBody(setupSchema), async (req, res) => {
  if (!hasAdminUser() && !isSetupCode(req.body.code)) {
    res.status(400).json({ error: 'El código no es correcto. Está en el registro de Mira (docker logs).' });
    return;
  }
  const created = !hasAdminUser() && createFirstUser(req.body.email, await bcrypt.hash(req.body.password, BCRYPT_ROUNDS));
  if (!created) {
    res.status(403).json({ error: 'El sistema ya ha sido configurado.' });
    return;
  }
  res.json({ ok: true });
});

authRouter.post('/login', limitByIp, limitByAccount, limitByEmail, validateBody(loginSchema), async (req, res) => {
  const user = getUserByEmail(req.body.email);
  const matches = await bcrypt.compare(req.body.password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !matches) {
    res.status(401).json({ error: 'Credenciales inválidas.' });
    return;
  }
  if (knownIps.size > 1000) knownIps.clear();
  knownIps.add(req.ip ?? '');
  res.locals.user = { id: user.id };
  res.json({ token: createSession(user), user: { id: user.id, email: user.email } });
});

// Both revoke every session, and answer with a new one for the browser that asked
authRouter.post('/change-password', limitByIp, authenticateToken, validateBody(changePasswordSchema), async (req, res) => {
  const user = getUserById(res.locals.user.id)!;
  if (!(await bcrypt.compare(req.body.current, user.password_hash))) {
    res.status(400).json({ error: 'La contraseña actual no es correcta.' });
    return;
  }
  updateUserPassword(user.id, await bcrypt.hash(req.body.password, BCRYPT_ROUNDS));
  res.json({ token: createSession(getUserById(user.id)!) });
});

authRouter.post('/revoke-sessions', authenticateToken, (_req, res) => {
  revokeSessions(res.locals.user.id);
  res.json({ token: createSession(getUserById(res.locals.user.id)!) });
});

authRouter.get('/me', authenticateToken, (_req, res) => {
  res.json(res.locals.user);
});

async function sendResetLink(user: User): Promise<void> {
  const publicUrl = getPublicUrl();
  if (!publicUrl) {
    // Never fall back to request headers: an attacker controls them
    console.error('[Auth] No se envió el enlace de recuperación: configura PUBLIC_URL');
    return;
  }
  const token = crypto.randomBytes(32).toString('hex');
  setUserResetToken(user.id, hashToken(token), Date.now() + RESET_TOKEN_TTL_MS);
  try {
    await sendEmail({
      to: user.email,
      subject: 'Restablece tu contraseña de Mira',
      html: `<div style="font-family: sans-serif; padding: 20px;">
        <h2>Restablecer contraseña</h2>
        <p>Abre este enlace para crear una contraseña nueva. Caduca en 1 hora.</p>
        <p><a href="${publicUrl}/reset-password?token=${token}">Restablecer contraseña</a></p>
        <p style="color:#666; font-size:12px;">Si no lo pediste, ignora este correo.</p>
      </div>`,
    });
  } catch (err) {
    console.error('[Auth] No se pudo enviar el enlace de recuperación:', errorMessage(err));
  }
}

authRouter.post('/forgot-password', limitResetEmails, validateBody(forgotSchema), (req, res) => {
  const user = getUserByEmail(req.body.email);
  res.json({ ok: true, message: 'Si el correo existe, se ha enviado un enlace.' });
  // After answering: the response time must not reveal whether the account exists
  if (user) setImmediate(() => { sendResetLink(user).catch(err => reportError('Recuperación', err)); });
});

authRouter.post('/reset-password', limitByIp, validateBody(resetSchema), async (req, res) => {
  const user = getUserByResetToken(hashToken(req.body.token));
  if (!user) {
    res.status(400).json({ error: 'El enlace no es válido o caducó.' });
    return;
  }
  updateUserPassword(user.id, await bcrypt.hash(req.body.password, BCRYPT_ROUNDS));
  res.json({ ok: true, message: 'Contraseña actualizada. Se cerraron las demás sesiones.' });
});
