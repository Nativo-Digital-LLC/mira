import type { NextFunction, Request, Response } from 'express';

/**
 * Creates a middleware that rejects with 429 after `max` attempts per key and window. A null key is not limited.
 * shortcut: counters live in memory, move them to SQLite if Mira ever runs more than one process
 */
export function rateLimit(max: number, windowMs: number, getKey: (req: Request) => string | null, resetOnSuccess = true) {
  const attempts = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = getKey(req);
    if (key === null) return next();
    const now = Date.now();
    if (attempts.size > 10_000) {
      for (const [key, entry] of attempts) if (entry.resetAt <= now) attempts.delete(key);
    }
    const entry = attempts.get(key);
    const current = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + windowMs };
    current.count++;
    attempts.set(key, current);
    if (current.count > max) {
      res.setHeader('Retry-After', Math.ceil((current.resetAt - now) / 1000));
      res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
      return;
    }
    // A successful request proves it is not guessing
    if (resetOnSuccess) res.on('finish', () => { if (res.statusCode < 400) attempts.delete(key); });
    next();
  };
}
