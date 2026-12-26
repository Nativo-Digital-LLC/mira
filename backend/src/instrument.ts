import 'dotenv/config';
import * as Sentry from '@sentry/node';

// Opt-in: self-hosted installs send nothing unless the operator sets a DSN
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    // The defaults would send request bodies and variables, which here carry SSH credentials
    dataCollection: {
      userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
      databaseQueryData: false, stackFrameVariables: false,
    },
  });
}

/** Extracts a readable message from any thrown value. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Runs a write that must never stop a shutdown, such as recording progress on a full disk. */
export function bestEffort(context: string, write: () => void): void {
  try {
    write();
  } catch (err) {
    reportError(context, err);
  }
}

/** Logs an unexpected error and forwards it to Sentry when configured. */
export function reportError(context: string, err: unknown): void {
  console.error(`[${context}]`, err);
  Sentry.captureException(err, { tags: { context } });
}
