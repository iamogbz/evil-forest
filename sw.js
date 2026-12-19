// Kill switch for the old Construct 3 service worker, which
// cache-first served stale exports over the plain-JS port.
// Clears every cache, unregisters itself, and reloads clients
// once so they pick up the current game.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: 'window' })) {
      client.navigate(client.url);
    }
  })());
});
