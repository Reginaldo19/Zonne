(function() {
    // A NOVA CHAVE PÚBLICA:
    const VAPID_PUBLIC_KEY = 'BEF4nIE1y2e0RXTUVgSqfBfFclCpjp0PPCeTmL2_oWh3347QBumyxGujmzQVzWgpL7XYWohHY9BHBmmATLLsW8U';
    
    let swRegistration = null;
    let db = window.supabaseClient || window.supabase;
    
    async function init() {
        if (!('serviceWorker' in navigator)) return;
        try {
            swRegistration = await navigator.serviceWorker.register('/sw.js');
        } catch (e) {
            console.error("Erro ao registar SW:", e);
        }
    }
    
    async function toggle() {
        try {
            if (!swRegistration) await init();
            if (!db) db = window.supabaseClient || window.supabase;
            if (!db) throw new Error('Supabase não carregado.');
            
            if (localStorage.getItem('zonne_push') === 'true') {
                const sub = await swRegistration.pushManager.getSubscription();
                if (sub) await sub.unsubscribe();
                localStorage.setItem('zonne_push', 'false');
                return false;
            } else {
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
                }
                return true;
            }
        } catch (error) {
            console.error("Erro no Toggle:", error);
            throw error;
        }
    }
    
    async function send({ target_user_id, title, body, image, video, avatar, url }) {
        if (!db) db = window.supabaseClient || window.supabase;
        
        const { data, error } = await db.functions.invoke('send-push', {
            body: { target_user_id, title, body, image, video, avatar, url }
        });
        
        if (error) {
            console.error("[Push] ERRO NO SUPABASE:", error);
            throw error;
        }
        
        console.log("[Push] Enviado com sucesso:", data);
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
    
    window.ZonnePush = { toggle, send };
    
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();