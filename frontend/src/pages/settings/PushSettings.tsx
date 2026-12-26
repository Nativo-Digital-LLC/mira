import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Notice } from '../../components/Notice';
import { PendingButton } from '../../components/PendingButton';
import { getErrorMessage } from '../../lib/api';
import { readPushState, subscribe, unsubscribe, type PushState } from '../../lib/push';

const PROBLEMS: Partial<Record<PushState, string>> = {
  insecure: 'El navegador solo permite notificaciones si abres Mira con HTTPS.',
  unsupported: 'Este navegador no admite notificaciones push.',
  denied: 'Bloqueaste las notificaciones de este sitio. Permítelas en los ajustes del navegador.',
};

/** Turns push alerts on or off for this browser. */
export function PushSettings() {
  const [state, setState] = useState<PushState>('loading');
  useEffect(() => { readPushState().then(setState, () => setState('unsupported')); }, []);
  const toggle = async () => {
    try {
      await (state === 'on' ? unsubscribe() : subscribe());
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
    setState(await readPushState());
  };
  if (PROBLEMS[state]) return <Notice type="warning" title={PROBLEMS[state]} />;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <span>{state === 'on' ? 'Activas en este navegador' : 'Desactivadas en este navegador'}</span>
      <PendingButton variant="outline" isPending={state === 'loading'} onClick={() => void toggle()}>{state === 'on' ? 'Desactivar' : 'Activar'}</PendingButton>
    </div>
  );
}
