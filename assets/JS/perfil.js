    (function() {
            'use strict';

            let currentUser = null;
            let profileUserId = null;
            let profileData = null;
            let allPosts = [];
            let filteredPosts = [];
            let isOwnProfile = false;
            let isFollowing = false;
            let currentFilter = 'all';
            let hasActiveStory = false;
            let hasSeenStory = false;
            let isLive = false;
            let liveId = null;
            let userLikedPostIds = new Set();
            let selectedPostId = null;
            let postToDeleteId = null;
            let currentSort = 'recent';
            let currentLayout = 'list';
            const audioPlayers = {};

            const container = document.getElementById('profileContainer');

            /* ============================================================
               UTILITÁRIOS
               ============================================================ */
            function showToast(message, type = 'success') {
                const toastContainer = document.getElementById('toastContainer');
                if (!toastContainer) return;
                const toast = document.createElement('div');
                toast.className = `toast ${type}`;
                toast.innerHTML = `<i class="fas ${type === 'error' ? 'fa-exclamation-circle' : 'fa-check-circle'}"></i> ${escapeHtml(message)}`;
                toastContainer.appendChild(toast);
                setTimeout(() => {
                    toast.style.opacity = '0';
                    toast.style.transform = 'translateY(-10px)';
                    toast.style.transition = 'all 0.3s';
                    setTimeout(() => toast.remove(), 300);
                }, 3000);
            }
            window.showToast = showToast;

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

            function formatNumber(n) {
                n = Number(n) || 0;
                if (n < 1000) return n.toString();
                if (n < 1000000) return (n / 1000).toFixed(1).replace('.0', '').replace('.', ',') + 'K';
                if (n < 1000000000) return (n / 1000000).toFixed(1).replace('.0', '').replace('.', ',') + 'M';
                return (n / 1000000000).toFixed(1).replace('.0', '').replace('.', ',') + 'B';
            }

            function formatDuration(seconds) {
                if (seconds === null || seconds === undefined || isNaN(seconds)) return '0:00';
                const s = Math.floor(Number(seconds));
                const m = Math.floor(s / 60);
                const sec = s % 60;
                return m + ':' + sec.toString().padStart(2, '0');
            }

            function formatUsername(profile, email) {
                if (!profile) profile = {};
                let un = (profile.username || '').trim();
                if (un.includes('@')) un = un.split('@')[0];
                un = un.replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase();
                if (!un && email) un = email.split('@')[0].replace(/[^a-zA-Z0-9_.]/g, '').toLowerCase();
                if (!un) un = (profile.full_name || '').toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_.]/g, '');
                return un || 'usuario';
            }

            function getTimeAgo(date) {
                const diff = Date.now() - new Date(date).getTime();
                const m = Math.floor(diff / 60000);
                const h = Math.floor(diff / 3600000);
                const d = Math.floor(diff / 86400000);
                if (m < 1) return 'agora';
                if (m < 60) return m + 'm';
                if (h < 24) return h + 'h';
                if (d < 7) return d + 'd';
                return new Date(date).toLocaleDateString('pt-BR');
            }

            function escapeHtml(text) {
                const div = document.createElement('div');
                div.textContent = text;
                return div.innerHTML;
            }

            /* ============================================================
               AUTENTICAÇÃO & CARREGAMENTO DE DADOS
               ============================================================ */
            async function checkAuth() {
                try {
                    const { data, error } = await supabase.auth.getSession();
                    if (error || !data.session) {
                        window.location.href = 'index.html';
                        return;
                    }
                    currentUser = data.session.user;

                    const params = new URLSearchParams(window.location.search);
                    const userId = params.get('id');

                    if (userId) {
                        profileUserId = userId;
                        isOwnProfile = userId === currentUser.id;
                    } else {
                        profileUserId = currentUser.id;
                        isOwnProfile = true;
                    }

                    await loadProfileData();
                } catch (err) {
                    console.error('Erro na autenticação:', err);
                }
            }

            async function loadProfileData() {
                try {
                    const [profileRes, postsRes, storiesRes, livesRes, notifRes, likesRes] = await Promise.all([
                        supabase.from('profiles').select('*').eq('id', profileUserId).single(),
                        supabase.from('posts').select(`*, profiles:user_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)`)
                            .eq('user_id', profileUserId).order('created_at', { ascending: false }).limit(100),
                        supabase.from('stories').select('id').eq('user_id', profileUserId)
                            .gte('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
                        supabase.from('live_streams').select('id').eq('host_id', profileUserId).eq('status', 'live').limit(1),
                        supabase.from('notifications').select('id').eq('user_id', currentUser.id).eq('read', false),
                        supabase.from('likes').select('post_id').eq('user_id', currentUser.id)
                    ]);

                    if (profileRes.error || !profileRes.data) {
                        container.innerHTML = `
                            <div class="empty-state">
                                <div class="empty-ico"><i class="fas fa-user-slash"></i></div>
                                <h3>Perfil não encontrado</h3>
                                <p>Este usuário pode não existir ou foi removido.</p>
                            </div>`;
                        return;
                    }

                    profileData = profileRes.data;
                    allPosts = postsRes.data || [];
                    if (likesRes.data) userLikedPostIds = new Set(likesRes.data.map(l => l.post_id));

                    if (!isOwnProfile) {
                        const { data: followData } = await supabase.from('friends').select('id')
                            .eq('user_id', currentUser.id).eq('friend_id', profileUserId).maybeSingle();
                        isFollowing = !!followData;
                    }

                    hasActiveStory = storiesRes.data && storiesRes.data.length > 0;
                    try {
                        const stored = localStorage.getItem('zonne_seen_stories');
                        if (stored) hasSeenStory = !!JSON.parse(stored).find(item => item.id === profileUserId);
                    } catch (e) {}

                    isLive = livesRes.data && livesRes.data.length > 0;
                    liveId = isLive ? livesRes.data[0].id : null;

                    const badge = document.getElementById('notifBadge');
                    if (notifRes.data && notifRes.data.length > 0) {
                        badge.style.display = 'flex';
                        badge.textContent = notifRes.data.length > 9 ? '9+' : notifRes.data.length;
                    }

                    if (allPosts.length > 0) {
                        const postIds = allPosts.map(p => p.id);
                        const { data: allLikes } = await supabase.from('likes').select('post_id').in('post_id', postIds);
                        const likesMap = {};
                        if (allLikes) allLikes.forEach(l => { likesMap[l.post_id] = (likesMap[l.post_id] || 0) + 1; });
                        allPosts.forEach(p => { p.likes_count = likesMap[p.id] || 0; });
                    }

                    filteredPosts = allPosts;
                    renderProfile();

                } catch (error) {
                    console.error('Erro:', error);
                    container.innerHTML = `
                        <div class="empty-state">
                            <div class="empty-ico"><i class="fas fa-wifi"></i></div>
                            <h3>Erro ao carregar perfil</h3>
                            <p>Verifique sua conexão e tente novamente.</p>
                        </div>`;
                }
            }

            /* ============================================================
               FILTROS, ORDENAÇÃO & RENDERIZAÇÃO
               ============================================================ */
            function applyFiltersAndSort() {
                let list = [...allPosts];

                if (currentFilter === 'image') {
                    list = list.filter(p => {
                        if (p.media_type === 'image' || p.media_type === 'audio') return true;
                        return Array.isArray(p.media_urls) && p.media_urls.length > 0;
                    });
                } else if (currentFilter === 'video') {
                    list = list.filter(p => p.media_type === 'video');
                } else if (currentFilter === 'audio') {
                    list = list.filter(p => p.media_type === 'audio' || p.audio_url);
                } else if (currentFilter === 'text') {
                    list = list.filter(p => !p.media_url && !p.audio_url);
                }

                if (currentSort === 'oldest') {
                    list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
                } else if (currentSort === 'likes') {
                    list.sort((a, b) => (b.likes_count || 0) - (a.likes_count || 0));
                } else {
                    list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                }

                filteredPosts = list;
            }

            function filterPosts(filter) {
                currentFilter = filter;
                applyFiltersAndSort();
                renderPosts();
                updateTabs();
            }

            window.sortPosts = function(sortType) {
                currentSort = sortType;
                applyFiltersAndSort();
                renderPosts();
                document.querySelectorAll('.sort-pill').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.sort === currentSort);
                });
            };

            window.setPostLayout = function(layout) {
                currentLayout = layout;
                const listEl = document.getElementById('postsList');
                if (listEl) {
                    listEl.classList.toggle('grid-view', currentLayout === 'grid');
                }
                document.querySelectorAll('.layout-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.layout === currentLayout);
                });
            };

            function updateTabs() {
                document.querySelectorAll('.tab').forEach(t => {
                    t.classList.toggle('active', t.dataset.filter === currentFilter);
                });
            }

            function renderProfile() {
                if (!profileData) return;

                const avatarUrl = profileData.avatar_url;
                const color = profileData.avatar_color || '#2575fc';
                const initial = (profileData.full_name || 'U')[0].toUpperCase();
                const fullName = profileData.full_name || 'Usuário';
                const username = formatUsername(profileData, isOwnProfile ? currentUser.email : null);
                const bio = profileData.bio || '';
                const followers = formatNumber(profileData.followers_count || 0);
                const following = formatNumber(profileData.following_count || 0);
                const postsCount = formatNumber(allPosts.length);
                const verifiedBadge = getVerifiedBadgeHtml(profileData);

                document.getElementById('topTitle').innerHTML = `${escapeHtml(fullName)} ${verifiedBadge} <span class="posts-count">${postsCount} posts</span>`;

                let actionsHtml = isOwnProfile 
                    ? `<button onclick="editProfile()"><i class="fas fa-sliders-h" style="margin-right:6px;"></i>Editar perfil</button>`
                    : `<button class="btn-follow ${isFollowing ? 'following' : ''}" onclick="toggleFollow()">${isFollowing ? 'Seguindo' : 'Seguir'}</button>`;

                let avatarClass = 'avatar-large';
                if (isLive || hasActiveStory) {
                    avatarClass += ' has-story';
                    if (hasSeenStory && !isLive) avatarClass += ' seen';
                }

                container.innerHTML = `
                    <div class="profile-card">
                        <div class="profile-banner"></div>
                        <div class="profile-info">
                            <div class="profile-top">
                                <div class="${avatarClass}" onclick="${hasActiveStory && !isLive ? `openStory('${profileUserId}')` : ''}">
                                    ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` : `<div class="fallback" style="background:${color};">${initial}</div>`}
                                </div>
                                <div class="profile-actions">${actionsHtml}</div>
                            </div>
                            <div class="profile-name">${escapeHtml(fullName)} ${verifiedBadge}</div>
                            <div class="profile-username">@${escapeHtml(username)}</div>
                            ${bio ? `<div class="profile-bio">${escapeHtml(bio)}</div>` : ''}
                            ${isOwnProfile ? `<button class="edit-bio-btn" onclick="openBioModal()"><i class="fas fa-pen"></i> ${bio ? 'Editar bio' : 'Adicionar bio'}</button>` : ''}
                            <div class="profile-stats">
                                <div class="stat-pill">
                                    <strong>${postsCount}</strong>
                                    <span>Publicações</span>
                                </div>
                                <div class="stat-pill">
                                    <strong>${followers}</strong>
                                    <span>Seguidores</span>
                                </div>
                                <div class="stat-pill">
                                    <strong>${following}</strong>
                                    <span>Seguindo</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="tabs-wrapper">
                        <div class="tabs-container">
                            <button class="tab ${currentFilter === 'all' ? 'active' : ''}" data-filter="all" onclick="filterPosts('all')">Todos</button>
                            <button class="tab ${currentFilter === 'image' ? 'active' : ''}" data-filter="image" onclick="filterPosts('image')">Fotos</button>
                            <button class="tab ${currentFilter === 'video' ? 'active' : ''}" data-filter="video" onclick="filterPosts('video')">Vídeos</button>
                            <button class="tab ${currentFilter === 'audio' ? 'active' : ''}" data-filter="audio" onclick="filterPosts('audio')">Áudios</button>
                            <button class="tab ${currentFilter === 'text' ? 'active' : ''}" data-filter="text" onclick="filterPosts('text')">Textos</button>
                        </div>
                        <div class="posts-toolbar">
                            <div class="sort-pills">
                                <button class="sort-pill ${currentSort === 'recent' ? 'active' : ''}" data-sort="recent" onclick="sortPosts('recent')">Mais recentes</button>
                                <button class="sort-pill ${currentSort === 'likes' ? 'active' : ''}" data-sort="likes" onclick="sortPosts('likes')">Mais curtidos</button>
                                <button class="sort-pill ${currentSort === 'oldest' ? 'active' : ''}" data-sort="oldest" onclick="sortPosts('oldest')">Mais antigos</button>
                            </div>
                            <div class="layout-toggle">
                                <button class="layout-btn ${currentLayout === 'list' ? 'active' : ''}" data-layout="list" onclick="setPostLayout('list')" title="Visualização em lista">
                                    <i class="fas fa-bars"></i>
                                </button>
                                <button class="layout-btn ${currentLayout === 'grid' ? 'active' : ''}" data-layout="grid" onclick="setPostLayout('grid')" title="Visualização em grade">
                                    <i class="fas fa-th-large"></i>
                                </button>
                            </div>
                        </div>
                    </div>

                    <div class="posts-list ${currentLayout === 'grid' ? 'grid-view' : ''}" id="postsList"></div>
                `;

                applyFiltersAndSort();
                renderPosts();
                document.title = `${fullName} (@${username}) · Zonne`;
            }

            function renderPosts() {
                const list = document.getElementById('postsList');
                if (!list) return;

                if (filteredPosts.length === 0) {
                    list.innerHTML = `
                        <div class="empty-state">
                            <div class="empty-ico"><i class="fas fa-feather-alt"></i></div>
                            <h3>Nenhuma publicação encontrada</h3>
                            <p>Ainda não há conteúdo nesta categoria.</p>
                        </div>`;
                    return;
                }

                list.innerHTML = filteredPosts.map(post => renderPostCard(post)).join('');
                initPostCarousels();
            }

            function renderPostCard(post) {
                const mediaUrl = post.media_url;
                const mediaType = post.media_type;
                const audioUrl = post.audio_url;
                const content = post.content || '';
                
                const isVideo = mediaType === 'video';
                const isAudioOnly = mediaType === 'audio' && !mediaUrl;
                const isAudioWithPhoto = !!(audioUrl && mediaUrl);
                
                const mediaUrls = Array.isArray(post.media_urls) ? post.media_urls : [];
                const hasCarousel = mediaUrls.length > 1;
                const displayUrl = hasCarousel ? mediaUrls[0] : mediaUrl;

                const likes = post.likes_count || 0;
                const comments = post.comments_count || 0;
                const views = post.views_count || 0;
                const timeAgo = getTimeAgo(post.created_at);
                const isLiked = userLikedPostIds.has(post.id);

                const avatarUrl = profileData.avatar_url;
                const color = profileData.avatar_color || '#2575fc';
                const initial = (profileData.full_name || 'U')[0].toUpperCase();
                const fullName = profileData.full_name || 'Usuário';
                const username = formatUsername(profileData, isOwnProfile ? currentUser.email : null);
                const verifiedBadge = getVerifiedBadgeHtml(profileData);

                let mediaHtml = '';

                if (isVideo) {
                    mediaHtml = `
                        <div class="post-media" onclick="event.stopPropagation(); goToPost('${post.id}')">
                            <video src="${mediaUrl}#t=0.1" muted preload="metadata"></video>
                        </div>
                    `;
                } else if (isAudioWithPhoto) {
                    mediaHtml = `
                        <div class="post-media" style="position:relative;">
                            <img src="${displayUrl}" alt="Post" loading="lazy" onclick="event.stopPropagation(); goToPost('${post.id}')">
                            <button class="audio-overlay-play" data-audio="${audioUrl}" onclick="event.stopPropagation(); toggleAudioOverlay(this)">
                                <i class="fas fa-play"></i>
                            </button>
                            <div class="audio-overlay-progress" style="display:none; position:absolute; bottom:0; left:0; width:100%; height:4px; background:rgba(255,255,255,0.4);">
                                <div style="height:100%; background:var(--accent); width:0%;"></div>
                            </div>
                        </div>
                    `;
                } else if (hasCarousel) {
                    mediaHtml = `
                        <div class="post-media media-carousel" id="carousel-${post.id}" data-current="0" data-total="${mediaUrls.length}" onclick="event.stopPropagation()">
                            <div class="carousel-track">
                                ${mediaUrls.map(url => `<div class="carousel-slide"><img src="${url}" loading="lazy"></div>`).join('')}
                            </div>
                            <button class="carousel-nav prev" onclick="carouselNav('${post.id}', -1)"><i class="fas fa-chevron-left"></i></button>
                            <button class="carousel-nav next" onclick="carouselNav('${post.id}', 1)"><i class="fas fa-chevron-right"></i></button>
                            <div class="carousel-counter"><i class="fas fa-images"></i> 1/${mediaUrls.length}</div>
                            <div class="carousel-dots">
                                ${mediaUrls.map((_, i) => `<div class="c-dot ${i===0?'active':''}" onclick="carouselGoTo('${post.id}', ${i})"></div>`).join('')}
                            </div>
                        </div>
                    `;
                } else if (displayUrl) {
                    mediaHtml = `
                        <div class="post-media" onclick="event.stopPropagation(); goToPost('${post.id}')">
                            <img src="${displayUrl}" alt="Post" loading="lazy">
                        </div>
                    `;
                } else if (isAudioOnly) {
                    const dur = formatDuration(post.audio_duration || 0);
                    mediaHtml = `
                        <div class="audio-mini-player" data-audio="${mediaUrl}" data-duration="${post.audio_duration || 0}" onclick="event.stopPropagation();">
                            <button class="am-play" onclick="event.stopPropagation(); toggleAudioPlayer(this)">
                                <i class="fas fa-play"></i>
                            </button>
                            <div class="am-info">
                                <div class="am-bar"><div class="am-bar-fill"></div></div>
                                <div class="am-time"><span class="am-current">0:00</span><span class="am-total">${dur}</span></div>
                            </div>
                        </div>
                    `;
                }

                const optionsBtn = isOwnProfile ? `
                    <button class="post-options-btn" onclick="event.stopPropagation(); openPostOptions(event, '${post.id}')" aria-label="Opções">
                        <i class="fas fa-ellipsis-h"></i>
                    </button>
                ` : '';

                return `
                    <div class="post-card" data-post-id="${post.id}">
                        <div class="post-avatar" onclick="goToPost('${post.id}')">
                            ${avatarUrl ? `<img src="${avatarUrl}" alt="">` : `<div class="fallback" style="background:${color};">${initial}</div>`}
                        </div>
                        <div class="post-body">
                            <div class="post-header">
                                <div class="header-info">
                                    <span class="name" onclick="event.stopPropagation(); goToMyProfile()">${escapeHtml(fullName)}</span>
                                    ${verifiedBadge}
                                    <span class="dot-sep"></span>
                                    <span class="username">@${escapeHtml(username)}</span>
                                    <span class="dot-sep"></span>
                                    <span>${timeAgo}</span>
                                    ${post.updated_at && post.updated_at !== post.created_at ? `<span class="edited-tag">(editado)</span>` : ''}
                                </div>
                                ${optionsBtn}
                            </div>
                            ${content ? `<div class="post-text" onclick="goToPost('${post.id}')">${escapeHtml(content)}</div>` : ''}
                            ${mediaHtml}
                            <div class="post-actions">
                                <button class="action like-btn ${isLiked ? 'liked' : ''}" data-post-id="${post.id}" onclick="event.stopPropagation(); toggleLike(this, '${post.id}')">
                                    <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i>
                                    <span>${formatNumber(likes)}</span>
                                </button>
                                <button class="action" onclick="event.stopPropagation(); goToPost('${post.id}')">
                                    <i class="far fa-comment"></i>
                                    <span>${formatNumber(comments)}</span>
                                </button>
                                <button class="action" onclick="event.stopPropagation(); showToast('Link copiado!', 'success')">
                                    <i class="fas fa-share-alt"></i>
                                </button>
                                ${views > 0 ? `<button class="action" style="cursor:default; margin-left:auto;"><i class="fas fa-eye"></i><span>${formatNumber(views)}</span></button>` : ''}
                            </div>
                        </div>
                    </div>
                `;
            }

            /* ============================================================
               CARROSSEL DE IMAGENS
               ============================================================ */
            function initPostCarousels() {
                document.querySelectorAll('.media-carousel').forEach(carousel => {
                    if (carousel.dataset.bound) return;
                    carousel.dataset.bound = '1';
                    
                    let startX = 0, startY = 0, isDragging = false, isHorizontal = null;
                    const postId = carousel.id.replace('carousel-', '');

                    carousel.addEventListener('touchstart', (e) => {
                        startX = e.touches[0].clientX;
                        startY = e.touches[0].clientY;
                        isDragging = true;
                        isHorizontal = null;
                    }, { passive: true });

                    carousel.addEventListener('touchmove', (e) => {
                        if (!isDragging) return;
                        const dx = e.touches[0].clientX - startX;
                        const dy = e.touches[0].clientY - startY;
                        if (isHorizontal === null) {
                            isHorizontal = Math.abs(dx) > Math.abs(dy);
                        }
                        if (isHorizontal) e.preventDefault();
                    }, { passive: false });

                    carousel.addEventListener('touchend', (e) => {
                        if (!isDragging) return;
                        isDragging = false;
                        const dx = e.changedTouches[0].clientX - startX;
                        if (isHorizontal && Math.abs(dx) > 40) {
                            if (dx < 0) carouselNav(postId, 1);
                            else carouselNav(postId, -1);
                        }
                    }, { passive: true });
                });
            }

            window.carouselNav = function(postId, direction) {
                const carousel = document.getElementById(`carousel-${postId}`);
                if (!carousel) return;
                let current = parseInt(carousel.dataset.current) || 0;
                const total = parseInt(carousel.dataset.total) || 1;
                let next = current + direction;
                if (next < 0) next = 0;
                if (next >= total) next = total - 1;
                carouselGoTo(postId, next);
            };

            window.carouselGoTo = function(postId, index) {
                const carousel = document.getElementById(`carousel-${postId}`);
                if (!carousel) return;
                const track = carousel.querySelector('.carousel-track');
                const dots = carousel.querySelectorAll('.c-dot');
                const counter = carousel.querySelector('.carousel-counter');
                const total = parseInt(carousel.dataset.total) || 1;

                track.style.transform = `translateX(-${index * 100}%)`;
                carousel.dataset.current = index;
                dots.forEach((d, i) => d.classList.toggle('active', i === index));
                counter.innerHTML = `<i class="fas fa-images"></i> ${index + 1}/${total}`;
            };

            /* ============================================================
               EDITAR & EXCLUIR PUBLICAÇÃO (Via Modais Dedicados)
               ============================================================ */
            window.openPostOptions = function(e, postId) {
                e.stopPropagation();
                selectedPostId = postId;
                postToDeleteId = postId;
                const menu = document.getElementById('postOptionsMenu');
                const rect = e.currentTarget.getBoundingClientRect();
                menu.style.top = (rect.bottom + 8) + 'px';
                menu.style.left = Math.max(12, rect.right - 190) + 'px';
                menu.classList.add('active');
            };

            window.openEditPostModal = function() {
                document.getElementById('postOptionsMenu').classList.remove('active');
                if (!selectedPostId) return;
                const post = allPosts.find(p => p.id === selectedPostId);
                if (!post) return;

                const input = document.getElementById('editPostInput');
                input.value = post.content || '';
                document.getElementById('editPostModal').classList.add('active');
                setTimeout(() => input.focus(), 100);
            };

            window.closeEditPostModal = function() {
                document.getElementById('editPostModal').classList.remove('active');
                selectedPostId = null;
            };

            window.executeEditPost = async function() {
                if (!selectedPostId) return;
                const newContent = document.getElementById('editPostInput').value.trim();
                const saveBtn = document.getElementById('savePostBtn');
                const originalText = saveBtn.textContent;

                saveBtn.disabled = true;
                saveBtn.textContent = 'Salvando...';

                try {
                    const updatedAt = new Date().toISOString();
                    const { error } = await supabase
                        .from('posts')
                        .update({ content: newContent })
                        .eq('id', selectedPostId)
                        .eq('user_id', currentUser.id);

                    if (error) throw error;

                    const post = allPosts.find(p => p.id === selectedPostId);
                    if (post) {
                        post.content = newContent;
                        post.updated_at = updatedAt;
                    }

                    applyFiltersAndSort();
                    renderPosts();
                    closeEditPostModal();
                } catch (error) {
                    console.error('Erro ao editar publicação:', error);
                    saveBtn.textContent = 'Tentar novamente';
                } finally {
                    saveBtn.disabled = false;
                    if (saveBtn.textContent === 'Salvando...') {
                        saveBtn.textContent = originalText;
                    }
                }
            };

            window.confirmDeletePost = function() {
                document.getElementById('postOptionsMenu').classList.remove('active');
                postToDeleteId = selectedPostId;
                document.getElementById('deleteConfirmModal').classList.add('active');
            };

            window.closeDeleteModal = function() {
                document.getElementById('deleteConfirmModal').classList.remove('active');
                selectedPostId = null;
                postToDeleteId = null;
            };

            window.executeDeletePost = async function() {
                const targetId = postToDeleteId || selectedPostId;
                if (!targetId) return;
                try {
                    const post = allPosts.find(p => p.id === targetId);
                    if (post && post.media_url && post.media_url.includes('/posts/')) {
                        const fileName = post.media_url.split('/').pop();
                        await supabase.storage.from('posts').remove([fileName]);
                    }
                    if (post && post.audio_url && post.audio_url.includes('/posts/')) {
                        const fileName = post.audio_url.split('/').pop();
                        await supabase.storage.from('posts').remove([fileName]);
                    }

                    const { error } = await supabase.from('posts').delete().eq('id', targetId).eq('user_id', currentUser.id);
                    if (error) throw error;

                    allPosts = allPosts.filter(p => p.id !== targetId);
                    filteredPosts = filteredPosts.filter(p => p.id !== targetId);
                    renderProfile();
                    
                    closeDeleteModal();
                } catch (error) {
                    console.error(error);
                }
            };

            window.toggleAudioPlayer = function(btn) {
                const player = btn.closest('.audio-mini-player');
                if (!player) return;

                const audioUrl = player.dataset.audio;
                const icon = btn.querySelector('i');
                const barFill = player.querySelector('.am-bar-fill');
                const bar = player.querySelector('.am-bar');
                const timeCurrent = player.querySelector('.am-current');
                const timeTotal = player.querySelector('.am-total');

                let audio = audioPlayers[audioUrl];

                if (!audio) {
                    audio = new Audio(audioUrl);
                    audioPlayers[audioUrl] = audio;

                    audio.addEventListener('loadedmetadata', () => {
                        if (isFinite(audio.duration) && audio.duration > 0) {
                            timeTotal.textContent = formatDuration(audio.duration);
                        }
                    });

                    audio.addEventListener('timeupdate', () => {
                        if (!audio.duration || !isFinite(audio.duration)) return;
                        const pct = (audio.currentTime / audio.duration) * 100;
                        barFill.style.width = pct + '%';
                        timeCurrent.textContent = formatDuration(audio.currentTime);
                    });

                    audio.addEventListener('ended', () => {
                        icon.className = 'fas fa-play';
                        barFill.style.width = '0%';
                        timeCurrent.textContent = '0:00';
                    });

                    bar.addEventListener('click', (e) => {
                        if (!audio.duration || !isFinite(audio.duration)) return;
                        const rect = bar.getBoundingClientRect();
                        const pct = (e.clientX - rect.left) / rect.width;
                        audio.currentTime = Math.max(0, Math.min(1, pct)) * audio.duration;
                    });
                }

                if (audio.paused) {
                    Object.keys(audioPlayers).forEach(url => {
                        if (url !== audioUrl && !audioPlayers[url].paused) {
                            audioPlayers[url].pause();
                            document.querySelectorAll(`.audio-mini-player[data-audio="${url}"] .am-play i`).forEach(i => i.className = 'fas fa-play');
                            document.querySelectorAll(`.audio-overlay-play[data-audio="${url}"] i`).forEach(i => i.className = 'fas fa-play');
                        }
                    });
                    audio.play().catch(() => {});
                    icon.className = 'fas fa-pause';
                } else {
                    audio.pause();
                    icon.className = 'fas fa-play';
                }
            };

            window.toggleAudioOverlay = function(btn) {
                const audioUrl = btn.dataset.audio;
                const icon = btn.querySelector('i');
                let audio = audioPlayers[audioUrl];
                const mediaContainer = btn.closest('.post-media');
                const progressBar = mediaContainer.querySelector('.audio-overlay-progress');
                const progressFill = progressBar.querySelector('div');

                if (!audio) {
                    audio = new Audio(audioUrl);
                    audioPlayers[audioUrl] = audio;
                    audio.addEventListener('timeupdate', () => {
                        if (!audio.duration || !isFinite(audio.duration)) return;
                        progressFill.style.width = ((audio.currentTime / audio.duration) * 100) + '%';
                    });
                    audio.addEventListener('ended', () => {
                        icon.className = 'fas fa-play';
                        progressFill.style.width = '0%';
                        progressBar.style.display = 'none';
                    });
                }

                if (audio.paused) {
                    Object.keys(audioPlayers).forEach(url => {
                        if (url !== audioUrl && !audioPlayers[url].paused) {
                            audioPlayers[url].pause();
                            document.querySelectorAll(`.audio-overlay-play[data-audio="${url}"] i`).forEach(i => i.className = 'fas fa-play');
                            document.querySelectorAll(`.audio-mini-player[data-audio="${url}"] .am-play i`).forEach(i => i.className = 'fas fa-play');
                        }
                    });
                    audio.play().catch(() => {});
                    icon.className = 'fas fa-pause';
                    progressBar.style.display = 'block';
                } else {
                    audio.pause();
                    icon.className = 'fas fa-play';
                }
            };

            /* ============================================================
               CURTIR PUBLICAÇÃO
               ============================================================ */
            let isLiking = false;
            
            window.toggleLike = async function(btn, postId) {
                if (!currentUser || isLiking) return;
                isLiking = true;

                const icon = btn.querySelector('i');
                const countSpan = btn.querySelector('span');
                const isLiked = userLikedPostIds.has(postId);
                
                let currentCount = parseInt(countSpan.textContent.replace(/[^\d]/g, '')) || 0;
                if (countSpan.textContent.includes('K')) currentCount *= 1000;
                if (countSpan.textContent.includes('M')) currentCount *= 1000000;

                try {
                    if (isLiked) {
                        await supabase.from('likes').delete().eq('post_id', postId).eq('user_id', currentUser.id);
                        userLikedPostIds.delete(postId);
                        btn.classList.remove('liked');
                        icon.className = 'far fa-heart';
                        countSpan.textContent = formatNumber(Math.max(0, currentCount - 1));
                    } else {
                        await supabase.from('likes').insert({ post_id: postId, user_id: currentUser.id });
                        userLikedPostIds.add(postId);
                        btn.classList.add('liked');
                        icon.className = 'fas fa-heart';
                        countSpan.textContent = formatNumber(currentCount + 1);
                    }
                } catch (e) {
                    console.error(e);
                } finally {
                    isLiking = false;
                }
            };

            document.addEventListener('click', (e) => {
                const menu = document.getElementById('postOptionsMenu');
                if (menu && !menu.contains(e.target) && !e.target.closest('.post-options-btn')) {
                    menu.classList.remove('active');
                }
            });

            /* ============================================================
               SEGUIR, BIO & COR DO SELO VERIFICADO
               ============================================================ */
            window.toggleFollow = async function() {
                if (!currentUser || isOwnProfile) return;
                const btn = document.querySelector('.btn-follow');
                try {
                    if (isFollowing) {
                        await supabase.from('friends').delete().eq('user_id', currentUser.id).eq('friend_id', profileUserId);
                        isFollowing = false;
                        btn.classList.remove('following');
                        btn.textContent = 'Seguir';
                    } else {
                        await supabase.from('friends').insert({ user_id: currentUser.id, friend_id: profileUserId });
                        isFollowing = true;
                        btn.classList.add('following');
                        btn.textContent = 'Seguindo';
                    }
                } catch (e) {
                    console.error(e);
                }
            };

            window.openBioModal = function() {
                const input = document.getElementById('bioInput');
                input.value = profileData.bio || '';
                document.getElementById('editBioModal').classList.add('active');
                setTimeout(() => input.focus(), 100);
            };

            window.closeBioModal = function() {
                document.getElementById('editBioModal').classList.remove('active');
            };

            window.saveBioModal = async function() {
                const newBio = document.getElementById('bioInput').value.trim();
                try {
                    const { error } = await supabase.from('profiles').update({ bio: newBio }).eq('id', currentUser.id);
                    if (error) throw error;
                    profileData.bio = newBio;
                    renderProfile();
                    closeBioModal();
                } catch (error) {
                    console.error('Erro ao atualizar bio:', error);
                }
            };

            window.editProfile = () => window.location.href = 'definicao.html';
            window.openStory = (u) => window.location.href = 'feed.html?story=' + u;
            window.goBack = () => window.history.back();
            window.goToFeed = () => window.location.href = 'feed.html';
            window.goToExplore = () => window.location.href = 'feed.html?tab=explore';
            window.goToCreatePost = () => window.location.href = 'feed.html?tab=create';
            window.goToMyProfile = () => window.location.href = 'perfil.html';
            window.goToPost = (id) => window.location.href = 'post.html?id=' + id;
            window.openNotifications = () => window.location.href = 'notificacoes.html';
            window.openMessages = () => window.location.href = 'chat.html';
            window.openDefinicao = () => window.location.href = 'definicao.html';
            window.filterPosts = filterPosts;

            document.addEventListener('DOMContentLoaded', () => { checkAuth(); });
        })();

