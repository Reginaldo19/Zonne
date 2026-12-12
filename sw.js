self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
    if (!event.data) return;
    let d = {};
    try { d = event.data.json(); } catch (e) {}
    const options = {
        body: d.body || '',
        icon: d.avatar || '/assets/img/zonne.jpg',
        badge: '/assets/img/zonne.jpg',
        image: d.image || d.video || undefined,
        data: { url: d.url || '/feed.html' }
    };
    event.waitUntil(self.registration.showNotification(d.title || 'Zonne', options));
});
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = event.notification.data.url;
    event.waitUntil(
        self.clients.matchAll({ type: 'window' }).then((list) => {
            for (const c of list) if (c.url.includes(url) && 'focus' in c) return c.focus();
            if (self.clients.openWindow) return self.clients.openWindow(url);
        })
    );
});
