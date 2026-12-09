    (function() {
    'use strict';
    
    let currentUser = null;
    let currentProfile = null;
    let friends = [];
    let pendingRequests = [];
    let sentRequests = [];
    let discoverUsers = [];
    let filteredFriends = [];
    let filteredDiscover = [];
    let followsMap = new Set();
    let mutualsMap = new Map();
    let mutualProfilesMap = new Map();
    let currentTab = 'friends';

    // Realtime do sino
    let notifChannel = null;

    const PAGE_SIZE = 15;
    let discoverPage = 0;
    let allDiscoverIds = [];
    let hasMoreDiscover = false;
    let loadingMore = false;

    const friendsList = document.getElementById('friendsList');
    const requestsList = document.getElementById('requestsList');
    const sentList = document.getElementById('sentList');
    const discoverList = document.getElementById('discoverList');
    const searchInput = document.getElementById('searchInput');
    const searchInputMobile = document.getElementById('searchInputMobile');
    const loadMoreWrap = document.getElementById('loadMoreWrap');
    const loadMoreBtn = document.getElementById('loadMoreBtn');

    const coverGradients = [
        'from-indigo-500 via-purple-500 to-pink-500',
        'from-cyan-500 via-blue-500 to-indigo-600',
        'from-emerald-400 via-teal-500 to-cyan-600',
        'from-fuchsia-500 via-pink-500 to-rose-500',
        'from-amber-500 via-orange-500 to-red-500',
        'from-violet-500 via-purple-500 to-indigo-600'
    ];

    function getCoverGradient(id) {
        if (!id) return coverGradients[0];
        let h = 0;
        for (let i = 0; i < id.length; i++) h = id.charCodeAt(i) + ((h << 5) - h);
        return coverGradients[Math.abs(h) % coverGradients.length];
    }

    function showToast(msg, type = 'success') {
        const c = document.getElementById('toastContainer');
        const t = document.createElement('div');
        t.className = `toast ${type}`;

        let icon = 'check-circle';
        if (type === 'error') icon = 'exclamation-circle';
        else if (type === 'info') icon = 'info-circle';

        t.innerHTML = `<i class="fas fa-${icon}"></i><span>${msg}</span>`;
        c.appendChild(t);

        setTimeout(() => {
            t.classList.add('out');
            setTimeout(() => t.remove(), 300);
        }, 2500);
    }

    function escapeHtml(text) {
        const d = document.createElement('div');
        d.textContent = text || '';
        return d.innerHTML;
    }

    // Mesmo critério usado na página perfil.html para identificar contas verificadas.
    function getVerifiedBadgeHtml(profile) {
        if (!profile) return '';
        const val = String(profile.is_verified || '').trim().toLowerCase();
        const isVerified = profile.is_verified === true || val === 'true' || val === 'sim' || val === '1';
        if (!isVerified) return '';
        const badgeColor = escapeHtml(profile.verified_color || '#2575fc');
        return `
            <span class="verified-badge" title="Conta verificada" style="color:${badgeColor};">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z"/>
                </svg>
            </span>`;
    }

    function formatCompactNumber(num) {
        const v = Number(num) || 0;
        if (v < 1000) return String(v);
        if (v < 1e6) {
            const k = v / 1000;
            return (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')) + 'K';
        }
        if (v < 1e9) {
            const m = v / 1e6;
            return (m % 1 === 0 ? m.toFixed(0) : m.toFixed(1).replace(/\.0$/, '')) + 'M';
        }
        const b = v / 1e9;
        return (b % 1 === 0 ? b.toFixed(0) : b.toFixed(1).replace(/\.0$/, '')) + 'B';
    }

    function safeNavigate(url) {
        try {
            if (window.location.protocol === 'about:' || window.location.protocol === 'blob:') {
                showToast(`Redirecionamento para ${url} bloqueado no modo de pré-visualização.`, 'info');
                return;
            }
            window.location.href = url;
        } catch (e) {
            showToast(`Não foi possível navegar para ${url}.`, 'info');
        }
    }

    /* =================== INICIALIZAÇÃO =================== */
    async function init() {
        try {
            const { data, error } = await supabase.auth.getSession();

            if (error || !data || !data.session) {
                renderFriends();
                updateAllCounters();
                safeNavigate('index.html');
                return;
            }

            currentUser = data.session.user;

            await Promise.all([
                loadProfile(),
                loadFollowsMap(),
                loadNotifications()
            ]);

            // Realtime do sino (igual ao da página de notificações)
            setupNotificationsRealtime();

            await loadFriendRequests();
            await loadFriends();
            await loadDiscoverUsers(true);

            await loadMutualsBulk([
                ...friends.map(f => f.id),
                ...discoverUsers.map(u => u.id)
            ]);

            renderFriends();
            renderDiscover();
            updateAllCounters();

        } catch (err) {
            console.error('Erro init:', err);
            renderFriends();
            updateAllCounters();
        }
    }

    async function loadProfile() {
        const { data } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', currentUser.id)
            .single();

        if (data) {
            currentProfile = data;
            const el = document.getElementById('userAvatarBtn');

            if (data.avatar_url) {
                el.innerHTML = `<img src="${data.avatar_url}" alt="Avatar">`;
            } else {
                el.innerHTML = `<span style="color:#fff;">${(data.full_name || 'U')[0].toUpperCase()}</span>`;
                el.style.background = data.avatar_color || '#3157e8';
            }
        }
    }

    async function loadFollowsMap() {
        const { data } = await supabase
            .from('follows')
            .select('followed_id')
            .eq('follower_id', currentUser.id);

        if (data) followsMap = new Set(data.map(f => f.followed_id));
    }

    /* =================== NOTIFICAÇÕES (SINO) ===================
       Mesma consulta usada em notificacoes.html: somente não lidas. */
    async function loadNotifications() {
        const badge = document.getElementById('notifBadge');
        if (!badge) return;

        const { data, error } = await supabase
            .from('notifications')
            .select('id')
            .eq('user_id', currentUser.id)
            .eq('read', false)
            .order('created_at', { ascending: false })
            .limit(100);

        if (error || !data) {
            badge.style.display = 'none';
            return;
        }

        if (data.length > 0) {
            badge.style.display = 'flex';
            badge.textContent = data.length > 9 ? '9+' : data.length;
        } else {
            badge.style.display = 'none';
        }
    }

    /* Realtime: atualiza o sino sem refresh quando chega/atualiza notificação */
    function setupNotificationsRealtime() {
        if (notifChannel) return;

        notifChannel = supabase
            .channel('notif_badge_amigos')
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${currentUser.id}`
                },
                async () => {
                    await loadNotifications();
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${currentUser.id}`
                },
                async () => {
                    await loadNotifications();
                }
            )
            .subscribe();
    }

    /* =================== MUTUAIS (RPC + fallback) =================== */
    async function loadMutualsBulk(targetIds = []) {
        mutualsMap = new Map();
        mutualProfilesMap = new Map();

        if (!targetIds || targetIds.length === 0) return;

        const ids = [...new Set(targetIds)].filter(id => id && id !== currentUser.id);
        if (ids.length === 0) return;

        try {
            const { data, error } = await supabase.rpc('get_mutual_friends_bulk', { target_ids: ids });

            if (error) {
                console.warn('RPC mutuals falhou:', error.message);
                await loadMutualsFallback();
                return;
            }

            if (!data || data.length === 0) return;

            data.forEach(row => {
                const tid = row.target_id;
                mutualsMap.set(tid, Number(row.mutual_count) || 0);

                const list = mutualProfilesMap.get(tid) || [];
                if (!list.some(p => p.id === row.mutual_id)) {
                    list.push({
                        id: row.mutual_id,
                        full_name: row.full_name,
                        username: row.username,
                        avatar_url: row.avatar_url,
                        avatar_color: row.avatar_color
                    });
                    mutualProfilesMap.set(tid, list);
                }
            });
        } catch (err) {
            console.error(err);
            await loadMutualsFallback();
        }
    }

    async function loadMutualsFallback() {
        mutualsMap = new Map();
        mutualProfilesMap = new Map();

        try {
            let myIds = friends.map(f => f.id).filter(Boolean);

            if (myIds.length === 0) {
                const { data } = await supabase
                    .from('friends')
                    .select('friend_id')
                    .eq('user_id', currentUser.id);
                myIds = (data || []).map(f => f.friend_id).filter(Boolean);
            }

            if (myIds.length === 0) return;

            const filter = myIds.join(',');
            const { data: relations, error } = await supabase
                .from('friends')
                .select('user_id, friend_id')
                .or(`user_id.in.(${filter}),friend_id.in.(${filter})`);

            if (error || !relations) return;

            const set = new Set(myIds);
            const counts = new Map();
            const friendsOf = new Map();

            for (const rel of relations) {
                let anchor, other;

                if (set.has(rel.user_id)) {
                    anchor = rel.user_id;
                    other = rel.friend_id;
                } else if (set.has(rel.friend_id)) {
                    anchor = rel.friend_id;
                    other = rel.user_id;
                } else {
                    continue;
                }

                if (other === currentUser.id || other === anchor) continue;

                counts.set(other, (counts.get(other) || 0) + 1);
                const s = friendsOf.get(other) || new Set();
                s.add(anchor);
                friendsOf.set(other, s);
            }

            if (counts.size === 0) return;

            const allIds = [...new Set([...counts.keys(), ...[...friendsOf.values()].flatMap(s => [...s])])];

            const { data: profs } = await supabase
                .from('profiles')
                .select('id, full_name, username, avatar_url, avatar_color')
                .in('id', allIds);

            const pmap = new Map((profs || []).map(p => [p.id, p]));

            counts.forEach((count, uid) => {
                mutualsMap.set(uid, count);
                mutualProfilesMap.set(
                    uid,
                    [...friendsOf.get(uid)].map(id => pmap.get(id)).filter(Boolean)
                );
            });
        } catch (err) {
            console.error(err);
        }
    }

    function getMutualBadge(userId) {
        const count = mutualsMap.get(userId);
        if (!count || count === 0) return '';

        const formatted = formatCompactNumber(count);
        const profiles = (mutualProfilesMap.get(userId) || []).slice(0, 3);

        const avatars = profiles.map(p => {
            const ini = (p.full_name || 'U')[0].toUpperCase();
            const color = p.avatar_color || '#3157e8';

            return p.avatar_url
                ? `<img src="${p.avatar_url}" alt="" title="${escapeHtml(p.full_name || '')}" class="w-4 h-4 sm:w-5 sm:h-5 rounded-full object-cover ring-2 ring-white bg-slate-200">`
                : `<div title="${escapeHtml(p.full_name || '')}" class="w-4 h-4 sm:w-5 sm:h-5 rounded-full ring-2 ring-white flex items-center justify-center text-[9px] font-bold text-white" style="background:${color};">${ini}</div>`;
        }).join('');

        return `<div style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:600;background:#eef2ff;color:#3157e8;padding:3px 9px;border-radius:20px;max-width:100%;">
            ${avatars ? `<div style="display:flex;margin-right:2px;" class="-space-x-1.5">${avatars}</div>` : `<i class="fas fa-user-friends" style="font-size:10px"></i>`}
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${formatted} em comum</span>
        </div>`;
    }

    /* =================== REQUESTS / FRIENDS / DISCOVER =================== */
    async function loadFriendRequests() {
        const [rx, sx] = await Promise.all([
            supabase
                .from('friend_requests')
                .select('*, sender:sender_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)')
                .eq('receiver_id', currentUser.id)
                .eq('status', 'pending'),
            supabase
                .from('friend_requests')
                .select('*, receiver:receiver_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)')
                .eq('sender_id', currentUser.id)
                .eq('status', 'pending')
        ]);

        pendingRequests = rx.data || [];
        sentRequests = sx.data || [];

        if (currentTab === 'requests') renderRequests();
        if (currentTab === 'sent') renderSent();

        updateAllCounters();
    }

    async function loadFriends() {
        const { data } = await supabase
            .from('friends')
            .select('friend_id, profiles:friend_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)')
            .eq('user_id', currentUser.id);

        friends = data ? data.map(f => f.profiles).filter(Boolean) : [];
        filteredFriends = [...friends];

        updateAllCounters();
    }

    async function loadDiscoverUsers(reset = false) {
        if (reset) {
            discoverPage = 0;
            discoverUsers = [];
            allDiscoverIds = [];
            hasMoreDiscover = false;

            const exclude = new Set([
                currentUser.id,
                ...friends.map(f => f.id),
                ...pendingRequests.map(r => r.sender?.id),
                ...sentRequests.map(r => r.receiver?.id)
            ].filter(Boolean));

            const { data: all } = await supabase
                .from('profiles')
                .select('id')
                .order('created_at', { ascending: false });

            if (!all) return;

            allDiscoverIds = all.map(p => p.id).filter(id => !exclude.has(id));
        }

        const start = discoverPage * PAGE_SIZE;
        const end = start + PAGE_SIZE;
        const ids = allDiscoverIds.slice(start, end);

        if (ids.length === 0) {
            hasMoreDiscover = false;
            loadMoreWrap.style.display = 'none';
            return;
        }

        const { data: profs } = await supabase
            .from('profiles')
            .select('*')
            .in('id', ids);

        if (profs) {
            discoverUsers = [...discoverUsers, ...profs];
            filteredDiscover = [...discoverUsers];
            await loadMutualsBulk(profs.map(p => p.id));
        }

        hasMoreDiscover = end < allDiscoverIds.length;
        loadMoreWrap.style.display = (currentTab === 'discover' && hasMoreDiscover) ? 'block' : 'none';

        discoverPage++;

        if (currentTab === 'discover') renderDiscover();

        updateAllCounters();
    }

    window.loadMoreDiscover = async function() {
        if (loadingMore || !hasMoreDiscover) return;

        loadingMore = true;
        loadMoreBtn.disabled = true;
        loadMoreBtn.innerHTML = '<div class="spinner"></div> Carregando...';

        await loadDiscoverUsers(false);

        loadMoreBtn.disabled = false;
        loadMoreBtn.innerHTML = '<i class="fas fa-arrow-down"></i> Carregar mais';
        loadingMore = false;
    };

    /* =================== EMPTY STATE =================== */
    function emptyState(icon, title, desc) {
        return `<div class="col-span-2 flex flex-col items-center justify-center py-16 px-4 text-center bg-white rounded-3xl border border-[#edf0f5] shadow-sm">
            <div class="w-16 h-16 bg-[#eef2ff] text-[#3157e8] rounded-2xl flex items-center justify-center mb-4 text-2xl">
                <i class="${icon}"></i>
            </div>
            <h3 class="text-lg font-semibold text-[#202538]">${title}</h3>
            <p class="text-[#9097a6] text-sm max-w-sm mt-1">${desc}</p>
        </div>`;
    }

    /* =================== RENDERS =================== */
    function renderFriends() {
        if (filteredFriends.length === 0) {
            friendsList.innerHTML = emptyState(
                'fas fa-user-friends',
                'Nenhum amigo ainda',
                'Vá até a aba "Descobrir" e conecte-se com pessoas.'
            );
            return;
        }

        friendsList.innerHTML = filteredFriends
            .map((u, i) => cardHTML(u, 'friend', followsMap.has(u.id), null, getMutualBadge(u.id), i))
            .join('');
    }

    function renderRequests() {
        if (pendingRequests.length === 0) {
            requestsList.innerHTML = emptyState(
                'fas fa-envelope-open',
                'Caixa de entrada vazia',
                'Você não tem nenhum pedido de amizade pendente.'
            );
            return;
        }

        requestsList.innerHTML = pendingRequests
            .map((r, i) => {
                const u = r.sender;
                return cardHTML(u, 'request', false, r.id, getMutualBadge(u.id), i);
            })
            .join('');
    }

    function renderSent() {
        if (sentRequests.length === 0) {
            sentList.innerHTML = emptyState(
                'fas fa-paper-plane',
                'Nenhum pedido enviado',
                'Você não tem solicitações aguardando resposta.'
            );
            return;
        }

        sentList.innerHTML = sentRequests
            .map((r, i) => {
                const u = r.receiver;
                return cardHTML(u, 'sent', false, r.id, getMutualBadge(u.id), i);
            })
            .join('');
    }

    function renderDiscover() {
        if (filteredDiscover.length === 0) {
            discoverList.innerHTML = emptyState(
                'fas fa-globe',
                'Tudo em dia',
                'Você já se conectou com todos disponíveis.'
            );
            return;
        }

        discoverList.innerHTML = filteredDiscover
            .map((u, i) => cardHTML(u, 'discover', followsMap.has(u.id), null, getMutualBadge(u.id), i))
            .join('');
    }

    function cardHTML(user, ctx, isFollowing, reqId = null, mutual = '', idx = 0) {
        const url = user.avatar_url;
        const color = user.avatar_color || '#3157e8';
        const ini = (user.full_name || 'U')[0].toUpperCase();
        const name = user.full_name || 'Usuário';
        const username = user.username || 'usuario';
        const cover = getCoverGradient(user.id);

        let actions = '';
        const baseBtn = 'flex:1;min-width:0;padding:8px 10px;border-radius:11px;font-size:12px;font-weight:700;font-family:inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:none;transition:all .18s';

        if (ctx === 'friend') {
            actions = `<div style="display:flex;gap:7px;width:100%;">
                ${isFollowing
                    ? `<button style="${baseBtn};background:#f3f5fb;color:#556" onclick="event.stopPropagation();unfollowUser('${user.id}',this)"><i class="fas fa-user-minus"></i> Seguindo</button>`
                    : `<button style="${baseBtn};background:#3157e8;color:#fff;box-shadow:0 4px 12px rgba(49,87,232,.2)" onclick="event.stopPropagation();followUser('${user.id}',this)"><i class="fas fa-plus"></i> Seguir</button>`}
                <button style="${baseBtn};background:#fff0f3;color:#e8455f" onclick="event.stopPropagation();unfriendUser('${user.id}')"><i class="fas fa-user-xmark"></i> Desfazer</button>
            </div>`;
        } else if (ctx === 'request') {
            actions = `<div style="display:flex;gap:7px;width:100%;">
                <button style="${baseBtn};background:#3157e8;color:#fff;box-shadow:0 4px 12px rgba(49,87,232,.2)" onclick="event.stopPropagation();acceptRequest('${reqId}','${user.id}',this)"><i class="fas fa-check"></i> Aceitar</button>
                <button style="${baseBtn};background:#f3f5fb;color:#556" onclick="event.stopPropagation();rejectRequest('${reqId}',this)"><i class="fas fa-times"></i> Recusar</button>
            </div>`;
        } else if (ctx === 'sent') {
            actions = `<button style="${baseBtn};width:100%;background:#f3f5fb;color:#556" onclick="event.stopPropagation();cancelSentRequest('${reqId}',this)"><i class="fas fa-times"></i> Cancelar</button>`;
        } else if (ctx === 'discover') {
            actions = `<div style="display:flex;gap:7px;width:100%;">
                <button style="${baseBtn};background:#3157e8;color:#fff;box-shadow:0 4px 12px rgba(49,87,232,.2)" onclick="event.stopPropagation();sendFriendRequest('${user.id}',this)"><i class="fas fa-user-plus"></i> Adicionar</button>
                ${isFollowing
                    ? `<button style="${baseBtn};background:#f3f5fb;color:#556" onclick="event.stopPropagation();unfollowUser('${user.id}',this)"><i class="fas fa-user-minus"></i> Seguindo</button>`
                    : `<button style="${baseBtn};background:#f3f5fb;color:#556" onclick="event.stopPropagation();followUser('${user.id}',this)"><i class="fas fa-plus"></i> Seguir</button>`}
            </div>`;
        }

        return `<article style="animation-delay:${idx * 45}ms" class="card-animate-in user-card">
            <div>
                <div class="h-16 sm:h-24 bg-gradient-to-r ${cover} relative overflow-hidden">
                    <div class="absolute inset-0 cover-pattern opacity-75"></div>
                    <div class="absolute -top-10 -right-10 w-36 h-36 bg-white/25 rounded-full blur-2xl pointer-events-none"></div>
                </div>
                <div class="px-3.5 sm:px-5 pb-3 sm:pb-4 relative">
                    <div class="flex flex-wrap items-end gap-2 -mt-8 sm:-mt-12 mb-2">
                        <div onclick="openUserCard('${user.id}')" style="cursor:pointer;position:relative;flex-shrink:0;">
                            ${url
                                ? `<img src="${url}" alt="Avatar" style="width:56px;height:56px;border-radius:14px;object-fit:cover;box-shadow:0 0 0 4px #fff;background:#f0f2f6;">`
                                : `<div style="width:56px;height:56px;border-radius:14px;box-shadow:0 0 0 4px #fff;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:20px;background:${color};">${ini}</div>`}
                        </div>
                    </div>
                    <div class="mb-1.5">
                        <h2 onclick="openUserCard('${user.id}')" style="cursor:pointer;font-size:14px;font-weight:700;color:#202538;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(name)}${getVerifiedBadgeHtml(user)}</h2>
                        <p style="font-size:11px;font-weight:500;color:#9298a6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">@${escapeHtml(username)}</p>
                    </div>
                    ${mutual ? `<div style="margin-top:6px">${mutual}</div>` : ''}
                    ${user.bio ? `<p style="font-size:12px;color:#6b7280;line-height:1.5;margin-top:6px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(user.bio)}</p>` : ''}
                </div>
            </div>
            <div style="padding:0 14px 14px;margin-top:auto;">${actions}</div>
        </article>`;
    }

    /* =================== AÇÕES =================== */
    window.followUser = async function(uid, btn) {
        if (btn) btn.disabled = true;
        try {
            await supabase
                .from('follows')
                .insert({ follower_id: currentUser.id, followed_id: uid });

            followsMap.add(uid);
            updateFollowCounts(uid, 'increment');

            if (currentTab === 'friends') renderFriends();
            if (currentTab === 'discover') renderDiscover();

            showToast('Agora você segue este usuário', 'success');
        } catch (e) {
            if (btn) btn.disabled = false;
            showToast('Não foi possível seguir', 'error');
        }
    };

    window.unfollowUser = async function(uid, btn) {
        if (btn) btn.disabled = true;
        try {
            await supabase
                .from('follows')
                .delete()
                .eq('follower_id', currentUser.id)
                .eq('followed_id', uid);

            followsMap.delete(uid);
            updateFollowCounts(uid, 'decrement');

            if (currentTab === 'friends') renderFriends();
            if (currentTab === 'discover') renderDiscover();

            showToast('Você parou de seguir', 'info');
        } catch (e) {
            if (btn) btn.disabled = false;
            showToast('Erro ao parar de seguir', 'error');
        }
    };

    window.sendFriendRequest = async function(uid, btn) {
        if (btn) btn.disabled = true;
        try {
            await supabase
                .from('friend_requests')
                .insert({ sender_id: currentUser.id, receiver_id: uid, status: 'pending' });

            discoverUsers = discoverUsers.filter(u => u.id !== uid);
            filteredDiscover = filteredDiscover.filter(u => u.id !== uid);

            await loadFriendRequests();
            renderDiscover();
            updateAllCounters();

            showToast('Solicitação enviada!', 'success');
        } catch (e) {
            if (btn) btn.disabled = false;
            showToast('Erro ao enviar solicitação', 'error');
        }
    };

    window.acceptRequest = async function(rid, sid, btn) {
        if (btn) btn.disabled = true;
        try {
            await supabase
                .from('friend_requests')
                .update({ status: 'accepted' })
                .eq('id', rid);
            
            await supabase
                .from('friends')
                .insert([
                    { user_id: currentUser.id, friend_id: sid },
                    { user_id: sid, friend_id: currentUser.id }
                ]);
            
            // 🔔 DISPARA O PUSH DE AMIZADE ACEITE
            window.ZonneNotif.aceitarAmizade(sid, currentProfile);
            
            await loadFriendRequests();
            await loadFriends();
            await loadMutualsBulk([...friends.map(f => f.id), ...discoverUsers.map(u => u.id)]);
            
            renderFriends();
            renderRequests();
            updateAllCounters();
            
            showToast('Vocês agora são amigos!', 'success');
        } catch (e) {
            if (btn) btn.disabled = false;
            showToast('Erro ao aceitar', 'error');
        }
    };

    window.rejectRequest = async function(rid, btn) {
        if (btn) btn.disabled = true;
        try {
            await supabase
                .from('friend_requests')
                .delete()
                .eq('id', rid);

            await loadFriendRequests();
            renderRequests();
            updateAllCounters();

            showToast('Solicitação recusada', 'info');
        } catch (e) {
            if (btn) btn.disabled = false;
            showToast('Erro ao recusar', 'error');
        }
    };

    window.cancelSentRequest = async function(rid, btn) {
        if (btn) btn.disabled = true;
        try {
            await supabase
                .from('friend_requests')
                .delete()
                .eq('id', rid);

            await loadFriendRequests();
            renderSent();
            updateAllCounters();

            showToast('Solicitação cancelada', 'info');
        } catch (e) {
            if (btn) btn.disabled = false;
            showToast('Erro ao cancelar', 'error');
        }
    };

    window.unfriendUser = async function(uid) {
        const r = await Swal.fire({
            title: 'Desfazer amizade?',
            text: 'Você deixará de seguir e ser seguido por esta pessoa.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#e8455f',
            cancelButtonColor: '#3157e8',
            confirmButtonText: 'Sim, desfazer',
            cancelButtonText: 'Cancelar'
        });

        if (!r.isConfirmed) return;

        try {
            await supabase
                .from('friends')
                .delete()
                .eq('user_id', currentUser.id)
                .eq('friend_id', uid);

            await supabase
                .from('friends')
                .delete()
                .eq('user_id', uid)
                .eq('friend_id', currentUser.id);

            await supabase
                .from('follows')
                .delete()
                .eq('follower_id', currentUser.id)
                .eq('followed_id', uid);

            await supabase
                .from('follows')
                .delete()
                .eq('follower_id', uid)
                .eq('followed_id', currentUser.id);

            followsMap.delete(uid);
            updateFollowCounts(uid, 'decrement');

            await loadFriends();
            await loadMutualsBulk([...friends.map(f => f.id), ...discoverUsers.map(u => u.id)]);

            renderFriends();
            updateAllCounters();

            showToast('Amizade desfeita', 'info');
        } catch (e) {
            showToast('Erro ao desfazer amizade', 'error');
        }
    };

    async function updateFollowCounts(tid, action) {
        const inc = action === 'increment' ? 1 : -1;

        const { data: p1 } = await supabase
            .from('profiles')
            .select('following_count')
            .eq('id', currentUser.id)
            .single();

        if (p1) {
            await supabase
                .from('profiles')
                .update({ following_count: Math.max(0, (p1.following_count || 0) + inc) })
                .eq('id', currentUser.id);
        }

        const { data: p2 } = await supabase
            .from('profiles')
            .select('followers_count')
            .eq('id', tid)
            .single();

        if (p2) {
            await supabase
                .from('profiles')
                .update({ followers_count: Math.max(0, (p2.followers_count || 0) + inc) })
                .eq('id', tid);
        }
    }

    /* =================== CONTADORES DAS ABAS ===================
       Nota: o sino NÃO é mais alterado aqui — ele é controlado
       exclusivamente por loadNotifications() + realtime, refletindo
       o mesmo número da página notificacoes.html. */
    function updateAllCounters() {
        const cf = document.getElementById('countFriends');
        if (cf) cf.textContent = friends.length > 99 ? '99+' : friends.length;

        const rb = document.getElementById('requestBadge');
        if (rb) {
            if (pendingRequests.length > 0) {
                rb.style.display = 'inline-flex';
                rb.textContent = pendingRequests.length > 99 ? '99+' : pendingRequests.length;
            } else {
                rb.style.display = 'none';
            }
        }

        const cs = document.getElementById('countSent');
        if (cs) cs.textContent = sentRequests.length > 99 ? '99+' : sentRequests.length;

        const cd = document.getElementById('countDiscover');
        if (cd) cd.textContent = discoverUsers.length > 99 ? '99+' : discoverUsers.length;
    }

    /* =================== TABS & SEARCH =================== */
    window.switchTab = function(tab) {
        currentTab = tab;

        document.querySelectorAll('.tab-btn').forEach(b => {
            const active = b.dataset.tab === tab;
            b.classList.toggle('active', active);
        });

        document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));

        const target = document.getElementById('tab' + tab.charAt(0).toUpperCase() + tab.slice(1));
        if (target) target.classList.add('active');

        searchInput.value = '';
        if (searchInputMobile) searchInputMobile.value = '';

        filteredFriends = [...friends];
        filteredDiscover = [...discoverUsers];
        loadMoreWrap.style.display = 'none';

        if (tab === 'friends') renderFriends();
        else if (tab === 'requests') renderRequests();
        else if (tab === 'sent') renderSent();
        else if (tab === 'discover') {
            renderDiscover();
            loadMoreWrap.style.display = hasMoreDiscover ? 'block' : 'none';
        }
    };

    function handleSearch(term) {
        if (currentTab === 'friends') {
            filteredFriends = friends.filter(f =>
                (f.full_name && f.full_name.toLowerCase().includes(term)) ||
                (f.username && f.username.toLowerCase().includes(term))
            );
            renderFriends();
        } else if (currentTab === 'discover') {
            filteredDiscover = discoverUsers.filter(u =>
                (u.full_name && u.full_name.toLowerCase().includes(term)) ||
                (u.username && u.username.toLowerCase().includes(term))
            );
            renderDiscover();
            loadMoreWrap.style.display = (!term && hasMoreDiscover) ? 'block' : 'none';
        }
    }

    searchInput.addEventListener('input', function() {
        const t = this.value.toLowerCase().trim();
        if (searchInputMobile) searchInputMobile.value = this.value;
        handleSearch(t);
    });

    if (searchInputMobile) {
        searchInputMobile.addEventListener('input', function() {
            const t = this.value.toLowerCase().trim();
            searchInput.value = this.value;
            handleSearch(t);
        });
    }

    /* =================== MODAL PERFIL =================== */
    window.openUserCard = async function(uid) {
        const ov = document.getElementById('userCardOverlay');
        const ct = document.getElementById('userCardContent');

        ov.classList.add('active');
        ct.innerHTML = `<div class="py-8 text-slate-500 text-sm"><i class="fas fa-spinner fa-spin mr-2 text-[#3157e8]"></i> Carregando...</div>`;

        const { data: p } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', uid)
            .single();

        if (!p) {
            ct.innerHTML = `<div class="py-8 text-slate-500 text-sm">Perfil não encontrado</div>`;
            return;
        }

        const isOwn = uid === currentUser.id;
        const isFriend = friends.some(f => f.id === uid);
        const mcount = mutualsMap.get(uid) || 0;
        const mlist = mutualProfilesMap.get(uid) || [];
        const mnames = mlist.slice(0, 2).map(x => escapeHtml(x.full_name || 'Amigo')).join(', ');

        const mav = mlist.slice(0, 3).map(x => {
            const i = (x.full_name || 'U')[0].toUpperCase();
            const c = x.avatar_color || '#3157e8';

            return x.avatar_url
                ? `<img src="${x.avatar_url}" class="w-5 h-5 rounded-full object-cover ring-2 ring-white">`
                : `<div class="w-5 h-5 rounded-full ring-2 ring-white flex items-center justify-center text-[9px] font-bold text-white" style="background:${c};">${i}</div>`;
        }).join('');

        let action = '';

        if (!isOwn) {
            if (isFriend) {
                action = `<button class="flex-1 font-semibold text-xs py-2.5 px-4 rounded-xl" style="background:#fff0f3;color:#e8455f" onclick="unfriendUser('${uid}');closeUserCard();">Desfazer Amizade</button>`;
            } else {
                action = `<button class="flex-1 font-semibold text-xs py-2.5 px-4 rounded-xl text-white" style="background:#3157e8" onclick="sendFriendRequest('${uid}',this);closeUserCard();">Adicionar Amigo</button>`;
            }
        }

        const color = p.avatar_color || '#3157e8';
        const ini = (p.full_name || 'U')[0].toUpperCase();

        ct.innerHTML = `
            <button onclick="closeUserCard()" style="position:absolute;top:12px;right:14px;width:32px;height:32px;border:0;border-radius:50%;background:#f1f4fa;color:#556;font-size:18px;cursor:pointer;">&times;</button>

            <div style="width:80px;height:80px;border-radius:22px;margin:0 auto 12px;overflow:hidden;box-shadow:0 0 0 4px #eef2ff;display:flex;align-items:center;justify-content:center;">
                ${p.avatar_url
                    ? `<img src="${p.avatar_url}" style="width:100%;height:100%;object-fit:cover;">`
                    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:26px;background:${color};">${ini}</div>`}
            </div>

            <div style="font-size:17px;font-weight:700;color:#202538;">${escapeHtml(p.full_name || 'Usuário')}${getVerifiedBadgeHtml(p)}</div>
            <div style="font-size:12px;font-weight:500;color:#9298a6;">@${escapeHtml(p.username || 'usuario')}</div>

            ${mcount > 0
                ? `<div style="margin:10px auto 0;display:inline-flex;flex-direction:column;align-items:center;gap:5px;background:#eef2ff;color:#3157e8;padding:8px 14px;border-radius:14px;">
                        <div style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;">
                            ${mav ? `<div style="display:flex;margin-right:2px;">${mav}</div>` : `<i class="fas fa-user-friends"></i>`}
                            <span>${formatCompactNumber(mcount)} amigo${mcount > 1 ? 's' : ''} em comum</span>
                        </div>
                        ${mnames ? `<span style="font-size:11px;color:#6472a8;font-weight:500;">Incluindo ${mnames}${mcount > 2 ? ` e +${formatCompactNumber(mcount - 2)}` : ''}</span>` : ''}
                   </div>`
                : ''}

            ${p.bio ? `<p style="font-size:13px;color:#6b7280;margin-top:12px;line-height:1.5;">${escapeHtml(p.bio)}</p>` : ''}

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0;padding:12px;background:#f7f9fd;border-radius:14px;">
                <div>
                    <div style="font-size:16px;font-weight:700;color:#202538;">${formatCompactNumber(p.followers_count || 0)}</div>
                    <div style="font-size:11px;color:#9298a6;font-weight:500;">Seguidores</div>
                </div>
                <div>
                    <div style="font-size:16px;font-weight:700;color:#202538;">${formatCompactNumber(p.following_count || 0)}</div>
                    <div style="font-size:11px;color:#9298a6;font-weight:500;">Seguindo</div>
                </div>
            </div>

            <div style="display:flex;gap:8px;">
                ${action}
                <button class="flex-1 font-semibold text-xs py-2.5 px-4 rounded-xl" style="background:#f1f4fa;color:#556" onclick="closeUserCard();safeNavigate('perfil.html?id=${uid}')">Ver Perfil</button>
            </div>
        `;
    };

    window.safeNavigate = safeNavigate;

    window.closeUserCard = function() {
        document.getElementById('userCardOverlay').classList.remove('active');
    };

    document.addEventListener('DOMContentLoaded', () => {
        lucide.createIcons();
        init();
    });

    })();
