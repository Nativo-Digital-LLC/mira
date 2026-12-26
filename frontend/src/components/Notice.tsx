import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from './ui/alert';
import { Button } from './ui/button';

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert };
const VARIANTS = { info: 'default', success: 'default', warning: 'warning', error: 'destructive' } as const;

interface NoticeProps {
  type: keyof typeof ICONS;
  title: ReactNode;
  children?: ReactNode;
}

/** Message about the state of something, with the icon and color of its severity. */
export function Notice({ type, title, children }: NoticeProps) {
  const Icon = ICONS[type];
  return (
    <Alert variant={VARIANTS[type]} role={type === 'error' ? 'alert' : 'status'}>
      <Icon aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      {children && <AlertDescription>{children}</AlertDescription>}
    </Alert>
  );
}

/** Says that something could not be loaded, instead of showing it empty, and offers to try again. */
export function LoadError({ title, error, onRetry }: { title: string; error: string; onRetry: () => unknown }) {
  return <Notice type="error" title={title}>{error}<Button variant="outline" onClick={() => void onRetry()}>Reintentar</Button></Notice>;
}

export function Loading() {
  return <div role="status" className="flex justify-center py-20 text-muted-foreground"><LoaderCircle className="size-8 animate-spin" aria-hidden /><span className="sr-only">Cargando…</span></div>;
}
