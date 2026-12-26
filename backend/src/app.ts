import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { apiRouter } from './api';
import { auditWrites } from './audit';
import { authenticateToken, authRouter } from './auth';
import { config } from './config';
import { pingDatabase } from './db';
import { reportError } from './instrument';
import { renderMetrics } from './metrics';

function isMetricsRequestAllowed(req: Request): boolean {
  const expected = crypto.createHash('sha256').update(`Bearer ${config.metricsToken}`).digest();
  const received = crypto.createHash('sha256').update(req.headers.authorization ?? '').digest();
  return crypto.timingSafeEqual(expected, received);
}

/** Builds the HTTP application, without starting monitors or listening. */
export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', ['loopback', ...config.trustedProxies]); // nginx runs in the same container
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    pingDatabase();
    res.json({ status: 'ok' });
  });

  app.get('/metrics', (req, res) => {
    if (!config.metricsToken) {
      res.status(404).json({ error: 'Define METRICS_TOKEN para activar las métricas' });
      return;
    }
    if (!isMetricsRequestAllowed(req)) {
      res.status(401).json({ error: 'Token de métricas no válido' });
      return;
    }
    res.type('text/plain; version=0.0.4').send(renderMetrics());
  });

  app.use('/api', auditWrites);
  app.use('/api/auth', authRouter);
  app.use('/api', authenticateToken, apiRouter);
  app.use((_req, res) => { res.status(404).json({ error: 'Ruta no encontrada' }); });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof ZodError) {
      res.status(400).json({ error: `${err.issues[0].path.join('.') || 'parámetro'}: ${err.issues[0].message}` });
      return;
    }
    const status = (err as { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: 'Solicitud no válida' });
      return;
    }
    reportError('API', err);
    res.status(500).json({ error: 'Error interno' });
  });
  return app;
}
