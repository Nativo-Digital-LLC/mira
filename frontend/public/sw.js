// Service worker: only shows push alerts
self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(data.title || 'Mira', {
    body: data.body || 'Alerta del UPS',
    icon: '/logo.svg',
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(clients => (clients.length ? clients[0].focus() : self.clients.openWindow('/events'))),
  );
});
