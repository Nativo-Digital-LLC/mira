import type { NextFunction, Request, Response } from 'express';

/** Logs who changed what, and from where. Bodies stay out: they carry credentials. */
export function auditWrites(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET') return next();
  const path = req.originalUrl.split('?')[0].replace(/[^\w/.-]/g, '');
  res.on('finish', () => {
    // The id tells a creation from an edit
    const id = Number.isInteger(req.body?.id) ? ` id=${req.body.id}` : '';
    const user = res.locals.user ? `usuario ${res.locals.user.id}` : 'sin sesión';
    console.log(`[AUDIT] ${new Date().toISOString()} ${req.method} ${path}${id} → ${res.statusCode} (${user}, ${req.ip})`);
  });
  next();
}
