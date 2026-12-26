import { Alert, App, Button } from 'antd';
import { useEffect, useState } from 'react';
import { apiDelete, apiGet, apiPost, getErrorMessage } from '../../lib/api';

type PushState = 'loading' | 'insecure' | 'unsupported' | 'denied' | 'off' | 'on';

async function readPushState(): Promise<PushState> {
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ? 'on' : 'off';
}

async function subscribe(): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('El navegador no dio permiso para mostrar notificaciones');
  const { publicKey } = await apiGet<{ publicKey: string }>('/api/push/vapid-public-key');
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  // A subscription made with another server key cannot be reused
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await apiPost('/api/push/subscribe', subscription.toJSON());
}

async function unsubscribe(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await apiDelete('/api/push/unsubscribe', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

const PROBLEMS: Partial<Record<PushState, string>> = {
  insecure: 'El navegador solo permite notificaciones si abres Mira con HTTPS.',
  unsupported: 'Este navegador no admite notificaciones push.',
  denied: 'Bloqueaste las notificaciones de este sitio. Permítelas en los ajustes del navegador.',
};

/** Turns push alerts on or off for this browser. */
export function PushSettings() {
  const { message } = App.useApp();
  const [state, setState] = useState<PushState>('loading');
  useEffect(() => { readPushState().then(setState, () => setState('unsupported')); }, []);
  const toggle = async () => {
    try {
      await (state === 'on' ? unsubscribe() : subscribe());
    } catch (error) {
      message.error(getErrorMessage(error));
    }
    setState(await readPushState());
  };
  if (PROBLEMS[state]) return <Alert type="warning" showIcon title={PROBLEMS[state]} />;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>{state === 'on' ? 'Activas en este navegador' : 'Desactivadas en este navegador'}</span>
      <Button loading={state === 'loading'} onClick={() => void toggle()}>{state === 'on' ? 'Desactivar' : 'Activar'}</Button>
    </div>
  );
}
