/* ============================================================
   ZONNE — SISTEMA DE NOTIFICAÇÕES PUSH
   ============================================================ */
(function () {
    const VAPID_PUBLIC_KEY = 'BE8Nqw7kTP4Z44YhqxhPfQJ9JYaK1gdAMex8yF8zcfdp70RNE1Ydc7LUU3xy0ndeYhjbV11vb5Js3A1BLDNn6Uo';
    let swRegistration = null;
    let db = window.supabaseClient || window.supabase;

    async function init() {
        if (!('serviceWorker' in navigator)) {
            console.warn('[Push] Service Worker não suportado.');
            return;
        }
        try {
            // Regista o ficheiro na raiz
            swRegistration = await navigator.serviceWorker.register('/sw.js');
            console.log('[Push] Service Worker registado com sucesso!');
        } catch (e) {
            console.error("[Push] Erro ao registar SW:", e);
        }
    }

    async function toggle() {
        try {
            if (!swRegistration) await init();
            if (!db) db = window.supabaseClient || window.supabase;
            if (!db) throw new Error('Supabase não carregado.');

            if (localStorage.getItem('zonne_push') === 'true') {
                // DESLIGAR
                const sub = await swRegistration.pushManager.getSubscription();
                if (sub) await sub.unsubscribe();
                localStorage.setItem('zonne_push', 'false');
                return false;
            } else {
                // LIGAR
                if (Notification.permission === 'denied') throw new Error('BLOQUEADO');
                if (Notification.permission === 'default') {
                    const perm = await Notification.requestPermission();
                    if (perm !== 'granted') throw new Error('NEGADO');
                }

                const sub = await swRegistration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
                });

                localStorage.setItem('zonne_push', 'true');

                const { data: { session } } = await db.auth.getSession();
                if (session) {
                    await db.from('push_subscriptions').upsert({
                        user_id: session.user.id,
                        endpoint: sub.endpoint,
                        p256dh: sub.toJSON().keys.p256dh,
                        auth: sub.toJSON().keys.auth
                    }, { onConflict: 'user_id, endpoint' });
                    console.log('[Push] Subscrição guardada no banco.');
                }
                return true;
            }
        } catch (error) {
            console.error("[Push] Erro no toggle:", error);
            throw error;
        }
    }

    // Função de envio (agora com verificação de erros)
    async function send({ target_user_id, title, body, image, video, avatar, url }) {
        if (!db) db = window.supabaseClient || window.supabase;
        
        console.log("[Push] A enviar pedido para o Supabase...");
        
        const { data, error } = await db.functions.invoke('send-push', {
            body: { target_user_id, title, body, image, video, avatar, url }
        });

        if (error) {
            console.error("[Push] ERRO NO SUPABASE:", error);
            throw error;
        }
        
        console.log("[Push] Resposta do Supabase:", data);
        return data;
    }

    function urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - base64String.length % 4) % 4);
        const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
        const raw = atob(base64);
        const arr = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
        return arr;
    }

    // Exporta as funções
    window.ZonnePush = { toggle, send };
    
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
