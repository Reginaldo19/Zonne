    (function() {
      'use strict';

      let currentUser = null;
      let notifications = [];
      let currentFilter = 'all';

      const profilesCache = new Map();
      const profilesByNameCache = new Map();
      const postsCache = new Map();
      let userRecentPosts = [];

      const listEl = document.getElementById('notificationsList');
      const filterTabs = document.getElementById('filterTabs');
      const markAllBtn = document.getElementById('markAllBtn');
      const notifBadge = document.getElementById('notifBadge');

      const TYPE_CONFIG = {
        like:    { icon: 'fa-heart',     color: '#fff', bg: '#ff4757' },
        comment: { icon: 'fa-comment',   color: '#fff', bg: '#4ea8ff' },
        follow:  { icon: 'fa-user-plus', color: '#fff', bg: 'var(--accent)' },
        mention: { icon: 'fa-at',        color: '#fff', bg: '#feca57' },
        reply:   { icon: 'fa-reply',     color: '#fff', bg: '#4ea8ff' },
        default: { icon: 'fa-bell',      color: '#fff', bg: '#6a6a80' }
      };

      function getTypeConfig(type) {
        const t = String(type || '').toLowerCase().trim();
        return TYPE_CONFIG[t] || TYPE_CONFIG.default;
      }

      function escapeHtml(str) {
        if (!str) return '';
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
      }

      // Selo de verificação: usa os campos do perfil já carregados pelo Supabase.
      function isVerifiedProfile(profile) {
        if (!profile) return false;
        const value = profile.is_verified ?? profile.verified ?? profile.isVerified;
        return value === true || value === 1 || String(value).toLowerCase() === 'true' || String(value) === '1';
      }

      function getVerifiedBadgeHtml(profile) {
        if (!isVerifiedProfile(profile)) return '';
        const allowedColor = /^#[0-9a-f]{3,8}$/i.test(String(profile.verified_color || ''))
          ? profile.verified_color
          : '#3157e8';

        return `<span class="verified-badge" title="Conta verificada" aria-label="Conta verificada" style="--verified-color:${allowedColor}">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M12 1.8l2.55 1.52 2.96-.18 1.35 2.64 2.64 1.35-.18 2.96L22.8 12l-1.48 2.55.18 2.96-2.64 1.35-1.35 2.64-2.96-.18L12 22.8l-2.55-1.48-2.96.18-1.35-2.64-2.64-1.35.18-2.96L1.2 12l1.48-2.55-.18-2.96 2.64-1.35 1.35-2.64 2.96.18L12 1.8z"/>
            <path d="m7.7 12.1 2.8 2.8 5.9-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </span>`;
      }

      async function init() {
        try {
          const { data, error } = await supabase.auth.getSession();
          if (error || !data || !data.session) {
            if (window.location.protocol !== 'about:' && window.location.protocol !== 'srcdoc:') {
              try {
                window.location.href = 'index.html';
                return;
              } catch (navErr) {
                console.warn('Redirecionamento bloqueado:', navErr);
              }
            }
            listEl.innerHTML = `
              <div class="empty-state">
                <div class="icon-wrapper"><i class="fas fa-lock"></i></div>
                <h3>Sessão não encontrada</h3>
                <p>Faça login na aplicação principal para carregar suas notificações em tempo real.</p>
              </div>`;
            setupFilterTabs();
            return;
          }
          currentUser = data.session.user;

          await loadProfile();
          await loadNotifications();
          setupRealtime();
          setupFilterTabs();
        } catch (err) {
          console.error('Erro na inicialização:', err);
          listEl.innerHTML = `
            <div class="empty-state">
              <div class="icon-wrapper"><i class="fas fa-exclamation-triangle"></i></div>
              <h3>Não foi possível conectar</h3>
              <p>Verifique sua conexão ou faça login novamente.</p>
            </div>`;
        }
      }

      async function loadProfile() {
        const { data } = await supabase.from('profiles').select('*').eq('id', currentUser.id).single();
        if (!data) return;

        profilesCache.set(data.id, data);

        const avatarEl = document.getElementById('userAvatar');
        if (data.avatar_url) {
          avatarEl.innerHTML = `<img src="${data.avatar_url}" alt="Avatar">`;
        } else {
          avatarEl.innerHTML = `<div class="fallback" style="background:${data.avatar_color || '#6c63ff'};">${(data.full_name || 'U')[0].toUpperCase()}</div>`;
        }
      }

      async function getSenderProfile(senderId) {
        if (!senderId) return null;
        if (profilesCache.has(senderId)) return profilesCache.get(senderId);

        const { data } = await supabase.from('profiles').select('*').eq('id', senderId).single();
        if (data) {
          profilesCache.set(senderId, data);
          if (data.full_name) profilesByNameCache.set(data.full_name.trim().toLowerCase(), data);
          return data;
        }
        return null;
      }

      function extractNameFromNotif(notif) {
        const raw = (notif.message || notif.content || '').trim();
        if (!raw) return null;
        const match = raw.match(/^(.+?)\s+(?:curtiu|comentou|começou|seguiu|mencionou|respondeu)/i);
        if (match && match[1]) {
          const name = match[1].trim();
          if (name.toLowerCase() === 'alguém') return null;
          return name;
        }
        return null;
      }

      function normalizePersonName(str) {
        if (!str) return '';
        return str
          .replace(/[^\p{L}\p{N}\s]/gu, '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
      }

      async function getProfileByName(name) {
        if (!name) return null;
        const rawKey = name.trim().toLowerCase();
        const cleanKey = normalizePersonName(name);

        if (profilesByNameCache.has(rawKey)) return profilesByNameCache.get(rawKey);
        if (cleanKey && profilesByNameCache.has(cleanKey)) return profilesByNameCache.get(cleanKey);

        let { data } = await supabase
          .from('profiles')
          .select('*')
          .ilike('full_name', name.trim())
          .limit(1)
          .maybeSingle();

        if (!data && cleanKey && cleanKey !== rawKey) {
          const fallbackRes = await supabase
            .from('profiles')
            .select('*')
            .ilike('full_name', `%${cleanKey}%`)
            .limit(1)
            .maybeSingle();
          data = fallbackRes.data;
        }

        if (data) {
          profilesCache.set(data.id, data);
          profilesByNameCache.set(rawKey, data);
          if (cleanKey) profilesByNameCache.set(cleanKey, data);
          return data;
        }
        profilesByNameCache.set(rawKey, null);
        if (cleanKey) profilesByNameCache.set(cleanKey, null);
        return null;
      }

      async function getPostData(postId) {
        if (!postId) return null;
        if (postsCache.has(postId)) return postsCache.get(postId);

        const { data } = await supabase.from('posts').select('*').eq('id', postId).maybeSingle();
        if (data) {
          postsCache.set(postId, data);
          return data;
        }
        return null;
      }

      async function loadUserRecentPosts() {
        if (!currentUser || !currentUser.id) return;
        const { data } = await supabase
          .from('posts')
          .select('*')
          .eq('user_id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(100);

        if (Array.isArray(data)) {
          userRecentPosts = data;
          data.forEach(p => {
            if (p && p.id && !postsCache.has(p.id)) postsCache.set(p.id, p);
          });
        }
      }

      function findFallbackPostForNotif(notif) {
        const postId = notif.reference_id || notif.post_id;
        if (postId && postsCache.has(postId)) return postsCache.get(postId);

        if (!userRecentPosts.length || !notif.created_at) return null;
        const notifTime = new Date(notif.created_at).getTime();

        let bestPost = null;
        let smallestDiff = Infinity;

        for (const p of userRecentPosts) {
          if (!p.created_at) continue;
          const postTime = new Date(p.created_at).getTime();
          const diff = notifTime - postTime;
          if (diff >= 0 && diff < smallestDiff) {
            smallestDiff = diff;
            bestPost = p;
          }
        }
        return bestPost;
      }

      async function loadNotifications() {
        const { data, error } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', currentUser.id)
          .order('created_at', { ascending: false })
          .limit(100);

        if (error) {
          console.error('Erro ao carregar:', error);
          listEl.innerHTML = `<div class="empty-state"><h3>Erro ao carregar notificações</h3></div>`;
          return;
        }

        notifications = data || [];

        const senderIds = [...new Set(notifications.map(n => n.sender_id || n.actor_id || n.from_user_id).filter(Boolean))];
        const extractedNames = [...new Set(
          notifications
            .filter(n => !(n.sender_id || n.actor_id || n.from_user_id))
            .map(n => extractNameFromNotif(n))
            .filter(Boolean)
        )];
        const postIds = [...new Set(notifications.map(n => n.reference_id || n.post_id).filter(Boolean))];

        await Promise.all([
          ...senderIds.map(id => getSenderProfile(id)),
          ...extractedNames.map(name => getProfileByName(name)),
          ...postIds.map(id => getPostData(id)),
          loadUserRecentPosts()
        ]);

        renderNotifications();
        updateBadge();
      }

      function resolveSender(notif) {
        const senderId = notif.sender_id || notif.actor_id || notif.from_user_id;
        if (senderId && profilesCache.has(senderId)) {
          return profilesCache.get(senderId);
        }
        const extractedName = extractNameFromNotif(notif);
        if (extractedName) {
          const cached = profilesByNameCache.get(extractedName.toLowerCase());
          if (cached) return cached;
          return { full_name: extractedName, avatar_color: '#7c3aed' };
        }
        return null;
      }

      function buildNotificationContent(notif) {
        const type = String(notif.type || '').toLowerCase();
        const sender = resolveSender(notif);
        const post = findFallbackPostForNotif(notif);

        const senderName = sender ? `<strong class="notification-sender-name">${escapeHtml(sender.full_name || sender.username || 'Usuário')}${getVerifiedBadgeHtml(sender)}</strong>` : '';

        let mainText = '';
        let previewHtml = '';
        let mediaThumbHtml = '';

        let previewText = post ? (post.content || post.caption || post.text || '') : '';
        const rawMsg = (notif.message || notif.content || '').trim();
        const hasPreformattedText = rawMsg && /(curtiu|comentou|começou|seguiu|mencionou)/i.test(rawMsg);

        if (!previewText && rawMsg && !hasPreformattedText) {
          previewText = rawMsg;
        }

        if (hasPreformattedText && sender) {
          const rawName = sender.full_name || '';
          if (rawName && rawMsg.startsWith(rawName)) {
            mainText = `<strong class="notification-sender-name">${escapeHtml(rawName)}${getVerifiedBadgeHtml(sender)}</strong>${escapeHtml(rawMsg.slice(rawName.length))}`;
          } else {
            mainText = `${senderName}${escapeHtml(rawMsg)}`;
          }
        } else if (type === 'like') {
          mainText = senderName ? `${senderName} curtiu sua publicação` : (rawMsg || 'Curtiram sua publicação');
        }
        else if (type === 'comment' || type === 'reply') {
          mainText = senderName ? `${senderName} comentou na sua publicação:` : 'Novo comentário:';
          if (notif.content && !hasPreformattedText) {
            previewText = notif.content;
          }
        }
        else if (type === 'follow') {
          mainText = senderName ? `${senderName} começou a te seguir` : (rawMsg || 'Novo seguidor');
        }
        else if (type === 'mention') {
          mainText = senderName ? `${senderName} mencionou você em um post` : 'Mencionaram você em um post';
        }
        else {
          mainText = rawMsg || `${senderName || 'Alguém'} interagiu com você`;
        }

        const postMedia = post ? (post.media_url || post.image_url || post.photo_url) : null;
        if (postMedia) {
          mediaThumbHtml = `
            <div class="w-12 h-12 rounded-xl overflow-hidden border border-slate-200/80 shrink-0 bg-slate-100">
              <img src="${escapeHtml(postMedia)}" alt="Post" class="w-full h-full object-cover" onerror="this.parentElement.style.display='none'">
            </div>
          `;
        }

        if (previewText && (type === 'like' || type === 'comment' || type === 'reply' || type === 'mention')) {
          previewHtml = `<div class="preview-box">"${escapeHtml(previewText)}"</div>`;
        }

        return { mainText, previewHtml, mediaThumbHtml };
      }

      function renderNotifications() {
        const filtered = getFilteredNotifications();

        if (filtered.length === 0) {
          listEl.innerHTML = `
            <div class="empty-state">
              <div class="icon-wrapper"><i class="fas fa-bell-slash"></i></div>
              <h3>Tudo em dia</h3>
              <p>Você não tem notificações aqui.</p>
            </div>`;
          return;
        }

        const groups = groupByDate(filtered);
        let html = '';

        for (const [label, items] of Object.entries(groups)) {
          html += `<div class="date-group-label">${label}</div>`;
          items.forEach(n => { html += renderNotificationItem(n); });
        }

        listEl.innerHTML = html;
      }

      function renderNotificationItem(notif) {
        const cfg = getTypeConfig(notif.type);
        const timeAgo = getTimeAgo(notif.created_at);
        const unreadClass = !notif.read ? 'unread' : '';
        const sender = resolveSender(notif);
        const senderId = notif.sender_id || notif.actor_id || notif.from_user_id || (sender && sender.id);
        const postId = notif.reference_id || notif.post_id;

        let avatarHtml = '';
        let badgeHtml = `
          <div class="type-icon" style="background:${cfg.bg};">
            <i class="fas ${cfg.icon}"></i>
          </div>
        `;

        if (sender) {
          const cleanName = (sender.full_name || sender.username || 'U').replace(/[^\p{L}\p{N}]/gu, '');
          const initial = (cleanName[0] || 'U').toUpperCase();
          avatarHtml = `
            ${sender.avatar_url
              ? `<img src="${escapeHtml(sender.avatar_url)}" alt="${escapeHtml(sender.full_name || '')}">`
              : `<div class="fallback" style="background:${sender.avatar_color || '#6c63ff'};">${initial}</div>`
            }
          `;
        } else {
          avatarHtml = `
            <div class="fallback" style="background:${cfg.bg}18; color:${cfg.bg};"><i class="fas ${cfg.icon}"></i></div>
          `;
          badgeHtml = '';
        }

        const { mainText, previewHtml, mediaThumbHtml } = buildNotificationContent(notif);

        let actionLink = '#';
        if (notif.type === 'follow') actionLink = senderId ? `perfil.html?id=${senderId}` : '#';
        else if (notif.type === 'message') actionLink = 'chat.html';
        else if (postId) actionLink = `post.html?id=${postId}`;

        return `
          <div class="notification-item ${unreadClass}" onclick="handleNotificationClick('${notif.id}', '${actionLink}')">
            <div class="avatar-wrap">
              <div class="avatar">${avatarHtml}</div>
              ${badgeHtml}
            </div>
            <div class="content">
              <div class="text">${mainText}</div>
              ${previewHtml}
              <div class="time">
                <i class="far fa-clock"></i> ${timeAgo}
              </div>
            </div>
            ${mediaThumbHtml}
          </div>
        `;
      }

      function getFilteredNotifications() {
        if (currentFilter === 'all') return notifications;
        return notifications.filter(n => String(n.type || '').toLowerCase() === currentFilter);
      }

      function setupFilterTabs() {
        const buttons = filterTabs.querySelectorAll('button');
        buttons.forEach(btn => {
          btn.addEventListener('click', function() {
            buttons.forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            currentFilter = this.dataset.filter;
            renderNotifications();
          });
        });
      }

      function groupByDate(items) {
        const groups = {};
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
        const weekAgo = new Date(today); weekAgo.setDate(weekAgo.getDate() - 7);

        items.forEach(item => {
          const d = new Date(item.created_at);
          let label = 'Anterior';
          if (d >= today) label = 'Hoje';
          else if (d >= yesterday) label = 'Ontem';
          else if (d >= weekAgo) label = 'Esta semana';

          if (!groups[label]) groups[label] = [];
          groups[label].push(item);
        });

        const order = ['Hoje', 'Ontem', 'Esta semana', 'Anterior'];
        const sorted = {};
        order.forEach(k => { if (groups[k]) sorted[k] = groups[k]; });
        return sorted;
      }

      async function markAllAsRead() {
        const unread = notifications.filter(n => !n.read);
        if (unread.length === 0) return;

        markAllBtn.disabled = true;
        markAllBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ...';

        try {
          const ids = unread.map(n => n.id);
          await supabase.from('notifications').update({ read: true }).in('id', ids);

          notifications.forEach(n => { n.read = true; });
          renderNotifications();
          updateBadge();
        } catch (error) {
          console.error(error);
        } finally {
          markAllBtn.disabled = false;
          markAllBtn.innerHTML = '<i class="fas fa-check-double"></i> Ler tudo';
        }
      }

      window.handleNotificationClick = async function(id, link) {
        try {
          const notif = notifications.find(n => n.id === id);
          if (notif && !notif.read) {
            await supabase.from('notifications').update({ read: true }).eq('id', id);
            notif.read = true;
            renderNotifications();
            updateBadge();
          }
          if (link && link !== '#' && window.location.protocol !== 'about:' && window.location.protocol !== 'srcdoc:') {
            window.location.href = link;
          }
        } catch (e) { console.error(e); }
      };

      function updateBadge() {
        const unread = notifications.filter(n => !n.read).length;
        if (unread > 0) {
          notifBadge.style.display = 'flex';
          notifBadge.textContent = unread > 9 ? '9+' : unread;
        } else {
          notifBadge.style.display = 'none';
        }
      }

      function setupRealtime() {
        supabase.channel('notifications_realtime')
          .on('postgres_changes', {
            event: 'INSERT', schema: 'public', table: 'notifications',
            filter: `user_id=eq.${currentUser.id}`
          }, async (payload) => {
            const n = payload.new;
            if (notifications.some(x => x.id === n.id)) return;

            if (n.sender_id) await getSenderProfile(n.sender_id);
            if (n.reference_id) await getPostData(n.reference_id);

            notifications.unshift(n);
            renderNotifications();
            updateBadge();
          })
          .on('postgres_changes', {
            event: 'UPDATE', schema: 'public', table: 'notifications',
            filter: `user_id=eq.${currentUser.id}`
          }, (payload) => {
            const idx = notifications.findIndex(x => x.id === payload.new.id);
            if (idx >= 0) {
              notifications[idx] = { ...notifications[idx], ...payload.new };
              renderNotifications();
              updateBadge();
            }
          })
          .subscribe();
      }

      function getTimeAgo(date) {
        const diff = Date.now() - new Date(date).getTime();
        const m = Math.floor(diff / 60000);
        const h = Math.floor(diff / 3600000);
        const d = Math.floor(diff / 86400000);
        if (m < 1) return 'agora';
        if (m < 60) return `${m}min`;
        if (h < 24) return `${h}h`;
        if (d < 7) return `${d}d`;
        return new Date(date).toLocaleDateString('pt-BR');
      }

      document.addEventListener('DOMContentLoaded', init);
      window.markAllAsRead = markAllAsRead;

    })();

// === FUNÇÃO DE NOTIFICAÇÃO PUSH (ADICIONADA) ===
const VAPID_PUBLIC_KEY_PUSH = 'SUA_CHAVE_PUBLICA_VAPID_AQUI';

function zonneBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

function atualizarBotaoPush(texto, desativado = false) {
  const btn = document.getElementById('btnAtivarPush');
  const statusEl = document.getElementById('statusPush');
  if (btn) {
    btn.textContent = texto;
    btn.disabled = desativado;
  }
  if (statusEl) {
    statusEl.textContent = texto;
  }
}

async function ativarNotificacaoPushZonne() {
  const sb = window.supabaseClient || window.supabase;

  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    atualizarBotaoPush('Push não suportado neste navegador', true);
    return;
  }

  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') {
    atualizarBotaoPush(
      permissao === 'denied' ? 'Notificações bloqueadas' : 'Permissão pendente',
      permissao === 'denied'
    );
    return;
  }

  try {
    const registro = await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;

    let subscricao = await registro.pushManager.getSubscription();
    if (!subscricao && VAPID_PUBLIC_KEY_PUSH && !VAPID_PUBLIC_KEY_PUSH.startsWith('SUA_CHAVE')) {
      subscricao = await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: zonneBase64ToUint8Array(VAPID_PUBLIC_KEY_PUSH)
      });
    }

    if (subscricao && sb && sb.auth) {
      const { data: { user } } = await sb.auth.getUser();
      if (user) {
        const subJson = subscricao.toJSON();
        await sb.from('push_subscriptions').upsert(
          {
            user_id: user.id,
            endpoint: subJson.endpoint,
            p256dh: subJson.keys?.p256dh || '',
            auth: subJson.keys?.auth || '',
            updated_at: new Date().toISOString()
          },
          { onConflict: 'endpoint' }
        );
      }
    }

    atualizarBotaoPush('Notificações push ativas', true);
  } catch (erro) {
    console.error('Erro ao ativar notificação push:', erro);
    atualizarBotaoPush('Erro ao ativar push', false);
  }
}

async function iniciarEscutaPushZonne() {
  const sb = window.supabaseClient || window.supabase;
  const btn = document.getElementById('btnAtivarPush');

  if ('Notification' in window && Notification.permission === 'granted') {
    atualizarBotaoPush('Notificações push ativas', true);
  }

  btn?.addEventListener('click', ativarNotificacaoPushZonne);

  if (!sb || !sb.auth || !sb.channel) return;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return;

  sb.channel(`zonne-push-${user.id}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notificacoes',
        filter: `user_id=eq.${user.id}`
      },
      (payload) => {
        const nova = payload.new;
        if (
          'Notification' in window &&
          Notification.permission === 'granted' &&
          (document.hidden || !document.hasFocus())
        ) {
          new Notification(nova.titulo || 'Zonne', {
            body: nova.mensagem || nova.conteudo || 'Tens uma nova notificação.'
          });
        }
      }
    )
    .subscribe();
}

iniciarEscutaPushZonne();
