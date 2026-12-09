(function () {
    const VAPID_PUBLIC_KEY = 'BE8Nqw7kTP4Z44YhqxhPfQJ9JYaK1gdAMex8yF8zcfdp70RNE1Ydc7LUU3xy0ndeYhjbV11vb5Js3A1BLDNn6Uo';
    const APP_LOGO = '/assets/img/zonne.jpg';
    
    let swRegistration = null;
    let db = window.supabaseClient || window.supabase;

    function createSW() {
        const code = `
            self.addEventListener('install', () => self.skipWaiting());
            self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
            self.addEventListener('push', (event) => {
                if (!event.data) return;
                let d = {};
                try { d = event.data.json(); } catch (e) {}
                const options = {
                    body: d.body || '',
                    icon: d.avatar || '${APP_LOGO}',
                    badge: '${APP_LOGO}',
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
        `;
        return URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    }

    async function init() {
        if (!('serviceWorker' in navigator)) {
            alert("O teu navegador não suporta Service Worker.");
            return;
        }
        try {
            console.log("A registar SW...");
            swRegistration = await navigator.serviceWorker.register(createSW());
            console.log("SW registado com sucesso!");
        } catch (e) {
            console.error("Erro no SW:", e);
            alert("Erro ao registar SW: " + e.message);
        }
    }

    async function toggle() {
        try {
            if (!swRegistration) await init();
            if (!db) db = window.supabaseClient || window.supabase;
            if (!db) throw new Error('Supabase não carregado (verifica o supabase.js)');

            if (localStorage.getItem('zonne_push') === 'true') {
                const sub = await swRegistration.pushManager.getSubscription();
                if (sub) await sub.unsubscribe();
                localStorage.setItem('zonne_push', 'false');
                return false;
            } else {
                alert("Status da permissão atual: " + Notification.permission);

                if (Notification.permission === 'denied') {
                    throw new Error('BLOQUEADO nas configurações do navegador.');
                }
                
                if (Notification.permission === 'default') {
                    alert("A pedir permissão...");
                    const perm = await Notification.requestPermission();
                    alert("Resultado da permissão: " + perm);
                    if (perm !== 'granted') throw new Error('NEGADO PELO UTILIZADOR');
                }

                alert("A criar subscrição (pode demorar)...");
                const sub = await swRegistration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
                });
                alert("Subscrição criada!");

                localStorage.setItem('zonne_push', 'true');

                const { data: { session } } = await db.auth.getSession();
                if (!session) {
                    alert("Erro: Utilizador não está logado no Supabase.");
                } else {
                    alert("A guardar no banco de dados...");
                    await db.from('push_subscriptions').upsert({
                        user_id: session.user.id,
                        endpoint: sub.endpoint,
                        p256dh: sub.toJSON().keys.p256dh,
                        auth: sub.toJSON().keys.auth
                    }, { onConflict: 'user_id, endpoint' });
                    alert("Guardado com sucesso!");
                }
                return true;
            }
        } catch (error) {
            console.error("Erro no Toggle:", error);
            throw error;
        }
    }

    function urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - base64String.length % 4) % 4);
        const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
        const raw = atob(base64);
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
        return arr;
    }

    window.ZonnePush = { toggle };
    
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
