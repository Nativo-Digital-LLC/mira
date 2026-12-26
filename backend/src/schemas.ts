import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ALERT_TYPES, CHANNELS } from './notifications';
import { SECRET_MASK } from './secrets';

z.config(z.locales.es());

const flag = z.union([z.literal(0), z.literal(1)]);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const id = z.number().int().positive();
const host = z.string().trim().regex(/^[\w.:-]{1,253}$/, 'Host no válido');
const port = z.number().int().min(1).max(65535);
const httpUrl = z.union([z.literal(''), z.url({ protocol: /^https?$/ })]);
const numeric = (min: number, max: number) => z.string().refine(
  value => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max,
  `Debe ser un número entre ${min} y ${max}`,
);

// Typing next to the mask instead of replacing it would silently store a wrong credential
const secret = (max: number) => z.string().max(max).refine(
  value => value === SECRET_MASK || !value.includes(SECRET_MASK),
  'Borra los puntos antes de escribir el valor nuevo',
);

const email = z.email('Correo no válido').max(254);
const newPassword = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres')
  .refine(value => Buffer.byteLength(value) <= 72, 'La contraseña es demasiado larga'); // bcrypt ignores what follows byte 72

export const setupSchema = z.object({ email, password: newPassword, code: z.string().trim().max(50) });
export const loginSchema = z.object({ email: z.string().max(254), password: z.string().max(1000) });
export const changePasswordSchema = z.object({ current: z.string().max(1000), password: newPassword });
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: text(200), password: newPassword });

const alertToggles = Object.fromEntries(
  ALERT_TYPES.flatMap(type => CHANNELS.map(channel => [`alert_${channel}_${type}`, z.enum(['0', '1']).optional()])),
);

/** Settings a client may write. Anything else is rejected. */
export const settingsSchema = z.strictObject({
  resend_api_key: secret(200).trim().optional(),
  resend_from: z.string().trim().max(200).optional(),
  resend_to: z.string().trim().max(1000).optional(),
  webhook_url: httpUrl.optional(),
  webhook_format: z.enum(['json', 'ntfy']).optional(),
  webhook_token: secret(500).trim().optional(),
  public_url: httpUrl.optional(),
  automation_enabled: z.enum(['0', '1']).optional(),
  shutdown_wait_seconds: numeric(5, 1800).optional(),
  command_timeout_seconds: numeric(5, 3600).optional(),
  wol_min_charge: numeric(0, 100).optional(),
  wol_broadcast: z.union([z.literal(''), z.ipv4()]).optional(),
  ...alertToggles,
});

export const upsSchema = z.object({
  id: id.optional(),
  name: text(80),
  kind: z.enum(['apcupsd', 'nut']),
  host,
  port,
  ups_name: z.string().trim().regex(/^[\w.-]{0,80}$/, 'Nombre de UPS no válido').nullish().transform(value => value || null),
  username: z.string().trim().regex(/^[^\r\n]{0,80}$/).nullish().transform(value => value || null),
  password: secret(200).regex(/^[^\r\n]*$/).nullish(),
  enabled: flag,
}).refine(ups => ups.kind !== 'nut' || ups.ups_name, { path: ['ups_name'], message: 'NUT necesita el nombre del UPS' });

export const nodeSchema = z.object({
  id: id.optional(),
  ups_id: id,
  name: text(80),
  host,
  port,
  user: text(80),
  private_key: secret(20_000).nullish(),
  password: secret(1000).nullish(),
  shutdown_cmd: text(1000),
  ups_cmd: optionalText(1000),
  node_order: z.number().int().min(1).max(99),
  enabled: flag,
  mac: z.union([z.literal(''), z.string().trim().regex(/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i, 'MAC no válida')]).nullish(),
  runs_mira: flag.optional(),
});

export const automationSchema = z.object({
  id: id.optional(),
  ups_id: id,
  enabled: flag,
  action: z.enum(['command', 'shutdown_sequence']),
  command: z.string().trim().max(2000).default(''),
  trigger_type: z.enum(['time_since_outage', 'battery_time_remaining', 'battery_percentage']),
  trigger_value: z.number().min(0).max(10_000),
  node_id: id.nullish().transform(value => value ?? null),
  notify: flag,
}).refine(automation => automation.action !== 'command' || automation.command, { path: ['command'], message: 'Falta el comando' });

export const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: text(200), auth: text(100) }),
});
export const unsubscribeSchema = z.object({ endpoint: z.string().max(2000) });

export const idParam = z.coerce.number().int().positive();
export const historyQuery = z.object({ ups: idParam, hours: z.coerce.number().int().min(1).max(24 * 366).default(24) });
export const eventsQuery = z.object({ ups: idParam, limit: z.coerce.number().int().min(1).max(1000).default(200) });
export const upsQuery = z.object({ ups: idParam });

/** Validates the request body and replaces it with the parsed value. Responds 400 when invalid. */
export function validateBody(schema: z.ZodType) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const [issue] = result.error.issues;
      res.status(400).json({ error: `${issue.path.join('.') || 'datos'}: ${issue.message}` });
      return;
    }
    req.body = result.data;
    next();
  };
}
