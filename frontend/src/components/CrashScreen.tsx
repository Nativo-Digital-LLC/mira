import { ErrorBoundary } from '@sentry/react';
import type { ReactNode } from 'react';
import { Button } from './ui/button';

function CrashMessage() {
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 px-5 py-20 text-center">
      <h1 className="text-3xl font-semibold">Esta pantalla falló</h1>
      <p className="text-muted-foreground">Suele pasar cuando Mira se actualiza con la página abierta. Las automatizaciones no dependen de esta pantalla.</p>
      <Button onClick={() => window.location.reload()}>Recargar</Button>
    </div>
  );
}

/** Shows a way out instead of a blank page when something below it fails. */
export function CrashScreen({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={<CrashMessage />}>{children}</ErrorBoundary>;
}
