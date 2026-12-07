// SITELINE service worker: its only job is notifications (friend messages and game invites).
// It caches nothing and never touches the game's files, so updates work exactly as before.
// The notification itself is made by the server (push-function.js); this file only shows it and handles the tap.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    // iPad / iPhone want a visible notification for every push, so always show one
    await self.registration.showNotification(String(d.title || 'SITELINE'), {
      body: String(d.body || ''),
      tag: d.tag ? String(d.tag) : undefined,
      icon: 'icon-192.png',
      badge: 'icon-192.png',
      data: { url: String(d.url || './'), kind: d.kind || '' },
    });
    // if the game is open, ask it to check for news right now (the invite's Join pop-up shows at once)
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of open) c.postMessage({ t: 'beat' });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of open) {
      try { await c.focus(); c.postMessage({ t: 'beat' }); return; } catch (err) { /* try the next one */ }
    }
    await self.clients.openWindow(url);
  })());
});
