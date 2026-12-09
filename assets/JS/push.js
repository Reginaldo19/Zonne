/* ============================================================
   ZONNE — SISTEMA DE NOTIFICAÇÕES PUSH (TUDO EM 1 FICHEIRO)
   ============================================================ */
(function() {
  // A TUA CHAVE PÚBLICA VAPID
  const VAPID_PUBLIC_KEY = 'BE8Nqw7kTP4Z44YhqxhPfQJ9JYaK1gdAMex8yF8zcfdp70RNE1Ydc7LUU3xy0ndeYhjbV11vb5Js3A1BLDNn6Uo';
  const APP_LOGO = '/assets/img/zonne.jpg';
  
  let swRegistration = null;
  let db = window.supabaseClient || window.supabase;
  
  // 1. Cria o Service Worker dinamicamente (não precisas do sw.js à parte)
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
                    icon: d.avatar || '${APP_LOGO}',  // Foto de quem agiu
                    badge: '${APP_LOGO}',            // Logo do app
                    image: d.image || d.video || undefined, // Foto/Vídeo do post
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
  
  // 2. Inicialização
  async function init() {
    if (!('serviceWorker' in navigator)) return;
    try {
      swRegistration = await navigator.serviceWorker.register(createSW());
    } catch (e) {
      console.warn('[Push] Erro ao registar SW', e);
    }
  }
  
  // 3. Ligar/Desligar (Chamado pelo botão das definições)
  async function toggle() {
    if (!swRegistration) await init();
    if (!db) db = window.supabaseClient || window.supabase;
    
    if (localStorage.getItem('zonne_push') === 'true') {
      // DESLIGAR
      const sub = await swRegistration.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      localStorage.setItem('zonne_push', 'false');
      return false;
    } else {
      // LIGAR
      if (Notification.permission === 'denied') throw new Error('BLOQUEADO');
      if (Notification.permission === 'default') await Notification.requestPermission();
      if (Notification.permission !== 'granted') throw new Error('NEGADO');
      
      const sub = await swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
      
      localStorage.setItem('zonne_push', 'true');
      
      // Guardar no banco de dados (Supabase) vinculando ao user_id
      const { data: { session } } = await db.auth.getSession();
      if (session) {
        await db.from('push_subscriptions').upsert({
          user_id: session.user.id,
          endpoint: sub.endpoint,
          p256dh: sub.toJSON().keys.p256dh,
          auth: sub.toJSON().keys.auth
        }, { onConflict: 'user_id, endpoint' });
      }
      return true;
    }
  }
  
  // 4. Enviar Notificação para o Utilizador Certo
  async function send({ target_user_id, title, body, image, video, avatar, url, tag }) {
    if (!db) db = window.supabaseClient || window.supabase;
    await db.functions.invoke('send-push', {
      body: { target_user_id, title, body, image, video, avatar, url, tag }
    });
  }
  
  // Helper para converter a chave VAPID
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
    return arr;
  }
  
  // Exporta as funções para usares noutros ficheiros
  window.ZonnePush = { toggle, send };
  
  // Inicializa automaticamente quando a página carregar
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();