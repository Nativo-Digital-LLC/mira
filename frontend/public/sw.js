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
    self.clients.matchAll({ type: 'window' })
      .then(([client]) => (client ? client.focus().then(() => client.navigate('/events')) : self.clients.openWindow('/events'))),
  );
});

// Only the tabs under control can be taken to another page
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
