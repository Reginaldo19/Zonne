
        (function() {
            'use strict';

            let currentUser = null;
            let currentProfile = null;
            let postData = null;
            let userLikes = new Set();
            let savedPosts = new Set();
            let feedPostIds = [];
            let currentFeedIndex = -1;
            let postTouchSwipeBound = false;

            const container = document.getElementById('postContainer');
            const scrollEl = document.getElementById('postScroll');
            const sendBtn = document.getElementById('sendCommentBtn');

            // ===== REELS =====
            let reelsPosts = [];
            let currentReelsIndex = 0;

            // ===== GRAVAÇÃO DE ÁUDIO =====
            let mediaRecorder = null;
            let audioChunks = [];
            let isRecording = false;
            let recordingStartTime = 0;
            let recordingTimerInterval = null;
            let recordedAudioBlob = null;
            let recordedAudioUrl = null;
            let recordedAudioDuration = 0;
            let recordedAudioPlayer = null;

            // ===== MAPA GLOBAL DE PLAYERS =====
            const activeAudioPlayers = new Set();
            let toastTimeout = null;

            // ============================================================
            // TOAST NOTIFICATION (Substitui alert nativo)
            // ============================================================
            function showToast(message, iconClass = 'fas fa-check-circle') {
                const toast = document.getElementById('toastNotification');
                const msgEl = document.getElementById('toastMessage');
                const iconEl = toast.querySelector('i');
                msgEl.textContent = message;
                iconEl.className = iconClass;
                toast.classList.add('show');
                clearTimeout(toastTimeout);
                toastTimeout = setTimeout(() => {
                    toast.classList.remove('show');
                }, 3000);
            }

            // ============================================================
            // CONFIRM MODAL (Promise)
            // ============================================================
            function showConfirm(title, message) {
                return new Promise(function(resolve) {
                    const modal = document.getElementById('confirmModal');
                    document.getElementById('confirmTitle').textContent = title;
                    document.getElementById('confirmMessage').textContent = message;
                    modal.classList.add('active');
                    const ok = document.getElementById('confirmOk');
                    const cancel = document.getElementById('confirmCancel');
                    const cleanup = function() {
                        modal.classList.remove('active');
                        ok.removeEventListener('click', onOk);
                        cancel.removeEventListener('click', onCancel);
                    };
                    const onOk = function() { cleanup(); resolve(true); };
                    const onCancel = function() { cleanup(); resolve(false); };
                    ok.addEventListener('click', onOk);
                    cancel.addEventListener('click', onCancel);
                });
            }

            // ============================================================
            // FORMATAÇÃO DE TEMPO
            // ============================================================
            function formatDuration(seconds) {
                if (seconds === null || seconds === undefined) return '0:00';
                let s = Number(seconds);
                if (!isFinite(s) || isNaN(s) || s < 0) return '0:00';
                s = Math.floor(s);
                const m = Math.floor(s / 60);
                const sec = s % 60;
                return m + ':' + sec.toString().padStart(2, '0');
            }

            function getTimeAgo(date) {
                const diff = Date.now() - new Date(date).getTime();
                const m = Math.floor(diff / 60000),
                    h = Math.floor(diff / 3600000),
                    d = Math.floor(diff / 86400000);
                if (m < 1) return 'agora';
                if (m < 60) return `${m}m`;
                if (h < 24) return `${h}h`;
                if (d < 7) return `${d}d`;
                return new Date(date).toLocaleDateString('pt-BR');
            }

            function escapeHtml(text) {
                const div = document.createElement('div');
                div.textContent = text;
                return div.innerHTML;
            }

            // Selo de verificação do perfil (Supabase).
            function isVerifiedProfile(profile) {
                if (!profile) return false;
                const value = profile.is_verified ?? profile.verified ?? profile.isVerified;
                return value === true || value === 1 || String(value).toLowerCase() === 'true' || String(value) === '1';
            }

            function getVerifiedBadgeHtml(profile) {
                if (!isVerifiedProfile(profile)) return '';
                const color = /^#[0-9a-f]{3,8}$/i.test(String(profile.verified_color || ''))
                    ? profile.verified_color : '#3157e8';
                return `<span class="verified-badge" title="Conta verificada" aria-label="Conta verificada" style="--verified-color:${color}">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="currentColor" d="M12 1.8l2.55 1.52 2.96-.18 1.35 2.64 2.64 1.35-.18 2.96L22.8 12l-1.48 2.55.18 2.96-2.64 1.35-1.35 2.64-2.96-.18L12 22.8l-2.55-1.48-2.96.18-1.35-2.64-2.64-1.35.18-2.96L1.2 12l1.48-2.55-.18-2.96 2.64-1.35 1.35-2.64 2.96.18L12 1.8z"/>
                        <path d="m7.7 12.1 2.8 2.8 5.9-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                </span>`;
            }

            // ============================================================
            // NOTIFICAÇÃO DE MENSAGENS
            // ============================================================
            async function loadUnreadMessagesCount() {
                if (!currentUser) return;
                try {
                    const { data: memberships, error: memError } = await supabase
                        .from('chat_members')
                        .select('chat_id')
                        .eq('user_id', currentUser.id);

                    if (memError || !memberships || memberships.length === 0) {
                        document.getElementById('msgDot').style.display = 'none';
                        return;
                    }

                    const chatIds = memberships.map(m => m.chat_id);

                    const { data: unread, error: msgError } = await supabase
                        .from('messages')
                        .select('id')
                        .in('chat_id', chatIds)
                        .neq('sender_id', currentUser.id)
                        .is('read_at', null);

                    if (msgError) throw msgError;

                    const count = unread ? unread.length : 0;
                    const badge = document.getElementById('msgDot');
                    if (count > 0) {
                        badge.textContent = count > 99 ? '99+' : count;
                        badge.style.display = 'flex';
                    } else {
                        badge.style.display = 'none';
                    }
                } catch (e) {
                    console.warn('Erro ao carregar mensagens não lidas:', e);
                }
            }

            // ============================================================
            // AUTH
            // ============================================================
            async function checkAuth() {
                const { data, error } = await supabase.auth.getSession();
                if (error || !data.session) {
                    window.location.href = 'index.html';
                    return;
                }
                currentUser = data.session.user;
                await loadProfile();
                await loadUnreadMessagesCount();
                await loadPost();
            }

            async function loadProfile() {
                const { data, error } = await supabase
                    .from('profiles')
                    .select('*')
                    .eq('id', currentUser.id)
                    .single();
                if (error) { console.error(error); return; }
                currentProfile = data;
            }

            // ============================================================
            // LOAD POST
            // ============================================================
            async function loadAdjacentPostsList(currentPostId) {
                try {
                    if (feedPostIds.length === 0) {
                        const { data } = await supabase
                            .from('posts')
                            .select('id')
                            .order('created_at', { ascending: false })
                            .limit(60);
                        if (data && data.length > 0) {
                            feedPostIds = data.map(item => item.id);
                        }
                    }
                    if (!feedPostIds.includes(currentPostId)) {
                        feedPostIds.unshift(currentPostId);
                    }
                    currentFeedIndex = feedPostIds.indexOf(currentPostId);
                    updatePostSwipeNavUI();
                } catch (e) {
                    console.warn('Não foi possível carregar lista de publicações para swipe:', e);
                }
            }

            function updatePostSwipeNavUI() {
                const navWrap = document.getElementById('postSwipeNav');
                const prevBtn = document.getElementById('prevPostNavBtn');
                const nextBtn = document.getElementById('nextPostNavBtn');
                if (!navWrap || feedPostIds.length <= 1) return;

                navWrap.style.display = 'flex';
                if (prevBtn) prevBtn.disabled = currentFeedIndex <= 0;
                if (nextBtn) nextBtn.disabled = currentFeedIndex < 0 || currentFeedIndex >= feedPostIds.length - 1;
            }

            window.navigateAdjacentPost = async function(direction) {
                if (feedPostIds.length <= 1) return;
                const targetIndex = currentFeedIndex + direction;
                if (targetIndex < 0 || targetIndex >= feedPostIds.length) {
                    showToast(direction < 0 ? 'Você já está na publicação mais recente.' : 'Não há mais publicações.', 'fas fa-info-circle');
                    return;
                }

                const targetId = feedPostIds[targetIndex];
                pauseAllAudioPlayers(null);
                document.querySelectorAll('.custom-video-player video').forEach(v => v.pause());

                const newUrl = `${window.location.pathname}?id=${targetId}`;
                window.history.replaceState({ postId: targetId }, '', newUrl);
                await loadPost(targetId);
            };

            async function loadPost(explicitPostId = null) {
                const params = new URLSearchParams(window.location.search);
                const postId = explicitPostId || params.get('id');

                if (!postId) {
                    container.innerHTML = `
                        <div class="error-state">
                            <i class="fas fa-exclamation-circle"></i>
                            <h3>ID da publicação não encontrado</h3>
                            <p>Verifique o link e tente novamente.</p>
                        </div>
                    `;
                    return;
                }

                container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner"></i></div>';

                try {
                    const { data, error } = await supabase
                        .from('posts')
                        .select(`
                            *,
                            profiles:user_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)
                        `)
                        .eq('id', postId)
                        .single();

                    if (error || !data) {
                        container.innerHTML = `
                            <div class="error-state">
                                <i class="fas fa-exclamation-circle"></i>
                                <h3>Publicação não encontrada</h3>
                                <p>Esta publicação não existe ou foi removida.</p>
                            </div>
                        `;
                        return;
                    }

                    postData = data;

                    const { count } = await supabase
                        .from('likes')
                        .select('id', { count: 'exact', head: true })
                        .eq('post_id', postId);
                    postData.likes_count = count || 0;

                    await loadUserLikes();
                    await checkSaved();
                    await loadAdjacentPostsList(postId);
                    renderPost();
                    loadComments();

                } catch (err) {
                    console.error(err);
                    container.innerHTML = `
                        <div class="error-state">
                            <i class="fas fa-exclamation-circle"></i>
                            <h3>Erro ao carregar publicação</h3>
                            <p>${err.message || 'Tente novamente mais tarde.'}</p>
                        </div>
                    `;
                }
            }

            async function loadUserLikes() {
                if (!currentUser) return;
                const { data, error } = await supabase
                    .from('likes')
                    .select('post_id')
                    .eq('user_id', currentUser.id);
                if (error) return;
                userLikes = new Set(data.map(l => l.post_id));
            }

            async function checkSaved() {
                if (!currentUser || !postData) return;
                const { data, error } = await supabase
                    .from('saved_posts')
                    .select('post_id')
                    .eq('user_id', currentUser.id)
                    .eq('post_id', postData.id)
                    .maybeSingle();
                if (!error && data) {
                    savedPosts.add(postData.id);
                }
            }

            // ============================================================
            // RENDER POST
            // ============================================================
            function renderPost() {
                const post = postData;
                const profile = post.profiles || {};
                const avatarUrl = profile.avatar_url;
                const avatarColor = profile.avatar_color || '#3b82f6';
                const initial = (profile.full_name || 'U')[0].toUpperCase();
                const timeAgo = getTimeAgo(post.created_at);
                const isLiked = userLikes.has(post.id);
                const likeCount = post.likes_count || 0;
                const commentCount = post.comments_count || 0;
                const hasBg = post.background_color && post.background_color !== 'none';
                const bgStyle = hasBg ? `background:${post.background_color};` : '';
                const textClass = hasBg ? 'has-bg' : '';
                const isSaved = savedPosts.has(post.id);

                let mediaHtml = '';

                // Suporte a múltiplas fotos (carrossel igual ao feed)
                let mediaUrls = Array.isArray(post.media_urls) ? post.media_urls : [];
                let mediaTypes = Array.isArray(post.media_types) ? post.media_types : [];

                if (mediaUrls.length === 0 && post.media_url && post.media_type === 'image') {
                    mediaUrls = [post.media_url];
                    mediaTypes = ['image'];
                }
                if (mediaUrls.length > 0 && mediaTypes.length === 0) {
                    mediaTypes = mediaUrls.map(() => 'image');
                }
                let imageUrls = mediaUrls.filter((url, idx) => mediaTypes[idx] === 'image');
                if (imageUrls.length === 0 && post.media_type === 'image' && post.media_url) {
                    imageUrls = [post.media_url];
                }

                if (imageUrls.length > 1) {
                    const encodedImages = encodeURIComponent(JSON.stringify(imageUrls));
                    mediaHtml = `
                        <div class="post-carousel" id="postCarousel" data-current="0" data-total="${imageUrls.length}">
                            <div class="carousel-track" id="postCarouselTrack">
                                ${imageUrls.map((url, idx) => `
                                    <div class="carousel-slide" onclick="openImageLightbox('${url}', decodeURIComponent('${encodedImages}'), ${idx})">
                                        <img src="${url}" alt="Foto ${idx + 1}" loading="lazy" />
                                    </div>
                                `).join('')}
                            </div>
                            <button type="button" class="carousel-nav prev" onclick="postCarouselNav(-1, event)" aria-label="Foto anterior">
                                <i class="fas fa-chevron-left"></i>
                            </button>
                            <button type="button" class="carousel-nav next" onclick="postCarouselNav(1, event)" aria-label="Próxima foto">
                                <i class="fas fa-chevron-right"></i>
                            </button>
                            <div class="carousel-counter" id="postCarouselCounter">
                                <i class="fas fa-images"></i> 1/${imageUrls.length}
                            </div>
                            <div class="carousel-dots" id="postCarouselDots">
                                ${imageUrls.map((_, idx) => `<div class="c-dot ${idx === 0 ? 'active' : ''}" onclick="postCarouselGoTo(${idx}, event)"></div>`).join('')}
                            </div>
                        </div>
                    `;
                } else if (post.audio_url && post.media_url) {
                    mediaHtml = `
                        <div class="audio-img-overlay" data-audio="${post.audio_url}" data-duration="${post.audio_duration || 0}">
                            <img src="${post.media_url}" alt="Imagem" loading="lazy" onclick="openImageLightbox('${post.media_url}')" />
                            <div class="audio-bg-avatar">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` : 
                                `<div class="fallback" style="background:${avatarColor};">${initial}</div>`}
                            </div>
                            <div class="audio-disc-badge"><i class="fas fa-music"></i></div>
                            <div class="audio-overlay-controls">
                                <div class="audio-controls">
                                    <button class="play-btn"><i class="fas fa-play"></i></button>
                                    <div class="a-progress"><div class="a-fill"></div></div>
                                    <span class="a-time">0:00 / ${formatDuration(post.audio_duration)}</span>
                                </div>
                            </div>
                        </div>
                    `;
                } else if (post.media_url) {
                    if (post.media_type === 'image') {
                        mediaHtml = `
                            <div class="post-image-wrap" onclick="openImageLightbox('${post.media_url}')">
                                <img src="${post.media_url}" alt="Imagem" loading="lazy" />
                                <div class="expand-hint" title="Ver em tela cheia"><i class="fas fa-expand"></i></div>
                            </div>
                        `;
                    } else if (post.media_type === 'video') {
                        mediaHtml = buildCustomVideoHtml(post.media_url, false);
                    } else if (post.media_type === 'audio') {
                        const duration = post.audio_duration || 0;
                        const bgUrl = avatarUrl || null;
                        mediaHtml = `
                            <div class="audio-player-wrap" data-audio="${post.media_url}" data-duration="${duration}">
                                ${bgUrl ? `<img class="audio-bg" src="${bgUrl}" alt="" loading="lazy" />` : `<div class="audio-bg-fallback" style="background:${avatarColor};"></div>`}
                                <div class="audio-content">
                                    <div class="disc"><div class="disc-icon"><i class="fas fa-music"></i></div></div>
                                    <div class="audio-controls">
                                        <button class="play-btn"><i class="fas fa-play"></i></button>
                                        <div class="a-progress"><div class="a-fill"></div></div>
                                        <span class="a-time">0:00 / ${formatDuration(duration)}</span>
                                    </div>
                                </div>
                            </div>
                        `;
                    }
                }

                container.innerHTML = `
                    <div class="post-content-wrapper">
                        <div class="post-header">
                            <div class="avatar" onclick="openUserCard('${profile.id}')">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` :
                                `<div class="fallback" style="background:${avatarColor};">${initial}</div>`}
                            </div>
                            <div class="user-info">
                                <div class="name verified-name" onclick="openUserCard('${profile.id}')">${profile.full_name || 'Usuário'}${getVerifiedBadgeHtml(profile)}</div>
                                <div class="username" onclick="openUserCard('${profile.id}')">@${profile.username || 'usuario'}</div>
                            </div>
                            <span class="time">${timeAgo}</span>
                            <button class="more-btn" id="moreBtn" aria-label="Mais opções">
                                <i class="fas fa-ellipsis-h"></i>
                            </button>
                            <div class="more-menu" id="moreMenu">
                                <button onclick="goToUserProfile('${profile.id}')">
                                    <i class="fas fa-user"></i> Ver perfil
                                </button>
                                <button class="save-btn ${isSaved ? 'saved' : ''}" onclick="toggleSave()">
                                    <i class="${isSaved ? 'fas' : 'far'} fa-bookmark"></i> ${isSaved ? 'Salvo' : 'Salvar'}
                                </button>
                                <button class="danger" onclick="openReport()">
                                    <i class="fas fa-flag"></i> Denunciar
                                </button>
                            </div>
                        </div>

                        ${post.content ? `<div class="post-text ${textClass}" style="${bgStyle}">${escapeHtml(post.content)}</div>` : ''}
                        ${mediaHtml}

                        <div class="post-stats">
                            <span><i class="fas fa-heart" style="color:var(--danger);font-size:11px;"></i> <span class="like-count">${likeCount}</span> curtidas</span>
                            <span>·</span>
                            <span><span class="comment-count">${commentCount}</span> comentários</span>
                        </div>

                        <div class="post-actions">
                            <div class="action-group">
                                <button class="like-btn ${isLiked ? 'liked' : ''}" data-post-id="${post.id}">
                                    <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i>
                                    <span class="count-badge ${isLiked ? 'liked-count' : ''}" id="like-count-${post.id}">${likeCount}</span>
                                </button>
                            </div>
                            <div class="action-group">
                                <button onclick="document.getElementById('commentInput').focus()">
                                    <i class="far fa-comment"></i>
                                    <span class="count-badge" id="action-comment-count">${commentCount}</span>
                                </button>
                            </div>
                            <div class="action-group">
                                <button class="share-btn" onclick="sharePost()" title="Compartilhar">
                                    <i class="fas fa-share-nodes"></i>
                                </button>
                            </div>
                        </div>

                        <div class="comments-section">
                            <div class="section-title">
                                <i class="fas fa-comments"></i> Comentários
                            </div>
                            <div id="commentsList">
                                <div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:13px;">Carregando comentários…</div>
                            </div>
                        </div>
                    </div>
                `;

                initAudioPlayers();
                initCustomVideoPlayers(container);
                setupPostCarouselSwipe();
                setupHorizontalPostSwipe();

                document.querySelector('.like-btn').onclick = () => toggleLike(post.id);

                const moreBtn = document.getElementById('moreBtn');
                const moreMenu = document.getElementById('moreMenu');
                moreBtn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    moreMenu.classList.toggle('active');
                });
                document.addEventListener('click', function(e) {
                    if (!moreMenu.contains(e.target) && e.target !== moreBtn) {
                        moreMenu.classList.remove('active');
                    }
                });

                setupCommentInput();
                loadUnreadMessagesCount();
                scrollEl.scrollTop = 0;
            }

            // ============================================================
            // CARROSSEL & SWIPE HORIZONTAL (FOTOS E PUBLICAÇÕES)
            // ============================================================
            window.postCarouselNav = function(direction, event) {
                if (event) event.stopPropagation();
                const carousel = document.getElementById('postCarousel');
                if (!carousel) return;
                const total = parseInt(carousel.dataset.total) || 1;
                let current = parseInt(carousel.dataset.current) || 0;
                current = Math.max(0, Math.min(total - 1, current + direction));
                postCarouselGoTo(current, event);
            };

            window.postCarouselGoTo = function(index, event) {
                if (event) event.stopPropagation();
                const carousel = document.getElementById('postCarousel');
                if (!carousel) return;
                const track = document.getElementById('postCarouselTrack');
                const counter = document.getElementById('postCarouselCounter');
                const dots = document.getElementById('postCarouselDots');
                const total = parseInt(carousel.dataset.total) || 1;

                track.style.transition = 'transform 0.32s cubic-bezier(0.25, 0.46, 0.45, 0.94)';
                track.style.transform = `translateX(-${index * 100}%)`;
                carousel.dataset.current = index;

                if (counter) counter.innerHTML = `<i class="fas fa-images"></i> ${index + 1}/${total}`;
                if (dots) {
                    dots.querySelectorAll('.c-dot').forEach((d, i) => d.classList.toggle('active', i === index));
                }
            };

            function setupPostCarouselSwipe() {
                const carousel = document.getElementById('postCarousel');
                if (!carousel || carousel.dataset.swipeBound) return;
                carousel.dataset.swipeBound = '1';

                const track = document.getElementById('postCarouselTrack');
                let startX = 0, startY = 0, isDragging = false, isHorizontal = null;

                carousel.addEventListener('touchstart', (e) => {
                    startX = e.touches[0].clientX;
                    startY = e.touches[0].clientY;
                    isDragging = true;
                    isHorizontal = null;
                    track.style.transition = 'none';
                }, { passive: true });

                carousel.addEventListener('touchmove', (e) => {
                    if (!isDragging) return;
                    const dx = e.touches[0].clientX - startX;
                    const dy = e.touches[0].clientY - startY;

                    if (isHorizontal === null) {
                        isHorizontal = Math.abs(dx) > Math.abs(dy);
                    }
                    if (isHorizontal) {
                        e.preventDefault();
                        e.stopPropagation();
                        const current = parseInt(carousel.dataset.current) || 0;
                        const total = parseInt(carousel.dataset.total) || 1;
                        let resistance = 1;
                        if ((current === 0 && dx > 0) || (current === total - 1 && dx < 0)) {
                            resistance = 0.32;
                        }
                        const offsetPct = (-current * 100) + ((dx * resistance) / carousel.offsetWidth) * 100;
                        track.style.transform = `translateX(${offsetPct}%)`;
                    }
                }, { passive: false });

                carousel.addEventListener('touchend', (e) => {
                    if (!isDragging) return;
                    isDragging = false;
                    const dx = e.changedTouches[0].clientX - startX;
                    const current = parseInt(carousel.dataset.current) || 0;
                    const total = parseInt(carousel.dataset.total) || 1;

                    if (isHorizontal && Math.abs(dx) > 45) {
                        if (dx < 0 && current < total - 1) {
                            postCarouselGoTo(current + 1);
                            return;
                        } else if (dx > 0 && current > 0) {
                            postCarouselGoTo(current - 1);
                            return;
                        }
                    }
                    postCarouselGoTo(current);
                }, { passive: true });
            }

            function setupHorizontalPostSwipe() {
                if (postTouchSwipeBound || !scrollEl) return;
                postTouchSwipeBound = true;

                const prevPill = document.getElementById('swipePrevPill');
                const nextPill = document.getElementById('swipeNextPill');
                let startX = 0, startY = 0, isHorizontal = null, active = false;

                scrollEl.addEventListener('touchstart', (e) => {
                    if (e.target.closest('.post-carousel, .cv-progress-wrap, .a-progress, .ca-progress, textarea, input')) {
                        active = false;
                        return;
                    }
                    startX = e.touches[0].clientX;
                    startY = e.touches[0].clientY;
                    isHorizontal = null;
                    active = true;
                }, { passive: true });

                scrollEl.addEventListener('touchmove', (e) => {
                    if (!active || feedPostIds.length <= 1) return;
                    const dx = e.touches[0].clientX - startX;
                    const dy = e.touches[0].clientY - startY;

                    if (isHorizontal === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
                        isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.25;
                    }

                    if (isHorizontal) {
                        if (dx > 35 && currentFeedIndex > 0) {
                            prevPill.classList.add('visible');
                            nextPill.classList.remove('visible');
                        } else if (dx < -35 && currentFeedIndex < feedPostIds.length - 1) {
                            nextPill.classList.add('visible');
                            prevPill.classList.remove('visible');
                        } else {
                            prevPill.classList.remove('visible');
                            nextPill.classList.remove('visible');
                        }
                    }
                }, { passive: true });

                scrollEl.addEventListener('touchend', (e) => {
                    prevPill.classList.remove('visible');
                    nextPill.classList.remove('visible');
                    if (!active || !isHorizontal || feedPostIds.length <= 1) {
                        active = false;
                        return;
                    }
                    active = false;
                    const dx = e.changedTouches[0].clientX - startX;
                    if (Math.abs(dx) > 75) {
                        if (dx < 0) navigateAdjacentPost(1);
                        else navigateAdjacentPost(-1);
                    }
                }, { passive: true });
            }

            // ============================================================
            // PLAYER DE VÍDEO PERSONALIZADO & LIGHTBOX TELA CHEIA
            // ============================================================
            function buildCustomVideoHtml(videoUrl, isFullscreenMode) {
                return `
                    <div class="custom-video-player" data-src="${videoUrl}">
                        <video src="${videoUrl}" playsinline preload="metadata"></video>
                        <button type="button" class="cv-center-play" aria-label="Reproduzir vídeo">
                            <i class="fas fa-play"></i>
                        </button>
                        <div class="cv-seek-feedback left"><i class="fas fa-backward"></i> -10s</div>
                        <div class="cv-seek-feedback right">+10s <i class="fas fa-forward"></i></div>
                        <div class="cv-controls">
                            <div class="cv-progress-wrap">
                                <div class="cv-progress-bar">
                                    <div class="cv-progress-fill"></div>
                                </div>
                            </div>
                            <div class="cv-buttons-row">
                                <div class="cv-left">
                                    <button type="button" class="cv-btn cv-play-toggle" title="Reproduzir / Pausar">
                                        <i class="fas fa-play"></i>
                                    </button>
                                    <button type="button" class="cv-btn cv-mute-btn" title="Ativar / Desativar som">
                                        <i class="fas fa-volume-up"></i>
                                    </button>
                                    <span class="cv-time">0:00 / 0:00</span>
                                </div>
                                <div class="cv-right">
                                    <button type="button" class="cv-btn cv-speed-btn" title="Velocidade de reprodução">1x</button>
                                    ${!isFullscreenMode ? `
                                        <button type="button" class="cv-btn cv-expand-btn" title="Abrir em tela cheia">
                                            <i class="fas fa-expand"></i>
                                        </button>
                                    ` : ''}
                                </div>
                            </div>
                        </div>
                    </div>
                `;
            }

            function initCustomVideoPlayers(rootEl, autoPlay = false, startTime = 0) {
                if (!rootEl) return;
                rootEl.querySelectorAll('.custom-video-player').forEach(playerEl => {
                    const video = playerEl.querySelector('video');
                    const centerPlay = playerEl.querySelector('.cv-center-play');
                    const playToggle = playerEl.querySelector('.cv-play-toggle');
                    const muteBtn = playerEl.querySelector('.cv-mute-btn');
                    const speedBtn = playerEl.querySelector('.cv-speed-btn');
                    const expandBtn = playerEl.querySelector('.cv-expand-btn');
                    const progressWrap = playerEl.querySelector('.cv-progress-wrap');
                    const progressFill = playerEl.querySelector('.cv-progress-fill');
                    const timeEl = playerEl.querySelector('.cv-time');
                    const seekLeft = playerEl.querySelector('.cv-seek-feedback.left');
                    const seekRight = playerEl.querySelector('.cv-seek-feedback.right');

                    const speeds = [1, 1.25, 1.5, 2];
                    let speedIdx = 0;
                    let hideTimer = null;

                    const syncPlayUI = () => {
                        if (video.paused) {
                            playerEl.classList.remove('playing', 'hide-controls');
                            playToggle.innerHTML = '<i class="fas fa-play"></i>';
                            centerPlay.innerHTML = '<i class="fas fa-play"></i>';
                        } else {
                            playerEl.classList.add('playing');
                            playToggle.innerHTML = '<i class="fas fa-pause"></i>';
                            centerPlay.innerHTML = '<i class="fas fa-pause"></i>';
                            scheduleHideControls();
                        }
                    };

                    const scheduleHideControls = () => {
                        clearTimeout(hideTimer);
                        playerEl.classList.remove('hide-controls');
                        if (!video.paused) {
                            hideTimer = setTimeout(() => {
                                playerEl.classList.add('hide-controls');
                            }, 2600);
                        }
                    };

                    const togglePlay = () => {
                        if (video.paused) {
                            pauseAllAudioPlayers(null);
                            document.querySelectorAll('.custom-video-player video').forEach(v => {
                                if (v !== video && !v.paused) v.pause();
                            });
                            video.play().catch(() => {});
                        } else {
                            video.pause();
                        }
                    };

                    centerPlay.addEventListener('click', (e) => {
                        e.stopPropagation();
                        togglePlay();
                    });

                    playToggle.addEventListener('click', (e) => {
                        e.stopPropagation();
                        togglePlay();
                    });

                    // Clique simples para play/pause e duplo clique para avançar/voltar 10s
                    let clickTimeout = null;
                    video.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (clickTimeout) {
                            clearTimeout(clickTimeout);
                            clickTimeout = null;
                            const rect = video.getBoundingClientRect();
                            const isRight = (e.clientX - rect.left) > rect.width / 2;
                            if (isRight) {
                                video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
                                seekRight.classList.add('show');
                                setTimeout(() => seekRight.classList.remove('show'), 600);
                            } else {
                                video.currentTime = Math.max(0, video.currentTime - 10);
                                seekLeft.classList.add('show');
                                setTimeout(() => seekLeft.classList.remove('show'), 600);
                            }
                            scheduleHideControls();
                        } else {
                            clickTimeout = setTimeout(() => {
                                clickTimeout = null;
                                togglePlay();
                            }, 230);
                        }
                    });

                    playerEl.addEventListener('mousemove', scheduleHideControls);
                    playerEl.addEventListener('touchstart', scheduleHideControls, { passive: true });

                    video.addEventListener('play', syncPlayUI);
                    video.addEventListener('pause', syncPlayUI);
                    video.addEventListener('ended', () => {
                        syncPlayUI();
                        progressFill.style.width = '0%';
                    });

                    video.addEventListener('loadedmetadata', () => {
                        if (startTime > 0 && isFinite(video.duration)) {
                            video.currentTime = Math.min(startTime, video.duration);
                        }
                        timeEl.textContent = `${formatDuration(video.currentTime)} / ${formatDuration(video.duration)}`;
                        if (autoPlay) {
                            video.play().catch(() => {});
                        }
                    });

                    video.addEventListener('timeupdate', () => {
                        const dur = video.duration || 0;
                        if (dur > 0 && isFinite(dur)) {
                            const pct = (video.currentTime / dur) * 100;
                            progressFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
                        }
                        timeEl.textContent = `${formatDuration(video.currentTime)} / ${formatDuration(dur)}`;
                    });

                    progressWrap.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const dur = video.duration || 0;
                        if (!dur || !isFinite(dur)) return;
                        const rect = progressWrap.getBoundingClientRect();
                        const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        video.currentTime = pct * dur;
                        scheduleHideControls();
                    });

                    muteBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        video.muted = !video.muted;
                        muteBtn.innerHTML = video.muted
                            ? '<i class="fas fa-volume-mute"></i>'
                            : '<i class="fas fa-volume-up"></i>';
                        scheduleHideControls();
                    });

                    speedBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        speedIdx = (speedIdx + 1) % speeds.length;
                        video.playbackRate = speeds[speedIdx];
                        speedBtn.textContent = `${speeds[speedIdx]}x`;
                        scheduleHideControls();
                    });

                    if (expandBtn) {
                        expandBtn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            const currentPos = video.currentTime || 0;
                            video.pause();
                            openVideoLightbox(video.currentSrc || video.src, currentPos, true);
                        });
                    }
                });
            }

            let lightboxImages = [];
            let lightboxImageIdx = 0;

            window.openImageLightbox = function(imageUrl, imagesJson = null, startIndex = 0) {
                const lb = document.getElementById('mediaLightbox');
                const content = document.getElementById('lbContent');
                const badge = document.getElementById('lbBadge');
                const zoomBtn = document.getElementById('lbZoomBtn');

                pauseAllAudioPlayers(null);
                document.querySelectorAll('.custom-video-player video').forEach(v => v.pause());

                try {
                    lightboxImages = imagesJson ? JSON.parse(imagesJson) : [imageUrl];
                } catch (e) {
                    lightboxImages = [imageUrl];
                }
                lightboxImageIdx = Math.max(0, Math.min(lightboxImages.length - 1, startIndex));

                zoomBtn.style.display = 'flex';
                zoomBtn.innerHTML = '<i class="fas fa-search-plus"></i>';

                renderLightboxImage();
                lb.classList.add('active');
            };

            function renderLightboxImage() {
                const content = document.getElementById('lbContent');
                const badge = document.getElementById('lbBadge');
                const zoomBtn = document.getElementById('lbZoomBtn');
                const currentUrl = lightboxImages[lightboxImageIdx];

                badge.innerHTML = lightboxImages.length > 1
                    ? `<i class="fas fa-images"></i> ${lightboxImageIdx + 1} / ${lightboxImages.length}`
                    : '<i class="fas fa-image"></i> Imagem';
                zoomBtn.innerHTML = '<i class="fas fa-search-plus"></i>';

                content.innerHTML = `<img src="${currentUrl}" alt="Imagem em tela cheia" id="lbImage" onclick="toggleLightboxZoom()" />`;

                // Swipe horizontal (trocar foto) e vertical (fechar) no Lightbox
                const img = document.getElementById('lbImage');
                let sx = 0, sy = 0;
                img.addEventListener('touchstart', (e) => {
                    sx = e.touches[0].clientX;
                    sy = e.touches[0].clientY;
                }, { passive: true });
                img.addEventListener('touchend', (e) => {
                    if (img.classList.contains('zoomed')) return;
                    const dx = e.changedTouches[0].clientX - sx;
                    const dy = e.changedTouches[0].clientY - sy;
                    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50 && lightboxImages.length > 1) {
                        if (dx < 0 && lightboxImageIdx < lightboxImages.length - 1) {
                            lightboxImageIdx++;
                            renderLightboxImage();
                        } else if (dx > 0 && lightboxImageIdx > 0) {
                            lightboxImageIdx--;
                            renderLightboxImage();
                        }
                    } else if (dy > 85 && Math.abs(dy) > Math.abs(dx)) {
                        closeMediaLightbox();
                    }
                }, { passive: true });
            }

            window.openVideoLightbox = function(videoUrl, startTime = 0, autoPlay = true) {
                const lb = document.getElementById('mediaLightbox');
                const content = document.getElementById('lbContent');
                const badge = document.getElementById('lbBadge');
                const zoomBtn = document.getElementById('lbZoomBtn');

                pauseAllAudioPlayers(null);
                badge.innerHTML = '<i class="fas fa-video"></i> Vídeo';
                zoomBtn.style.display = 'none';

                content.innerHTML = buildCustomVideoHtml(videoUrl, true);
                lb.classList.add('active');
                initCustomVideoPlayers(content, autoPlay, startTime);
            };

            window.toggleLightboxZoom = function() {
                const img = document.getElementById('lbImage');
                const zoomBtn = document.getElementById('lbZoomBtn');
                if (!img) return;
                const isZoomed = img.classList.toggle('zoomed');
                zoomBtn.innerHTML = isZoomed
                    ? '<i class="fas fa-search-minus"></i>'
                    : '<i class="fas fa-search-plus"></i>';
            };

            window.closeMediaLightbox = function() {
                const lb = document.getElementById('mediaLightbox');
                const content = document.getElementById('lbContent');
                content.querySelectorAll('video').forEach(v => v.pause());
                lb.classList.remove('active');
                content.innerHTML = '';
            };

            document.addEventListener('keydown', (e) => {
                const lb = document.getElementById('mediaLightbox');
                if (lb && lb.classList.contains('active')) {
                    if (e.key === 'Escape') closeMediaLightbox();
                    else if (e.key === 'ArrowRight' && lightboxImages.length > 1 && lightboxImageIdx < lightboxImages.length - 1) {
                        lightboxImageIdx++;
                        renderLightboxImage();
                    } else if (e.key === 'ArrowLeft' && lightboxImages.length > 1 && lightboxImageIdx > 0) {
                        lightboxImageIdx--;
                        renderLightboxImage();
                    }
                }
            });

            // ============================================================
            // PLAYER DE ÁUDIO
            // ============================================================
            function pauseAllAudioPlayers(except) {
                activeAudioPlayers.forEach(player => {
                    if (player !== except && player.audio && !player.audio.paused) {
                        try {
                            player.audio.pause();
                            player.audio.currentTime = 0;
                        } catch(e) {}
                        if (player.playBtn) player.playBtn.innerHTML = '<i class="fas fa-play"></i>';
                        if (player.disc) player.disc.classList.remove('spinning');
                        if (player.discBadge) player.discBadge.classList.remove('spinning');
                        if (player.fill) player.fill.style.width = '0%';
                        if (player.timeDisplay && player.safeDuration > 0) {
                            player.timeDisplay.textContent = '0:00 / ' + formatDuration(player.safeDuration);
                        }
                    }
                });
            }

            function setupAudioPlayer(config) {
                const { audioUrl, playBtn, progress, fill, timeDisplay, disc, discBadge, declaredDuration } = config;
                if (!audioUrl) return;

                const audio = new Audio();
                audio.preload = 'metadata';
                audio.src = audioUrl;

                const player = {
                    audio, playBtn, fill, timeDisplay, disc, discBadge, progress,
                    safeDuration: declaredDuration || 0
                };
                activeAudioPlayers.add(player);

                audio.addEventListener('loadedmetadata', () => {
                    if (isFinite(audio.duration) && audio.duration > 0) {
                        player.safeDuration = audio.duration;
                        if (timeDisplay) timeDisplay.textContent = '0:00 / ' + formatDuration(audio.duration);
                    } else if (timeDisplay && player.safeDuration > 0) {
                        timeDisplay.textContent = '0:00 / ' + formatDuration(player.safeDuration);
                    }
                });

                audio.addEventListener('canplay', () => {
                    if (isFinite(audio.duration) && audio.duration > 0) {
                        player.safeDuration = audio.duration;
                    }
                });

                audio.addEventListener('timeupdate', () => {
                    const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : player.safeDuration;
                    if (!dur || !isFinite(dur) || dur <= 0) {
                        if (timeDisplay) timeDisplay.textContent = '0:00 / ' + formatDuration(player.safeDuration);
                        return;
                    }
                    const pct = (audio.currentTime / dur) * 100;
                    if (isFinite(pct) && fill) fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
                    if (timeDisplay) timeDisplay.textContent = formatDuration(audio.currentTime) + ' / ' + formatDuration(dur);
                });

                audio.addEventListener('ended', () => {
                    playBtn.innerHTML = '<i class="fas fa-play"></i>';
                    if (disc) disc.classList.remove('spinning');
                    if (discBadge) discBadge.classList.remove('spinning');
                    if (fill) fill.style.width = '0%';
                    if (timeDisplay) timeDisplay.textContent = '0:00 / ' + formatDuration(player.safeDuration);
                });

                audio.addEventListener('error', (e) => {
                    console.error('Erro ao carregar áudio:', audioUrl, e);
                    playBtn.innerHTML = '<i class="fas fa-play"></i>';
                    if (timeDisplay) timeDisplay.textContent = '0:00 / ' + formatDuration(player.safeDuration);
                });

                playBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (!audio.paused) {
                        audio.pause();
                        playBtn.innerHTML = '<i class="fas fa-play"></i>';
                        if (disc) disc.classList.remove('spinning');
                        if (discBadge) discBadge.classList.remove('spinning');
                    } else {
                        pauseAllAudioPlayers(player);
                        const p = audio.play();
                        if (p && p.catch) p.catch(() => { playBtn.innerHTML = '<i class="fas fa-play"></i>'; });
                        playBtn.innerHTML = '<i class="fas fa-pause"></i>';
                        if (disc) disc.classList.add('spinning');
                        if (discBadge) discBadge.classList.add('spinning');
                    }
                });

                progress.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : player.safeDuration;
                    if (!dur || !isFinite(dur) || dur <= 0) return;
                    const rect = progress.getBoundingClientRect();
                    const pct = (e.clientX - rect.left) / rect.width;
                    if (isFinite(pct)) audio.currentTime = Math.max(0, Math.min(1, pct)) * dur;
                });

                return player;
            }

            function initAudioPlayers() {
                document.querySelectorAll('.audio-player-wrap').forEach(wrap => {
                    const audioUrl = wrap.dataset.audio;
                    const declaredDuration = parseFloat(wrap.dataset.duration) || 0;
                    const playBtn = wrap.querySelector('.play-btn');
                    const progress = wrap.querySelector('.a-progress');
                    const fill = wrap.querySelector('.a-fill');
                    const timeDisplay = wrap.querySelector('.a-time');
                    const disc = wrap.querySelector('.disc');
                    setupAudioPlayer({ audioUrl, playBtn, progress, fill, timeDisplay, disc, discBadge: null, declaredDuration });
                });

                document.querySelectorAll('.audio-img-overlay').forEach(overlay => {
                    const audioUrl = overlay.dataset.audio;
                    const declaredDuration = parseFloat(overlay.dataset.duration) || 0;
                    const ctrl = overlay.querySelector('.audio-controls');
                    if (!ctrl) return;
                    const playBtn = ctrl.querySelector('.play-btn');
                    const progress = ctrl.querySelector('.a-progress');
                    const fill = ctrl.querySelector('.a-fill');
                    const timeDisplay = ctrl.querySelector('.a-time');
                    const discBadge = overlay.querySelector('.audio-disc-badge');
                    setupAudioPlayer({ audioUrl, playBtn, progress, fill, timeDisplay, disc: null, discBadge, declaredDuration });
                });
            }

            // ============================================================
            // INPUT DE COMENTÁRIO
            // ============================================================
            function setupCommentInput() {
                const textarea = document.getElementById('commentInput');
                const sendBtn = document.getElementById('sendCommentBtn');
                const audioBtn = document.getElementById('audioCommentBtn');
                const apPlayBtn = document.getElementById('apPlayBtn');
                const apCancelBtn = document.getElementById('apCancelBtn');
                const apProgress = document.getElementById('apProgress');

                textarea.addEventListener('input', function() {
                    this.style.height = 'auto';
                    this.style.height = Math.min(this.scrollHeight, 110) + 'px';
                });

                textarea.addEventListener('keydown', function(e) {
                    if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        sendComment();
                    }
                });

                sendBtn.addEventListener('click', sendComment);
                audioBtn.addEventListener('click', toggleRecording);

                apPlayBtn.addEventListener('click', function() {
                    if (!recordedAudioPlayer) return;
                    if (recordedAudioPlayer.paused) {
                        recordedAudioPlayer.play();
                        this.innerHTML = '<i class="fas fa-pause"></i>';
                    } else {
                        recordedAudioPlayer.pause();
                        this.innerHTML = '<i class="fas fa-play"></i>';
                    }
                });

                apCancelBtn.addEventListener('click', clearRecordedAudio);

                apProgress.addEventListener('click', function(e) {
                    if (!recordedAudioPlayer) return;
                    const rect = this.getBoundingClientRect();
                    const pct = (e.clientX - rect.left) / rect.width;
                    if (recordedAudioPlayer.duration && isFinite(recordedAudioPlayer.duration)) {
                        recordedAudioPlayer.currentTime = Math.max(0, Math.min(1, pct)) * recordedAudioPlayer.duration;
                    }
                });

                document.getElementById('msgBadge').addEventListener('click', function() {
                    window.location.href = 'chat.html';
                });
            }

            // ============================================================
            // GRAVAÇÃO DE ÁUDIO COM PREVIEW
            // ============================================================
            async function toggleRecording() {
                const audioBtn = document.getElementById('audioCommentBtn');
                if (isRecording) {
                    stopRecording();
                    return;
                }

                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    mediaRecorder = new MediaRecorder(stream);
                    audioChunks = [];

                    mediaRecorder.addEventListener('dataavailable', event => {
                        if (event.data.size > 0) audioChunks.push(event.data);
                    });

                    mediaRecorder.addEventListener('stop', async () => {
                        stream.getTracks().forEach(track => track.stop());

                        const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                        if (audioBlob.size === 0) return;

                        recordedAudioBlob = audioBlob;
                        recordedAudioUrl = URL.createObjectURL(audioBlob);
                        recordedAudioDuration = Math.max(1, Math.round((Date.now() - recordingStartTime) / 1000));

                        if (recordedAudioPlayer) {
                            recordedAudioPlayer.pause();
                            recordedAudioPlayer = null;
                        }
                        recordedAudioPlayer = new Audio(recordedAudioUrl);

                        recordedAudioPlayer.addEventListener('loadedmetadata', () => {
                            if (isFinite(recordedAudioPlayer.duration) && recordedAudioPlayer.duration > 0) {
                                recordedAudioDuration = Math.round(recordedAudioPlayer.duration);
                            }
                        });

                        recordedAudioPlayer.addEventListener('timeupdate', () => {
                            if (!recordedAudioPlayer.duration) return;
                            const pct = (recordedAudioPlayer.currentTime / recordedAudioPlayer.duration) * 100;
                            document.getElementById('apFill').style.width = pct + '%';
                            document.getElementById('apTime').textContent =
                                formatDuration(Math.floor(recordedAudioPlayer.currentTime)) + ' / ' +
                                formatDuration(Math.floor(recordedAudioPlayer.duration));
                        });

                        recordedAudioPlayer.addEventListener('ended', () => {
                            document.getElementById('apPlayBtn').innerHTML = '<i class="fas fa-play"></i>';
                            document.getElementById('apFill').style.width = '0%';
                            document.getElementById('apTime').textContent = '0:00';
                        });

                        document.getElementById('audioPreviewBar').classList.add('active');
                        document.getElementById('apTime').textContent = '0:00 / ' + formatDuration(recordedAudioDuration);
                        document.getElementById('apPlayBtn').innerHTML = '<i class="fas fa-play"></i>';
                        document.getElementById('apFill').style.width = '0%';
                        sendBtn.disabled = false;
                    });

                    mediaRecorder.start();
                    isRecording = true;
                    recordingStartTime = Date.now();
                    audioBtn.classList.add('recording');
                    audioBtn.innerHTML = '<i class="fas fa-stop"></i>';

                    const timerEl = document.getElementById('recordingTimer');
                    timerEl.classList.add('active');
                    const timeEl = document.getElementById('recordingTime');

                    recordingTimerInterval = setInterval(() => {
                        const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
                        timeEl.textContent = formatDuration(elapsed);
                        if (elapsed >= 120) {
                            stopRecording();
                        }
                    }, 250);

                } catch (err) {
                    console.error('Erro ao acessar microfone:', err);
                    showToast('Não foi possível acessar o microfone.', 'fas fa-microphone-slash');
                }
            }

            function stopRecording() {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                    mediaRecorder.stop();
                }
                isRecording = false;
                const audioBtn = document.getElementById('audioCommentBtn');
                audioBtn.classList.remove('recording');
                audioBtn.innerHTML = '<i class="fas fa-microphone"></i>';
                audioBtn.title = 'Gravar áudio';
                if (recordingTimerInterval) {
                    clearInterval(recordingTimerInterval);
                    recordingTimerInterval = null;
                }
                document.getElementById('recordingTimer').classList.remove('active');
            }

            function clearRecordedAudio() {
                if (recordedAudioPlayer) {
                    recordedAudioPlayer.pause();
                    recordedAudioPlayer = null;
                }
                if (recordedAudioUrl) {
                    URL.revokeObjectURL(recordedAudioUrl);
                    recordedAudioUrl = null;
                }
                recordedAudioBlob = null;
                recordedAudioDuration = 0;
                document.getElementById('audioPreviewBar').classList.remove('active');
                document.getElementById('apFill').style.width = '0%';
                document.getElementById('apTime').textContent = '0:00';
            }

            // ============================================================
            // ENVIAR COMENTÁRIO
            // ============================================================
            async function sendComment() {
                const textarea = document.getElementById('commentInput');
                const content = textarea.value.trim();
                const hasAudio = !!recordedAudioBlob;

                if (!content && !hasAudio) {
                    textarea.focus();
                    return;
                }

                sendBtn.disabled = true;
                sendBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

                try {
                    let audioUrl = null;
                    let audioDuration = 0;

                    if (hasAudio) {
                        const fileName = `comment_audio_${currentUser.id}_${Date.now()}.webm`;
                        const { error: uploadError } = await supabase.storage
                            .from('audio')
                            .upload(fileName, recordedAudioBlob, {
                                contentType: 'audio/webm',
                                cacheControl: '3600'
                            });

                        if (uploadError) throw new Error('Erro no upload: ' + uploadError.message);

                        const { data: urlData } = supabase.storage
                            .from('audio')
                            .getPublicUrl(fileName);

                        audioUrl = urlData.publicUrl;
                        audioDuration = recordedAudioDuration || 0;
                    }

                    const insertData = {
                        post_id: postData.id,
                        user_id: currentUser.id,
                        content: content || ''
                    };
                    if (audioUrl) {
                        insertData.audio_url = audioUrl;
                        insertData.audio_duration = audioDuration;
                    }

                    const { error } = await supabase.from('comments').insert(insertData);
                    if (error) throw error;

                    textarea.value = '';
                    textarea.style.height = '22px';
                    clearRecordedAudio();

                    loadComments();

                    postData.comments_count = (postData.comments_count || 0) + 1;
                    const countSpan = document.querySelector('.comment-count');
                    const actionCountSpan = document.getElementById('action-comment-count');
                    if (countSpan) countSpan.textContent = postData.comments_count;
                    if (actionCountSpan) actionCountSpan.textContent = postData.comments_count;

                    setTimeout(() => {
                        scrollEl.scrollTop = scrollEl.scrollHeight;
                    }, 200);

                } catch (e) {
                    console.error('Erro ao enviar:', e);
                    showToast('Erro ao enviar comentário.', 'fas fa-exclamation-circle');
                }

                sendBtn.disabled = false;
                sendBtn.innerHTML = '<i class="fas fa-paper-plane"></i>';
            }

            // ============================================================
            // DELETAR COMENTÁRIO
            // ============================================================
            async function deleteComment(commentId) {
                const confirmed = await showConfirm(
                    'Apagar comentário',
                    'Tem certeza que deseja apagar este comentário? Esta ação não pode ser desfeita.'
                );
                if (!confirmed) return;

                try {
                    const { data: comment } = await supabase
                        .from('comments')
                        .select('*')
                        .eq('id', commentId)
                        .single();

                    const { error } = await supabase
                        .from('comments')
                        .delete()
                        .eq('id', commentId)
                        .eq('user_id', currentUser.id);

                    if (error) throw error;

                    if (comment && comment.audio_url) {
                        try {
                            const fileName = comment.audio_url.split('/').pop();
                            await supabase.storage.from('audio').remove([fileName]);
                        } catch (e) {
                            console.warn('Não foi possível apagar o áudio do storage:', e);
                        }
                    }

                    postData.comments_count = Math.max(0, (postData.comments_count || 1) - 1);
                    const countSpan = document.querySelector('.comment-count');
                    const actionCountSpan = document.getElementById('action-comment-count');
                    if (countSpan) countSpan.textContent = postData.comments_count;
                    if (actionCountSpan) actionCountSpan.textContent = postData.comments_count;

                    loadComments();
                    showToast('Comentário apagado.');

                } catch (e) {
                    console.error('Erro ao deletar comentário:', e);
                    showToast('Erro ao apagar comentário.', 'fas fa-exclamation-circle');
                }
            }

            // ============================================================
            // COMENTÁRIOS
            // ============================================================
            async function loadComments() {
                const containerList = document.getElementById('commentsList');
                if (!containerList) return;

                const { data, error } = await supabase
                    .from('comments')
                    .select(`
                        *,
                        profiles:user_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)
                    `)
                    .eq('post_id', postData.id)
                    .order('created_at', { ascending: true })
                    .limit(100);

                if (error || !data || data.length === 0) {
                    containerList.innerHTML =
                        '<div style="text-align:center;padding:24px 12px;color:var(--text-secondary);font-size:13.5px;background:#f8fbff;border-radius:16px;border:1px dashed var(--border-strong);"><i class="far fa-comment-dots" style="display:block;font-size:26px;margin-bottom:8px;color:var(--accent);"></i>Nenhum comentário ainda. Seja o primeiro a comentar!</div>';
                    return;
                }

                containerList.innerHTML = data.map(c => {
                    const p = c.profiles || {};
                    const av = p.avatar_url || null;
                    const color = p.avatar_color || '#3b82f6';
                    const initial = (p.full_name || 'U')[0].toUpperCase();
                    const isOwn = c.user_id === currentUser.id;

                    let audioHtml = '';
                    if (c.audio_url) {
                        audioHtml = `
                            <div class="comment-audio" data-audio="${c.audio_url}">
                                <button class="ca-play"><i class="fas fa-play"></i></button>
                                <div class="ca-progress"><div class="ca-fill"></div></div>
                                <span class="ca-time">0:00</span>
                            </div>
                        `;
                    }

                    const deleteBtn = isOwn ? `
                        <button class="comment-delete-btn" onclick="deleteComment('${c.id}')" title="Apagar comentário">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    ` : '';

                    return `
                        <div class="comment-item">
                            ${deleteBtn}
                            <div class="avatar-mini" onclick="openUserCard('${p.id}')">
                                ${av ? `<img src="${av}" alt="Avatar">` :
                                `<div class="fallback" style="background:${color};">${initial}</div>`}
                            </div>
                            <div class="comment-body">
                                <div class="comment-header">
                                    <span class="name verified-name" onclick="openUserCard('${p.id}')">${p.full_name || 'Usuário'}${getVerifiedBadgeHtml(p)}</span>
                                    <span class="time">· ${getTimeAgo(c.created_at)}</span>
                                </div>
                                ${c.content ? `<div class="text">${escapeHtml(c.content)}</div>` : ''}
                                ${audioHtml}
                            </div>
                        </div>
                    `;
                }).join('');

                initCommentAudioPlayers();
            }

            function initCommentAudioPlayers() {
                document.querySelectorAll('.comment-audio').forEach(wrap => {
                    const audioUrl = wrap.dataset.audio;
                    const playBtn = wrap.querySelector('.ca-play');
                    const progress = wrap.querySelector('.ca-progress');
                    const fill = wrap.querySelector('.ca-fill');
                    const timeDisplay = wrap.querySelector('.ca-time');

                    let audio = new Audio(audioUrl);
                    let isPlaying = false;

                    playBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (isPlaying) {
                            audio.pause();
                            playBtn.innerHTML = '<i class="fas fa-play"></i>';
                            isPlaying = false;
                        } else {
                            document.querySelectorAll('.comment-audio').forEach(other => {
                                if (other !== wrap && other._audio && !other._audio.paused) {
                                    other._audio.pause();
                                    other._playBtn.innerHTML = '<i class="fas fa-play"></i>';
                                    other._playing = false;
                                }
                            });
                            pauseAllAudioPlayers(null);
                            audio.play().catch(() => {});
                            playBtn.innerHTML = '<i class="fas fa-pause"></i>';
                            isPlaying = true;
                        }
                    });

                    audio.addEventListener('timeupdate', () => {
                        if (!audio.duration || !isFinite(audio.duration)) return;
                        const pct = (audio.currentTime / audio.duration) * 100;
                        fill.style.width = pct + '%';
                        timeDisplay.textContent = formatDuration(Math.floor(audio.currentTime));
                    });

                    audio.addEventListener('ended', () => {
                        playBtn.innerHTML = '<i class="fas fa-play"></i>';
                        isPlaying = false;
                        fill.style.width = '0%';
                        timeDisplay.textContent = '0:00';
                    });

                    progress.addEventListener('click', (e) => {
                        if (!audio.duration || !isFinite(audio.duration)) return;
                        const rect = progress.getBoundingClientRect();
                        const pct = (e.clientX - rect.left) / rect.width;
                        audio.currentTime = Math.max(0, Math.min(1, pct)) * audio.duration;
                    });

                    wrap._audio = audio;
                    wrap._playBtn = playBtn;
                    wrap._playing = false;
                });
            }

            // ============================================================
            // REELS
            // ============================================================
            window.openReels = function(postId) {
                let videoPosts = [];
                if (postData && postData.media_type === 'video') {
                    videoPosts = [postData];
                } else {
                    supabase
                        .from('posts')
                        .select(`*, profiles:user_id (id, full_name, username, avatar_url, avatar_color, is_verified, verified_color)`)
                        .eq('media_type', 'video')
                        .neq('user_id', currentUser.id)
                        .order('created_at', { ascending: false })
                        .limit(30)
                        .then(({ data, error }) => {
                            if (!error && data) {
                                videoPosts = data;
                                const idx = videoPosts.findIndex(p => p.id === postId);
                                if (idx > 0) {
                                    const clicked = videoPosts.splice(idx, 1)[0];
                                    videoPosts.unshift(clicked);
                                }
                                reelsPosts = videoPosts;
                                currentReelsIndex = 0;
                                renderReels();
                                document.getElementById('reelsOverlay').classList.add('active');
                            }
                        });
                    return;
                }
                reelsPosts = videoPosts;
                currentReelsIndex = 0;
                renderReels();
                document.getElementById('reelsOverlay').classList.add('active');
            };

            function renderReels() {
                const wrapper = document.getElementById('reelsWrapper');
                wrapper.innerHTML = '';
                reelsPosts.forEach((post, idx) => {
                    const slide = document.createElement('div');
                    slide.className = 'reels-slide';
                    slide.dataset.index = idx;
                    slide.style.transform = `translateY(${idx * 100}%)`;
                    slide.innerHTML = createReelsSlide(post, idx);
                    wrapper.appendChild(slide);
                });
                updateReelsPosition();
                setupReelsSwipe();
                attachReelsEvents();
            }

            function createReelsSlide(post) {
                const profile = post.profiles || {};
                const avatarUrl = profile.avatar_url;
                const avatarColor = profile.avatar_color || '#3b82f6';
                const initial = (profile.full_name || 'U')[0].toUpperCase();
                const isLiked = userLikes.has(post.id);
                const likeCount = post.likes_count || 0;
                const commentCount = post.comments_count || 0;
                const caption = post.content || '';

                return `
                    <div class="reels-video-container">
                        <video src="${post.media_url}" playsinline preload="metadata"></video>
                    </div>
                    <button class="reels-close-top" onclick="closeReels()">&times;</button>
                    <div class="reels-bottom">
                        <div class="reels-user">
                            <div class="reels-avatar">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` :
                                `<div class="fallback" style="background:${avatarColor};">${initial}</div>`}
                            </div>
                            <span class="reels-name verified-name">${profile.full_name || 'Usuário'}${getVerifiedBadgeHtml(profile)}</span>
                        </div>
                        <div class="reels-caption">${escapeHtml(caption)}</div>
                    </div>
                    <div class="reels-actions">
                        <button class="reels-like-btn ${isLiked ? 'liked' : ''}" data-postid="${post.id}">
                            <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i>
                            <span class="reels-count">${likeCount}</span>
                        </button>
                        <button class="reels-comment-toggle" data-postid="${post.id}">
                            <i class="far fa-comment"></i>
                            <span class="reels-count">${commentCount}</span>
                        </button>
                        <button onclick="sharePost()">
                            <i class="fas fa-share-nodes"></i>
                        </button>
                    </div>
                `;
            }

            function updateReelsPosition() {
                const slides = document.querySelectorAll('#reelsWrapper .reels-slide');
                slides.forEach((slide, idx) => {
                    const offset = idx - currentReelsIndex;
                    slide.style.transform = `translateY(${offset * 100}%)`;
                });
                slides.forEach((slide, idx) => {
                    const video = slide.querySelector('video');
                    if (video) {
                        if (idx === currentReelsIndex) {
                            video.play().catch(() => {});
                            video.muted = false;
                        } else {
                            video.pause();
                            video.muted = true;
                        }
                    }
                });
            }

            function setupReelsSwipe() {
                const wrapper = document.getElementById('reelsWrapper');
                let startY = 0, isDragging = false;

                const handleStart = (y) => { startY = y; isDragging = true; };
                const handleMove = (y) => {
                    if (!isDragging) return;
                    const delta = y - startY;
                    const maxDrag = 150;
                    const clamped = Math.max(-maxDrag, Math.min(maxDrag, delta));
                    document.querySelectorAll('#reelsWrapper .reels-slide').forEach((slide) => {
                        const idx = parseInt(slide.dataset.index);
                        const offset = idx - currentReelsIndex;
                        slide.style.transition = 'none';
                        slide.style.transform = `translateY(${offset * 100 + (clamped / window.innerHeight) * 100}%)`;
                    });
                };
                const handleEnd = (y) => {
                    if (!isDragging) return;
                    isDragging = false;
                    const delta = y - startY;
                    const threshold = window.innerHeight * 0.2;
                    if (Math.abs(delta) > threshold) {
                        if (delta < 0 && currentReelsIndex < reelsPosts.length - 1) currentReelsIndex++;
                        else if (delta > 0 && currentReelsIndex > 0) currentReelsIndex--;
                    }
                    document.querySelectorAll('#reelsWrapper .reels-slide').forEach(s => s.style.transition =
                        'transform 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94)');
                    updateReelsPosition();
                };

                wrapper.addEventListener('touchstart', (e) => handleStart(e.touches[0].clientY), { passive: true });
                wrapper.addEventListener('touchmove', (e) => handleMove(e.touches[0].clientY), { passive: true });
                wrapper.addEventListener('touchend', (e) => handleEnd(e.changedTouches[0].clientY), { passive: true });
            }

            function attachReelsEvents() {
                document.querySelectorAll('.reels-like-btn').forEach(btn => {
                    btn.onclick = async function(e) {
                        e.stopPropagation();
                        const postId = this.dataset.postid;
                        await toggleLike(postId);
                        const post = reelsPosts.find(p => p.id === postId);
                        if (post) {
                            const isLiked = userLikes.has(postId);
                            this.classList.toggle('liked', isLiked);
                            this.querySelector('i').className = isLiked ? 'fas fa-heart' : 'far fa-heart';
                            this.querySelector('.reels-count').textContent = post.likes_count || 0;
                        }
                    };
                });
            }

            window.closeReels = function() {
                document.getElementById('reelsOverlay').classList.remove('active');
                document.querySelectorAll('#reelsWrapper video').forEach(v => v.pause());
                reelsPosts = [];
                currentReelsIndex = 0;
                document.getElementById('reelsWrapper').innerHTML = '';
            };

            // ============================================================
            // LIKE & SHARE
            // ============================================================
            window.toggleLike = async function(postId) {
                if (!currentUser) return;
                const btn = document.querySelector(`.like-btn[data-post-id="${postId}"]`);
                const countSpan = document.getElementById(`like-count-${postId}`);
                const statLikeSpan = document.querySelector('.like-count');
                let count = parseInt(countSpan ? countSpan.textContent : '0') || 0;

                try {
                    if (userLikes.has(postId)) {
                        const { data } = await supabase
                            .from('likes')
                            .select('id')
                            .eq('post_id', postId)
                            .eq('user_id', currentUser.id)
                            .maybeSingle();
                        if (data) await supabase.from('likes').delete().eq('id', data.id);
                        userLikes.delete(postId);
                        if (btn) {
                            btn.classList.remove('liked');
                            btn.querySelector('i').className = 'far fa-heart';
                        }
                        count = Math.max(0, count - 1);
                        if (countSpan) { countSpan.textContent = count; countSpan.classList.remove('liked-count'); }
                        if (statLikeSpan) statLikeSpan.textContent = count;
                        if (postData && postData.id === postId) postData.likes_count = count;
                    } else {
                        await supabase.from('likes').insert({ post_id: postId, user_id: currentUser.id });
                        userLikes.add(postId);
                        if (btn) {
                            btn.classList.add('liked');
                            btn.querySelector('i').className = 'fas fa-heart';
                        }
                        count++;
                        if (countSpan) { countSpan.textContent = count; countSpan.classList.add('liked-count'); }
                        if (statLikeSpan) statLikeSpan.textContent = count;
                        if (postData && postData.id === postId) postData.likes_count = count;
                    }
                } catch (e) { console.error(e); }
            };

            window.sharePost = function() {
                const url = window.location.href;
                if (navigator.share) {
                    navigator.share({ title: 'Zonne', text: 'Veja esta publicação!', url }).catch(() => {});
                } else {
                    navigator.clipboard.writeText(url)
                        .then(() => showToast('Link copiado para a área de transferência!'))
                        .catch(() => showToast('Não foi possível copiar o link.', 'fas fa-exclamation-circle'));
                }
            };

            // ============================================================
            // USER CARD
            // ============================================================
            window.openUserCard = async function(userId) {
                const overlay = document.getElementById('userCardOverlay');
                const content = document.getElementById('userCardContent');
                overlay.classList.add('active');
                content.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin" style="color:var(--accent);"></i> Carregando…</div>';

                const { data: profile, error } = await supabase.from('profiles').select('*').eq('id', userId).single();

                if (error || !profile) {
                    content.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-secondary);">Perfil não encontrado</div>';
                    return;
                }

                const isOwn = userId === currentUser.id;
                let isFollowing = false;
                if (!isOwn) {
                    const { data: followData } = await supabase
                        .from('friends').select('id').eq('user_id', currentUser.id).eq('friend_id', userId).maybeSingle();
                    isFollowing = !!followData;
                }

                const avatarUrl = profile.avatar_url;
                const color = profile.avatar_color || '#3b82f6';
                const initial = (profile.full_name || 'U')[0].toUpperCase();

                content.innerHTML = `
                    <button class="close-card" onclick="closeUserCard()">&times;</button>
                    <div class="avatar-large">
                        ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` :
                        `<div class="fallback" style="background:${color};">${initial}</div>`}
                    </div>
                    <div class="name verified-name">${profile.full_name || 'Usuário'}${getVerifiedBadgeHtml(profile)}</div>
                    <div class="username">@${profile.username || 'usuario'}</div>
                    ${profile.bio ? `<div class="bio">${escapeHtml(profile.bio)}</div>` : '<div style="height:12px;"></div>'}
                    <div class="stats">
                        <div class="stat">
                            <div class="number">${profile.followers_count || 0}</div>
                            <div class="label">Seguidores</div>
                        </div>
                        <div class="stat">
                            <div class="number">${profile.following_count || 0}</div>
                            <div class="label">Seguindo</div>
                        </div>
                    </div>
                    <div class="card-actions">
                        ${!isOwn ? `
                            <button class="btn-follow ${isFollowing ? 'following' : ''}" onclick="toggleFollowCard('${userId}')">
                                ${isFollowing ? '<i class="fas fa-check"></i> Seguindo' : '<i class="fas fa-plus"></i> Seguir'}
                            </button>
                            <button class="btn-profile" onclick="closeUserCard(); goToUserProfile('${userId}')">
                                <i class="fas fa-user"></i> Ver perfil
                            </button>
                        ` : `
                            <button class="btn-profile" onclick="closeUserCard(); goToMyProfile()">
                                <i class="fas fa-user"></i> Meu perfil
                            </button>
                        `}
                    </div>
                `;
            };

            window.closeUserCard = function() {
                document.getElementById('userCardOverlay').classList.remove('active');
            };

            window.toggleFollowCard = async function(userId) {
                const btn = document.querySelector('.btn-follow');
                if (!btn) return;
                try {
                    const isFollowing = btn.classList.contains('following');
                    if (isFollowing) {
                        await supabase.from('friends').delete().eq('user_id', currentUser.id).eq('friend_id', userId);
                        btn.classList.remove('following');
                        btn.innerHTML = '<i class="fas fa-plus"></i> Seguir';
                    } else {
                        await supabase.from('friends').insert({ user_id: currentUser.id, friend_id: userId });
                        btn.classList.add('following');
                        btn.innerHTML = '<i class="fas fa-check"></i> Seguindo';
                    }
                } catch (e) { console.error(e); }
            };

            window.goToUserProfile = function(userId) {
                document.getElementById('moreMenu')?.classList.remove('active');
                window.location.href = `perfil.html?id=${userId}`;
            };
            window.goToMyProfile = function() {
                if (currentUser) window.location.href = 'perfil.html';
            };
            window.goBack = function() {
                window.history.back();
            };

            // ============================================================
            // SALVAR / DENÚNCIA
            // ============================================================
            window.toggleSave = async function() {
                if (!currentUser || !postData) return;
                const saveBtn = document.querySelector('.save-btn');
                const isSaved = saveBtn.classList.contains('saved');

                try {
                    if (isSaved) {
                        const { data } = await supabase
                            .from('saved_posts').select('id').eq('user_id', currentUser.id).eq('post_id', postData.id).maybeSingle();
                        if (data) await supabase.from('saved_posts').delete().eq('id', data.id);
                        savedPosts.delete(postData.id);
                        saveBtn.classList.remove('saved');
                        saveBtn.innerHTML = '<i class="far fa-bookmark"></i> Salvar';
                        showToast('Removido dos salvos.');
                    } else {
                        await supabase.from('saved_posts').insert({ user_id: currentUser.id, post_id: postData.id });
                        savedPosts.add(postData.id);
                        saveBtn.classList.add('saved');
                        saveBtn.innerHTML = '<i class="fas fa-bookmark"></i> Salvo';
                        showToast('Publicação salva!');
                    }
                    document.getElementById('moreMenu').classList.remove('active');
                } catch (e) {
                    showToast('Erro ao salvar publicação.', 'fas fa-exclamation-circle');
                }
            };

            window.openReport = function() {
                document.getElementById('moreMenu').classList.remove('active');
                document.getElementById('reportCard').classList.add('active');
                document.querySelectorAll('#reportOptions button').forEach(b => b.classList.remove('active'));
                document.getElementById('reportDetails').value = '';
            };

            window.closeReport = function() {
                document.getElementById('reportCard').classList.remove('active');
            };

            window.submitReport = function() {
                const selected = document.querySelector('#reportOptions button.active');
                const reason = selected ? selected.dataset.reason : 'Não especificado';
                const details = document.getElementById('reportDetails').value.trim();

                if (!selected) {
                    showToast('Selecione um motivo para a denúncia.', 'fas fa-info-circle');
                    return;
                }

                const body = `Denúncia (ID: ${postData.id})\nMotivo: ${reason}\nDetalhes: ${details || 'Nenhum'}\nDenunciante: ${currentProfile?.full_name || 'Anônimo'}\nData: ${new Date().toLocaleString()}`;
                window.location.href = `mailto:reginaldomuanza83@gmail.com?subject=Denúncia&body=${encodeURIComponent(body)}`;
                closeReport();
                showToast('Denúncia preparada para envio.');
            };

            document.querySelectorAll('#reportOptions button').forEach(btn => {
                btn.addEventListener('click', function() {
                    document.querySelectorAll('#reportOptions button').forEach(b => b.classList.remove('active'));
                    this.classList.add('active');
                });
            });

            // ============================================================
            // INIT
            // ============================================================
            document.addEventListener('DOMContentLoaded', () => {
                checkAuth();
                setInterval(loadUnreadMessagesCount, 30000);

                if (scrollEl) {
                    let touchStartY = 0;
                    scrollEl.addEventListener('touchstart', (e) => {
                        touchStartY = e.touches[0].clientY;
                    }, { passive: true });
                    scrollEl.addEventListener('touchmove', (e) => {
                        const y = e.touches[0].clientY;
                        const delta = y - touchStartY;
                        if (scrollEl.scrollTop <= 0 && delta > 0) {
                            e.preventDefault();
                        }
                    }, { passive: false });
                }
            });

            window.deleteComment = deleteComment;
        })();
