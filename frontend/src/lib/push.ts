import { apiDelete, apiGet, apiPost } from './api';

export type PushState = 'loading' | 'insecure' | 'unsupported' | 'denied' | 'off' | 'on';

/** Tells whether this browser can receive alerts, and whether it does. */
export async function readPushState(): Promise<PushState> {
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ? 'on' : 'off';
}

export async function subscribe(): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('El navegador no dio permiso para mostrar notificaciones');
  const { publicKey } = await apiGet<{ publicKey: string }>('/api/push/vapid-public-key');
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  // A subscription made with another server key cannot be reused
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  try {
    await apiPost('/api/push/subscribe', subscription.toJSON());
  } catch (error) {
    await subscription.unsubscribe(); // Otherwise it would look active without being so
    throw error;
  }
}

export async function unsubscribe(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await apiDelete('/api/push/unsubscribe', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

/** Registers this browser again, in case the server lost it, for example after restoring a backup. */
export async function renewSubscription(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager?.getSubscription();
  if (subscription) await apiPost('/api/push/subscribe', subscription.toJSON());
}
