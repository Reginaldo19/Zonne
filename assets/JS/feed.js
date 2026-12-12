        (function() {
          
          
            let currentUser = null;
            let currentProfile = null;
            let posts = [];
            let stories = [];
            let userLikes = new Set();
            let explorePosts = [];
            let friendsList = [];
            let usersWithActiveStory = new Set();
            let seenStories = new Set();

            // Áudio
            let mediaRecorder = null;
            let audioChunks = [];
            let audioBlob = null;
            let audioUrl = null;
            let isRecording = false;
            let isPaused = false;
            let recordTimer = 0;
            let timerInterval = null;
            let audioContext = null;
            let analyser = null;
            let dataArray = null;
            let animationId = null;

            // Preview de áudio
            let audioPreviewElement = null;

            // Carrossel
            let selectedImageFiles = [];
            let selectedAudioFile = null;
            let selectedVideoFile = null;
            let currentPreviewSlide = 0;

            // Stories
            let storyInterval = null;
            let currentStoryIndex = 0;
            let userStories = [];
            let storyMediaFile = null;
            let storyMediaType = null;
            let selectedStoryEmoji = '🌙';

            // Reels
            let reelsPosts = [];
            let currentReelsIndex = 0;

            let currentSearchTab = 'users';
            let searchDebounceTimer = null;

            let messagesConfig = {
                table: 'messages',
                chatIdColumn: 'chat_id',
                readColumn: 'read_at',
                detected: false
            };

            let mentionedFriends = new Set();

            const activeAudioPlayers = new Set();
            const videoObservers = new WeakMap();
            const videoMuteState = new WeakMap();

            // Views

            const feedPosts = document.getElementById('feedPosts');
            const storiesRow = document.getElementById('storiesRow');
            const reelsWrapper = document.getElementById('reelsWrapper');

            // ============================================================
            // SEEN STORIES
            // ============================================================
            function loadSeenStories() {
                try {
                    const stored = localStorage.getItem('zonne_seen_stories');
                    if (stored) {
                        const arr = JSON.parse(stored);
                        const now = Date.now();
                        const valid = arr.filter(item => (now - item.ts) < 24 * 60 * 60 * 1000);
                        seenStories = new Set(valid.map(item => item.id));
                        localStorage.setItem('zonne_seen_stories', JSON.stringify(valid));
                    }
                } catch (e) {
                    seenStories = new Set();
                }
            }

            function markStoryAsSeen(userId) {
                seenStories.add(userId);
                try {
                    const stored = localStorage.getItem('zonne_seen_stories');
                    const arr = stored ? JSON.parse(stored) : [];
                    if (!arr.find(item => item.id === userId)) {
                        arr.push({
                            id: userId,
                            ts: Date.now()
                        });
                        localStorage.setItem('zonne_seen_stories', JSON.stringify(arr));
                    }
                } catch (e) {}
            }

            // ============================================================
            // NAVEGAÇÃO
            // ============================================================
            let pageHistory = ['feed'];

            window.addEventListener('popstate', function() {
                if (pageHistory.length > 1) {
                    pageHistory.pop();
                    const prev = pageHistory[pageHistory.length - 1];
                    if (prev === 'feed') goToFeed();
                    else if (prev === 'explore') goToExplore();
                    else if (prev === 'create') goToCreatePost();
                    else if (prev === 'search') goToSearch();
                    else goToFeed();
                } else {
                    goToFeed();
                }
            });

            function pushPage(page) {
                if (pageHistory[pageHistory.length - 1] !== page) {
                    pageHistory.push(page);
                    window.history.pushState({
                        page: page
                    }, '', window.location.pathname);
                }
            }

            function hideAllPages() {
                document.body.classList.remove('zonne-starting');
                document.body.classList.remove('zonne-feed-active');
                const legacyTopBar = document.querySelector('body > .top-bar');
                if (legacyTopBar) legacyTopBar.style.display = '';
                document.querySelector('.feed-page').style.display = 'none';
                document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
                document.querySelectorAll('.bottom-nav .nav-item').forEach(n => n.classList.remove('active'));
                document.querySelectorAll('.sidebar .nav-menu .menu-item').forEach(n => n.classList.remove('active'));
            }

            window.goToFeed = function() {
                hideAllPages();
                document.body.classList.add('zonne-feed-active');
                document.querySelector('.feed-page').style.display = 'block';
                const firstBottomItem = document.querySelector('.bottom-nav .nav-item:first-child');
                if (firstBottomItem) firstBottomItem.classList.add('active');
                const firstSideItem = document.querySelector('.sidebar .nav-menu .menu-item');
                if (firstSideItem) firstSideItem.classList.add('active');
                if (pageHistory[pageHistory.length - 1] !== 'feed') pushPage('feed');
                loadFeed();
            };


            // ============================================================
            // VISUALIZADOR DE FOTOGRAFIAS EM ECRÃ INTEIRO
            // ============================================================
            let activeViewerPostId = null;

            window.openPostMediaViewer = function(imageUrl, postId, imageIndex) {
                const viewer = document.getElementById('postMediaViewer');
                const image = document.getElementById('postMediaViewerImage');
                if (!viewer || !image || !imageUrl) return;
                activeViewerPostId = postId;
                image.src = imageUrl;
                viewer.classList.add('active');
                viewer.setAttribute('aria-hidden', 'false');
                document.body.classList.add('media-viewer-open');

                const sourceCard = document.querySelector('.post-card[data-post-id="' + postId + '"]');
                const sourceLike = sourceCard ? sourceCard.querySelector('.like-btn') : null;
                const likeBtn = document.getElementById('pmvLikeBtn');
                const likeCountSource = sourceCard ? sourceCard.querySelector('#like-count-' + postId) : null;
                const commentCountSource = sourceCard ? sourceCard.querySelector('#comment-count-' + postId) : null;
                const viewerLikeCount = document.getElementById('pmvLikeCount');
                const viewerCommentCount = document.getElementById('pmvCommentCount');
                if (viewerLikeCount) viewerLikeCount.textContent = likeCountSource ? likeCountSource.textContent.trim() : '0';
                if (viewerCommentCount) viewerCommentCount.textContent = commentCountSource ? commentCountSource.textContent.trim() : '0';
                if (sourceLike && likeBtn) {
                    likeBtn.classList.toggle('liked', sourceLike.classList.contains('liked'));
                    likeBtn.innerHTML = sourceLike.classList.contains('liked')
                        ? '<i class="fas fa-heart"></i><span>Gostei</span>'
                        : '<i class="far fa-heart"></i><span>Gostar</span>';
                }
                document.getElementById('pmvLikeBtn').onclick = function() {
                    const original = document.querySelector('.post-card[data-post-id="' + activeViewerPostId + '"] .like-btn');
                    if (original) {
                        original.click();
                        setTimeout(() => {
                            const liked = original.classList.contains('liked');
                            likeBtn.classList.toggle('liked', liked);
                            likeBtn.innerHTML = liked
                                ? '<i class="fas fa-heart"></i><span>Gostei</span><b class="pmv-count" id="pmvLikeCount"></b>'
                                : '<i class="far fa-heart"></i><span>Gostar</span><b class="pmv-count" id="pmvLikeCount"></b>';
                            const updatedCount = original.querySelector('.count-badge');
                            const viewerCount = document.getElementById('pmvLikeCount');
                            if (viewerCount) viewerCount.textContent = updatedCount ? updatedCount.textContent.trim() : '0';
                        }, 120);
                    }
                };
                document.getElementById('pmvCommentBtn').onclick = function() {
                    const id = activeViewerPostId;
                    closePostMediaViewer();
                    if (id) goToPost(id);
                };
                document.getElementById('pmvShareBtn').onclick = function() {
                    if (activeViewerPostId) sharePost(activeViewerPostId);
                };
            };

            window.closePostMediaViewer = function() {
                const viewer = document.getElementById('postMediaViewer');
                if (!viewer) return;
                viewer.classList.remove('active');
                viewer.setAttribute('aria-hidden', 'true');
                document.getElementById('postMediaViewerImage').src = '';
                document.body.classList.remove('media-viewer-open');
                activeViewerPostId = null;
            };

            document.addEventListener('keydown', function(event) {
                if (event.key === 'Escape') closePostMediaViewer();
            });

            window.goToPost = function(postId) {
                pushPage('post');
                window.location.href = 'post.html?id=' + postId;
            };

            window.goToCreatePost = function() {
                hideAllPages();
                document.getElementById('createPostPage').classList.add('active');
                document.querySelectorAll('.bottom-nav .nav-item')[2].classList.add('active');
                pushPage('create');
                resetCreatePost();
                updateCreatePageProfile();
            };

            window.goToExplore = function() {
                hideAllPages();
                document.getElementById('explorePage').classList.add('active');
                document.querySelectorAll('.bottom-nav .nav-item')[3].classList.add('active');
                document.querySelectorAll('.sidebar .nav-menu .menu-item')[1].classList.add('active');
                pushPage('explore');
                loadExplore();
            };

            window.goToSearch = function() {
                hideAllPages();
                document.getElementById('searchPage').classList.add('active');
                document.querySelectorAll('.bottom-nav .nav-item')[1].classList.add('active');
                pushPage('search');
                setTimeout(() => {
                    const input = document.getElementById('searchInput');
                    if (input) input.focus();
                }, 100);
            };

            window.goToMyProfile = function() {
                if (currentUser) window.location.href = 'perfil.html';
            };

            window.goToUserProfile = function(userId) {
                window.location.href = 'perfil.html?id=' + userId;
            };

            window.goBack = function() {
                if (pageHistory.length > 1) {
                    pageHistory.pop();
                    const prev = pageHistory[pageHistory.length - 1];
                    if (prev === 'feed') goToFeed();
                    else if (prev === 'explore') goToExplore();
                    else if (prev === 'create') goToCreatePost();
                    else if (prev === 'search') goToSearch();
                    else goToFeed();
                } else {
                    goToFeed();
                }
            };

            // ============================================================
            // PESQUISA
            // ============================================================
            window.switchSearchTab = function(tab) {
                currentSearchTab = tab;
                document.querySelectorAll('.search-tab').forEach(t => {
                    t.classList.toggle('active', t.dataset.tab === tab);
                });
                performSearch();
            };

            function performSearch() {
                const query = document.getElementById('searchInput').value.trim().toLowerCase();
                const results = document.getElementById('searchResults');

                if (query.length < 1) {
                    results.innerHTML = '<div class="search-empty"><i class="fas fa-search"></i><h3>Comece a digitar</h3></div>';
                    return;
                }

                if (currentSearchTab === 'users') {
                    const matches = friendsList.filter(f =>
                        (f.full_name && f.full_name.toLowerCase().includes(query)) ||
                        (f.username && f.username.toLowerCase().includes(query))
                    );

                    if (matches.length === 0) {
                        results.innerHTML = '<div class="search-empty"><i class="fas fa-user-slash"></i><h3>Nenhum usuário</h3></div>';
                        return;
                    }

                    results.innerHTML = matches.map(f => {
                        const avatarUrl = f.avatar_url;
                        const color = f.avatar_color || '#6c63ff';
                        const initial = (f.full_name || 'U')[0].toUpperCase();
                        return `
                            <div class="search-user-item" onclick="goToUserProfile('${f.id}')">
                                <div class="su-avatar">
                                    ${avatarUrl ? `<img src="${avatarUrl}" alt="">` : `<div class="fallback" style="background:${color};">${initial}</div>`}
                                </div>
                                <div class="su-info">
                                    <div class="su-name">${escapeHtml(f.full_name || 'Usuário')}</div>
                                    <div class="su-username">@${escapeHtml(f.username || 'usuario')}</div>
                                </div>
                                <button class="su-action" onclick="event.stopPropagation(); goToUserProfile('${f.id}')">Ver</button>
                            </div>
                        `;
                    }).join('');
                } else {
                    const matches = posts.filter(p => (p.content && p.content.toLowerCase().includes(query)));

                    if (matches.length === 0) {
                        results.innerHTML = '<div class="search-empty"><i class="fas fa-image"></i><h3>Nenhuma publicação</h3></div>';
                        return;
                    }

                    results.innerHTML = matches.map(p => {
                        const isVideo = p.media_type === 'video';
                        const thumb = p.media_url
                            ? (isVideo
                                ? `<video src="${p.media_url}#t=0.1" muted preload="metadata"></video>`
                                : `<img src="${p.media_url}" alt="">`)
                            : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-secondary);"><i class="fas fa-align-left"></i></div>`;

                        return `
                            <div class="search-post-item" onclick="goToPost('${p.id}')">
                                <div class="sp-thumb">${thumb}</div>
                                <div class="sp-info">
                                    <div class="sp-text">${escapeHtml(p.content || 'Publicação sem texto')}</div>
                                    <div class="sp-meta">
                                        <span><i class="fas fa-user"></i> ${escapeHtml(p.profiles?.full_name || 'Usuário')}</span>
                                        <span><i class="fas fa-clock"></i> ${getTimeAgo(p.created_at)}</span>
                                    </div>
                                </div>
                            </div>
                        `;
                    }).join('');
                }
            }

            function setupSearchInput() {
                const input = document.getElementById('searchInput');
                if (!input) return;
                input.addEventListener('input', function() {
                    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
                    searchDebounceTimer = setTimeout(performSearch, 250);
                });
            }

            // ============================================================
            // SIDEBAR
            // ============================================================
            function updateSidebarProfile() {
                if (!currentProfile) return;
                const av = document.getElementById('sidebarAvatar');

                if (currentProfile.avatar_url) {
                    av.innerHTML = '<img src="' + currentProfile.avatar_url + '" alt="Avatar">';
                } else {
                    const color = currentProfile.avatar_color || '#6c63ff';
                    const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                    av.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }

                document.getElementById('sidebarName').textContent = currentProfile.full_name || 'Usuário';
                document.getElementById('sidebarUsername').textContent = '@' + (currentProfile.username || 'usuario');
            }

            async function loadSidebarStats() {
                try {
                    const {
                        count
                    } = await supabase.from('posts').select('id', {
                        count: 'exact',
                        head: true
                    }).eq('user_id', currentUser.id);
                    document.getElementById('sidebarPosts').textContent = count || 0;
                } catch (e) {}

                try {
                    const {
                        count
                    } = await supabase.from('friends').select('id', {
                        count: 'exact',
                        head: true
                    }).eq('friend_id', currentUser.id);
                    document.getElementById('sidebarFollowers').textContent = count || 0;
                } catch (e) {}

                try {
                    const {
                        count
                    } = await supabase.from('friends').select('id', {
                        count: 'exact',
                        head: true
                    }).eq('user_id', currentUser.id);
                    document.getElementById('sidebarFollowing').textContent = count || 0;
                } catch (e) {}
            }

            // ============================================================
            // RESET CREATE POST
            // ============================================================
            function resetCreatePost() {
                document.getElementById('createPostContent').value = '';
                document.getElementById('createPreview').style.display = 'none';
                document.getElementById('createPreviewImg').style.display = 'none';
                document.getElementById('createPreviewVideo').style.display = 'none';
                document.getElementById('previewCarousel').style.display = 'none';
                document.getElementById('previewCarouselTrack').innerHTML = '';
                document.getElementById('previewCarouselDots').innerHTML = '';
                document.getElementById('audioSelector').style.display = 'none';
                document.getElementById('audioRecorder').style.display = 'none';
                document.getElementById('audioPreviewBox').style.display = 'none';
                document.getElementById('createMediaStatus').textContent = '';
                document.getElementById('charCounter').textContent = '0 / 1000';

                selectedImageFiles = [];
                selectedAudioFile = null;
                selectedVideoFile = null;
                audioBlob = null;
                audioUrl = null;

                document.getElementById('createImageInput').value = '';
                document.getElementById('createVideoInput').value = '';
                document.getElementById('createAudioInput').value = '';

                resetAudioRecorder();
                document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
                mentionedFriends.clear();

                if (audioPreviewElement) {
                    audioPreviewElement.pause();
                    audioPreviewElement = null;
                }

                currentPreviewSlide = 0;
            }

            function updateCreatePageProfile() {
                if (!currentProfile) return;
                const avatarEl = document.getElementById('createPageAvatar');

                if (currentProfile.avatar_url) {
                    avatarEl.innerHTML = '<img src="' + currentProfile.avatar_url + '" alt="Avatar">';
                } else {
                    const color = currentProfile.avatar_color || '#6c63ff';
                    const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                    avatarEl.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }

                document.getElementById('createPageName').textContent = currentProfile.full_name || 'Usuário';
                document.getElementById('createPageUsername').textContent = '@' + (currentProfile.username || 'usuario');
            }

            window.removePreview = function() {
                document.getElementById('createPreview').style.display = 'none';
                document.getElementById('createPreviewImg').style.display = 'none';
                document.getElementById('createPreviewVideo').style.display = 'none';
                document.getElementById('previewCarousel').style.display = 'none';
                document.getElementById('previewCarouselTrack').innerHTML = '';
                document.getElementById('previewCarouselDots').innerHTML = '';
                selectedImageFiles = [];
                selectedVideoFile = null;
                document.getElementById('createImageInput').value = '';
                document.getElementById('createVideoInput').value = '';
                document.getElementById('createMediaStatus').textContent = '';
                document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
            };

            // ============================================================
            // AUTENTICAÇÃO
            // ============================================================
            async function checkAuth() {
                const {
                    data,
                    error
                } = await supabase.auth.getSession();

                if (error || !data.session) {
                    window.location.href = 'index.html';
                    return;
                }

                currentUser = data.session.user;

                loadSeenStories();

                await loadProfile();
                await detectMessagesConfig();
                await loadFriends();
                await loadStories();
                await loadFeed();
                await loadNotifications();
                await updateAllBadges();
                await loadSidebarStats();

                setInterval(updateAllBadges, 30000);
                setInterval(updateMessageBadge, 15000);
            }

            async function loadProfile() {
                const {
                    data,
                    error
                } = await supabase.from('profiles').select('*').eq('id', currentUser.id).single();

                if (error) {
                    console.error(error);
                    return;
                }

                currentProfile = data;
                updateUI();
                updateSidebarProfile();
            }

            function updateUI() {
                if (!currentProfile) return;

                // Mantém a fotografia real do utilizador no item Perfil da navegação inferior.
                const navAvatar = document.getElementById('navProfileAvatar');
                if (navAvatar) {
                    const badge = document.getElementById('profileBadge');
                    const badgeHtml = badge ? badge.outerHTML : '';
                    if (currentProfile.avatar_url) {
                        navAvatar.innerHTML = '<img class="nav-profile-photo" src="' + currentProfile.avatar_url + '" alt="Minha foto de perfil">' + badgeHtml;
                    } else {
                        const color = currentProfile.avatar_color || '#3157e8';
                        const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                        navAvatar.innerHTML = '<span class="nav-profile-fallback" style="background:' + color + ';">' + initial + '</span>' + badgeHtml;
                    }
                }

                const avatarEl = document.getElementById('userAvatar');

                if (currentProfile.avatar_url) {
                    avatarEl.innerHTML = '<img src="' + currentProfile.avatar_url + '" alt="Avatar"><span class="badge-avatar" id="followBadge" style="display:none;">0</span>';
                } else {
                    const color = currentProfile.avatar_color || '#6c63ff';
                    const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                    avatarEl.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div><span class="badge-avatar" id="followBadge" style="display:none;">0</span>';
                }

                const cpAvatar = document.getElementById('createPostAvatar');

                if (currentProfile.avatar_url) {
                    cpAvatar.innerHTML = '<img src="' + currentProfile.avatar_url + '" alt="Avatar">';
                } else {
                    const color = currentProfile.avatar_color || '#6c63ff';
                    const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                    cpAvatar.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }
            }

            async function loadFriends() {
                const {
                    data,
                    error
                } = await supabase
                    .from('friends')
                    .select('friend_id, profiles:friend_id (id, full_name, username, avatar_url, avatar_color)')
                    .eq('user_id', currentUser.id);

                if (error) return;
                friendsList = data.map(f => f.profiles).filter(Boolean);
            }

            // ============================================================
            // MENSAGENS CONFIG
            // ============================================================
            async function detectMessagesConfig() {
                try {
                    const {
                        data,
                        error
                    } = await supabase.from('messages').select('*').limit(1);

                    if (error) {
                        messagesConfig.detected = false;
                        return;
                    }

                    if (data && data.length > 0) {
                        const columns = Object.keys(data[0]);
                        messagesConfig.chatIdColumn = columns.includes('chat_id') ? 'chat_id' : null;
                        messagesConfig.readColumn = columns.includes('read_at') ? 'read_at' : columns.includes('read') ? 'read' : null;
                        messagesConfig.detected = !!(messagesConfig.chatIdColumn && messagesConfig.readColumn);
                    } else {
                        messagesConfig.detected = true;
                    }
                } catch (e) {
                    messagesConfig.detected = false;
                }
            }

            // ============================================================
            // BADGES
            // ============================================================
            async function updateAllBadges() {
                await loadNotifications();
                await updateMessageBadge();
                await updateProfileBadge();
            }

            async function updateMessageBadge() {
                const badge = document.getElementById('msgBadge');
                const sidebarBadge = document.getElementById('sidebarMsgBadge');

                if (!currentUser || !messagesConfig.detected) return;

                try {
                    const {
                        data: memberships,
                        error: memError
                    } = await supabase.from('chat_members').select('chat_id').eq('user_id', currentUser.id);

                    if (memError || !memberships || memberships.length === 0) {
                        if (badge) badge.style.display = 'none';
                        if (sidebarBadge) sidebarBadge.style.display = 'none';
                        return;
                    }

                    const chatIds = memberships.map(m => m.chat_id);

                    const {
                        data: unreadMsgs,
                        error: msgError
                    } = await supabase.from('messages').select('id').in('chat_id', chatIds).neq('sender_id', currentUser.id).is('read_at', null);

                    if (msgError) return;

                    const count = unreadMsgs ? unreadMsgs.length : 0;

                    if (count > 0) {
                        if (badge) {
                            badge.style.display = 'flex';
                            badge.textContent = count > 9 ? '9+' : count;
                        }
                        if (sidebarBadge) {
                            sidebarBadge.style.display = 'flex';
                            sidebarBadge.textContent = count > 9 ? '9+' : count;
                        }
                    } else {
                        if (badge) badge.style.display = 'none';
                        if (sidebarBadge) sidebarBadge.style.display = 'none';
                    }
                } catch (e) {}
            }

            async function updateProfileBadge() {
                const badge = document.getElementById('profileBadge');
                const followBadge = document.getElementById('followBadge');

                try {
                    const {
                        count,
                        error
                    } = await supabase.from('notifications').select('id', {
                        count: 'exact',
                        head: true
                    }).eq('user_id', currentUser.id).eq('type', 'follow').eq('read', false);

                    if (error) throw error;

                    const c = count || 0;

                    if (badge) {
                        badge.style.display = c > 0 ? 'flex' : 'none';
                        if (c > 0) badge.textContent = c > 9 ? '9+' : c;
                    }

                    if (followBadge) {
                        followBadge.style.display = c > 0 ? 'flex' : 'none';
                        if (c > 0) followBadge.textContent = c > 9 ? '9+' : c;
                    }
                } catch (e) {}
            }

            async function loadNotifications() {
                try {
                    const {
                        count,
                        error
                    } = await supabase.from('notifications').select('id', {
                        count: 'exact',
                        head: true
                    }).eq('user_id', currentUser.id).eq('read', false);

                    if (error) return;

                    const badge = document.getElementById('notifBadge');
                    if (!badge) return;

                    const c = count || 0;

                    if (c > 0) {
                        badge.style.display = 'flex';
                        badge.textContent = c > 9 ? '9+' : c;
                    } else {
                        badge.style.display = 'none';
                    }
                } catch (e) {}
            }

            // ============================================================
            // UTILS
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

            // Selo de verificação dos perfis
            function getVerifiedBadgeHtml(profile) {
                if (!profile) return '';

                // Aceita boolean, número e texto, conforme o tipo guardado no Supabase.
                const rawVerified = profile.is_verified ?? profile.verified ?? profile.account_verified ?? profile.verified_account ?? profile.verification_status;
                const verifiedValue = String(rawVerified ?? '').trim().toLowerCase();
                const isVerified = rawVerified === true || rawVerified === 1 ||
                    ['true', '1', 'yes', 'sim', 'verified', 'verificado', 'approved', 'aprovado'].includes(verifiedValue);
                if (!isVerified) return '';

                let badgeColor = profile.verified_color || profile.verification_color || '#2575fc';
                if (typeof badgeColor !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(badgeColor)) badgeColor = '#2575fc';

                return `
                    <span class="verified-badge" title="Conta verificada" aria-label="Conta verificada" style="color:${badgeColor};">
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z"/>
                        </svg>
                    </span>
                `;
            }

            function formatViews(n) {
                n = Number(n) || 0;
                if (n < 1000) return n.toString();
                if (n < 1000000) return (n / 1000).toFixed(1).replace('.0', '') + 'K';
                return (n / 1000000).toFixed(1).replace('.0', '') + 'M';
            }

            // ============================================================
            // FEED
            // ============================================================
            async function loadFeed() {
                feedPosts.innerHTML = `
                    <div class="skeleton-card">
                        <div class="sk-header">
                            <div class="skeleton-circle"></div>
                            <div class="sk-lines">
                                <div class="skeleton-line"></div>
                                <div class="skeleton-line"></div>
                            </div>
                        </div>
                        <div class="skeleton-line" style="width:70%;"></div>
                        <div class="skeleton-line" style="width:40%;"></div>
                    </div>
                `;

                try {
                    const [postsResult, likesResult] = await Promise.all([
                        supabase
                        .from('posts')
                        .select(`
                            *,
                            profiles:user_id (*)
                        `)
                        .neq('user_id', currentUser.id)
                        .order('created_at', {
                            ascending: false
                        })
                        .limit(50),
                        supabase.from('likes').select('post_id').eq('user_id', currentUser.id)
                    ]);

                    if (postsResult.error) {
                        feedPosts.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-circle"></i><h3>Erro ao carregar</h3></div>';
                        return;
                    }

                    posts = postsResult.data || [];

                    if (posts.length > 0) {
                        const postIds = posts.map(p => p.id);
                        const {
                            data: allLikes
                        } = await supabase.from('likes').select('post_id').in('post_id', postIds);

                        const likesCountMap = {};
                        if (allLikes) {
                            allLikes.forEach(l => {
                                likesCountMap[l.post_id] = (likesCountMap[l.post_id] || 0) + 1;
                            });
                        }

                        posts.forEach(p => {
                            p.likes_count = likesCountMap[p.id] || 0;
                        });
                    }

                    if (likesResult.data) {
                        userLikes = new Set(likesResult.data.map(l => l.post_id));
                    }

                    posts = shuffleArray(posts);
                    renderPosts();
                    setupMediaObserver();
                } catch (e) {
                    console.error('Erro loadFeed:', e);
                    feedPosts.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-circle"></i><h3>Erro ao carregar</h3></div>';
                }
            }

            function shuffleArray(a) {
                for (let i = a.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [a[i], a[j]] = [a[j], a[i]];
                }
                return a;
            }

            function renderPosts() {
                if (posts.length === 0) {
                    feedPosts.innerHTML = '<div class="empty-state"><i class="fas fa-newspaper"></i><h3>Nenhuma publicação</h3></div>';
                    return;
                }

                feedPosts.innerHTML = posts.map((post, i) => {
                    const mb = i < posts.length - 1 ? '16px' : '0';
                    return renderPostCard(post).replace('<div class="post-card"', `<div class="post-card" style="margin-bottom:${mb}"`);
                }).join('');

                attachPostEvents();
            }

            function renderPostCard(post) {
                const profile = post.profiles || {};
                const avatarUrl = profile.avatar_url;
                const avatarColor = profile.avatar_color || '#6c63ff';
                const initial = (profile.full_name || 'U')[0].toUpperCase();
                const timeAgo = getTimeAgo(post.created_at);

                const isLiked = userLikes.has(post.id);
                const likeCount = post.likes_count || 0;
                const commentCount = post.comments_count || 0;
                const viewsCount = post.views_count || 0;

                const audioDur = formatDuration(post.audio_duration);

                // Borda condicional
                const hasStory = usersWithActiveStory.has(profile.id);
                const storySeen = seenStories.has(profile.id);

                let avatarClass = '';
                let avatarClick = `openUserCard('${profile.id}')`;

                if (hasStory) {
                    avatarClass = storySeen ? 'has-story seen-story' : 'has-story';
                    avatarClick = `openStoryFullscreen('${profile.id}')`;
                }

                // Tipo
                let postType = 'text';
                let postTypeLabel = 'Texto';
                let postTypeIcon = 'fa-align-left';

                if (post.audio_url && post.media_url) {
                    postType = 'photo';
                    postTypeLabel = 'Áudio';
                    postTypeIcon = 'fa-music';
                } else if (post.media_type === 'image') {
                    postType = 'photo';
                    postTypeLabel = 'Foto';
                    postTypeIcon = 'fa-image';
                } else if (post.media_type === 'video') {
                    postType = 'video';
                    postTypeLabel = 'Vídeo';
                    postTypeIcon = 'fa-video';
                } else if (post.media_type === 'audio') {
                    postType = 'audio';
                    postTypeLabel = 'Áudio';
                    postTypeIcon = 'fa-microphone';
                }

                let mediaHtml = '';

                // Carrossel
                let mediaUrls = Array.isArray(post.media_urls) ? post.media_urls : [];
                let mediaTypes = Array.isArray(post.media_types) ? post.media_types : [];

                if (mediaUrls.length === 0 && post.media_url && post.media_type === 'image') {
                    mediaUrls = [post.media_url];
                    mediaTypes = ['image'];
                }

                if (mediaUrls.length > 0 && mediaTypes.length === 0) {
                    mediaTypes = mediaUrls.map(() => 'image');
                }

                let imageUrls = mediaUrls.filter((url, i) => mediaTypes[i] === 'image');

                if (imageUrls.length === 0 && post.media_type === 'image' && post.media_url) {
                    imageUrls = [post.media_url];
                }

                const hasMultipleImages = imageUrls.length > 1;

                if (hasMultipleImages) {
                    postType = 'photo';
                    postTypeLabel = imageUrls.length + ' Fotos';
                    postTypeIcon = 'fa-images';

                    mediaHtml = `
                        <div class="post-media">
                            <div class="media-carousel" data-post-id="${post.id}" data-current="0">
                                <div class="carousel-track" id="carousel-track-${post.id}">
                                    ${imageUrls.map((url, i) => `
                                        <div class="carousel-slide">
                                            <img src="${url}" alt="Foto ${i+1}" loading="lazy" onclick="openPostMediaViewer('${url}', '${post.id}', ${i})">
                                        </div>
                                    `).join('')}
                                </div>
                                <button class="carousel-nav prev" onclick="carouselNav('${post.id}', -1, event)">
                                    <i class="fas fa-chevron-left"></i>
                                </button>
                                <button class="carousel-nav next" onclick="carouselNav('${post.id}', 1, event)">
                                    <i class="fas fa-chevron-right"></i>
                                </button>
                                <div class="carousel-counter">
                                    <i class="fas fa-images"></i> 1/${imageUrls.length}
                                </div>
                                <div class="carousel-dots" id="carousel-dots-${post.id}">
                                    ${imageUrls.map((_, i) => `<div class="c-dot ${i===0?'active':''}" onclick="carouselGoTo('${post.id}', ${i}, event)"></div>`).join('')}
                                </div>
                            </div>
                        </div>
                    `;
                } else if (post.audio_url && post.media_url) {
                    mediaHtml = `
                        <div class="post-media">
                            <div class="audio-img-overlay">
                                <img src="${post.media_url}" alt="Imagem" loading="lazy" onclick="openPostMediaViewer('${post.media_url}', '${post.id}', 0)" />
                                <div class="audio-bg-avatar">
                                    ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` : `<div class="fallback" style="background:${avatarColor};">${initial}</div>`}
                                </div>
                                <div class="audio-disc-badge">
                                    <i class="fas fa-music"></i>
                                </div>
                                <div class="audio-overlay-controls">
                                    <div class="audio-controls" data-audio="${post.audio_url}" data-duration="${post.audio_duration || 0}">
                                        <button class="play-btn"><i class="fas fa-play"></i></button>
                                        <div class="a-progress"><div class="a-fill"></div></div>
                                        <span class="a-time">0:00 / ${audioDur}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    `;
                } else if (post.media_url) {
                    if (post.media_type === 'image') {
                        mediaHtml = '<div class="post-media"><img src="' + post.media_url + '" alt="Imagem" loading="lazy" onclick="openPostMediaViewer(\'' + post.media_url + '\', \'' + post.id + '\', 0)"></div>';
                    } else if (post.media_type === 'video') {
                        mediaHtml = `
                            <div class="post-media">
                                <div class="video-wrapper" data-postid="${post.id}" onclick="openReels('${post.id}')">
                                    <video src="${post.media_url}#t=0.1" preload="metadata" muted playsinline loop></video>
                                    <div class="play-overlay">
                                        <div class="play-btn-large"><i class="fas fa-play"></i></div>
                                    </div>
                                    <div class="video-mute-badge" onclick="toggleFeedVideoMute(this, event)">
                                        <i class="fas fa-volume-mute"></i>
                                    </div>
                                </div>
                            </div>
                        `;
                    } else if (post.media_type === 'audio') {
                        mediaHtml = `
                            <div class="post-media">
                                <div class="audio-player-wrap" data-audio="${post.media_url}" data-duration="${post.audio_duration || 0}">
                                    ${avatarUrl ? `<div class="audio-bg-image" style="background-image:url('${avatarUrl}');"></div>` : ''}
                                    <div class="disc"><div class="disc-icon"><i class="fas fa-music"></i></div></div>
                                    <div class="audio-controls">
                                        <button class="play-btn"><i class="fas fa-play"></i></button>
                                        <div class="a-progress"><div class="a-fill"></div></div>
                                        <span class="a-time">0:00 / ${audioDur}</span>
                                    </div>
                                </div>
                            </div>
                        `;
                    }
                }

                // Botão de like simples
                const reactionBtnHtml = `
                    <button class="action-btn like-btn ${isLiked ? 'liked' : ''}" data-post-id="${post.id}">
                        <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i>
                        <span class="count-badge" id="like-count-${post.id}">${likeCount}</span>
                    </button>
                `;

                return `
                    <div class="post-card" data-post-id="${post.id}" data-views-registered="0">
                        <div class="post-header">
                            <div class="avatar ${avatarClass}" onclick="${avatarClick}">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` : `<div class="fallback" style="background:${avatarColor};">${initial}</div>`}
                            </div>
                            <div class="user-info">
                                <div class="name" onclick="openUserCard('${profile.id}')">
                                    ${escapeHtml(profile.full_name || 'Usuário')}
                                    ${getVerifiedBadgeHtml(profile)}
                                </div>
                                <div class="subline">
                                    <span onclick="openUserCard('${profile.id}')">@${profile.username || 'usuario'}</span>
                                    <span class="dot"></span>
                                    <span>${timeAgo}</span>
                                </div>
                            </div>
                            <div class="post-type-badge ${postType}">
                                <i class="fas ${postTypeIcon}"></i> ${postTypeLabel}
                            </div>
                        </div>
                        ${post.content ? `<div class="post-content-wrapper"><div class="post-text">${escapeHtml(post.content)}</div></div>` : ''}
                        ${mediaHtml}
                        <div class="post-actions">
                            ${reactionBtnHtml}
                            <button class="action-btn" onclick="goToPost('${post.id}')">
                                <i class="far fa-comment"></i>
                                <span class="count-badge" id="comment-count-${post.id}">${commentCount}</span>
                            </button>
                            <button class="action-btn" onclick="sharePost('${post.id}')">
                                <i class="fas fa-share-alt"></i>
                            </button>
                            <div class="spacer"></div>
                            
                            <button class="action-btn save-btn" aria-label="Salvar">
                                <i class="far fa-bookmark"></i>
                            </button>
                        </div>
                    </div>
                `;
            }

            // ============================================================
            // CARROSSEL
            // ============================================================
            window.carouselNav = function(postId, direction, event) {
                event.stopPropagation();
                const carousel = document.querySelector(`.media-carousel[data-post-id="${postId}"]`);
                if (!carousel) return;
                const track = carousel.querySelector('.carousel-track');
                const total = track.children.length;
                let current = parseInt(carousel.dataset.current) || 0;
                current += direction;
                if (current < 0) current = 0;
                if (current >= total) current = total - 1;
                carouselGoTo(postId, current, event);
            };

            window.carouselGoTo = function(postId, index, event) {
                if (event) event.stopPropagation();
                const carousel = document.querySelector(`.media-carousel[data-post-id="${postId}"]`);
                if (!carousel) return;
                const track = carousel.querySelector('.carousel-track');
                const dots = carousel.querySelector('.carousel-dots');
                const counter = carousel.querySelector('.carousel-counter');
                const total = track.children.length;

                track.style.transform = `translateX(-${index * 100}%)`;
                carousel.dataset.current = index;

                dots.querySelectorAll('.c-dot').forEach((d, i) => d.classList.toggle('active', i === index));

                counter.innerHTML = `<i class="fas fa-images"></i> ${index + 1}/${total}`;
            };

            function setupCarouselSwipes() {
                document.querySelectorAll('.media-carousel').forEach(carousel => {
                    if (carousel.dataset.swipeBound) return;
                    carousel.dataset.swipeBound = '1';

                    let startX = 0,
                        startY = 0,
                        isDragging = false,
                        isHorizontal = null;
                    const postId = carousel.dataset.postId;

                    carousel.addEventListener('touchstart', (e) => {
                        startX = e.touches[0].clientX;
                        startY = e.touches[0].clientY;
                        isDragging = true;
                        isHorizontal = null;
                    }, {
                        passive: true
                    });

                    carousel.addEventListener('touchmove', (e) => {
                        if (!isDragging) return;
                        const dx = e.touches[0].clientX - startX;
                        const dy = e.touches[0].clientY - startY;

                        if (isHorizontal === null) {
                            isHorizontal = Math.abs(dx) > Math.abs(dy);
                        }

                        if (isHorizontal) e.preventDefault();
                    }, {
                        passive: false
                    });

                    carousel.addEventListener('touchend', (e) => {
                        if (!isDragging) return;
                        isDragging = false;

                        const dx = e.changedTouches[0].clientX - startX;

                        if (isHorizontal && Math.abs(dx) > 50) {
                            const current = parseInt(carousel.dataset.current) || 0;
                            if (dx < 0) carouselGoTo(postId, current + 1);
                            else carouselGoTo(postId, current - 1);
                        }
                    }, {
                        passive: true
                    });
                });
            }

            // ============================================================
            // PLAYER DE ÁUDIO
            // ============================================================
            function pauseAllAudioPlayers(except) {
                activeAudioPlayers.forEach(player => {
                    if (player !== except && player.audio && !player.audio.paused) {
                        try {
                            player.audio.pause();
                            player.audio.currentTime = 0;
                        } catch (e) {}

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
                const {
                    audioUrl,
                    playBtn,
                    progress,
                    fill,
                    timeDisplay,
                    disc,
                    discBadge,
                    declaredDuration
                } = config;

                if (!audioUrl) return;

                const audio = new Audio();
                audio.preload = 'metadata';
                audio.src = audioUrl;

                const player = {
                    audio,
                    playBtn,
                    fill,
                    timeDisplay,
                    disc,
                    discBadge,
                    progress,
                    safeDuration: declaredDuration || 0
                };

                activeAudioPlayers.add(player);

                audio.addEventListener('loadedmetadata', () => {
                    if (isFinite(audio.duration) && audio.duration > 0) {
                        player.safeDuration = audio.duration;
                        if (timeDisplay) timeDisplay.textContent = '0:00 / ' + formatDuration(audio.duration);
                    }
                });

                audio.addEventListener('timeupdate', () => {
                    const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : player.safeDuration;
                    if (!dur || !isFinite(dur) || dur <= 0) return;

                    const pct = (audio.currentTime / dur) * 100;
                    if (isFinite(pct)) fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
                    if (timeDisplay) timeDisplay.textContent = formatDuration(audio.currentTime) + ' / ' + formatDuration(dur);
                });

                audio.addEventListener('ended', () => {
                    playBtn.innerHTML = '<i class="fas fa-play"></i>';
                    if (disc) disc.classList.remove('spinning');
                    if (discBadge) discBadge.classList.remove('spinning');
                    fill.style.width = '0%';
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
                        audio.play().catch(() => {});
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

            // ============================================================
            // LIKE (SIMPLES)
            // ============================================================
            // ============================================================
            // LIKE (SIMPLES)
            // ============================================================
            window.toggleLike = async function(postId) {
                if (!currentUser) return;
                
                const btn = document.querySelector('.like-btn[data-post-id="' + postId + '"]');
                const countSpan = document.getElementById('like-count-' + postId);
                let count = parseInt(countSpan ? countSpan.textContent : '0') || 0;
                
                try {
                    if (userLikes.has(postId)) {
                        // --- DESCURTIR ---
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
                            btn.innerHTML = '<i class="far fa-heart"></i><span class="count-badge" id="like-count-' + postId + '">' + Math.max(0, count - 1) + '</span>';
                        }
                        
                        const post = posts.find(p => p.id === postId);
                        if (post) post.likes_count = Math.max(0, count - 1);
                    } else {
                        // --- CURTIR ---
                        await supabase.from('likes').insert({
                            post_id: postId,
                            user_id: currentUser.id
                        });
                        
                        userLikes.add(postId);
                        
                        if (btn) {
                            btn.classList.add('liked');
                            btn.innerHTML = '<i class="fas fa-heart"></i><span class="count-badge" id="like-count-' + postId + '">' + (count + 1) + '</span>';
                        }
                        
                        const post = posts.find(p => p.id === postId);
                        if (post) post.likes_count = count + 1;
                        
                        if (post && post.user_id !== currentUser.id) {
                            // Insere na tabela de notificações do app (para o sino)
                            await supabase.from('notifications').insert({
                                user_id: post.user_id,
                                sender_id: currentUser.id,
                                type: 'like',
                                reference_id: postId,
                                content: null,
                                read: false,
                                created_at: new Date().toISOString()
                            });
                            
                            // 🔔 DISPARA O PUSH PARA O TELEMÓVEL
                            window.ZonneNotif.curtir(post.user_id, currentProfile, post);
                            
                            await updateAllBadges();
                        }
                    }
                } catch (e) {
                    console.error('Erro ao curtir:', e);
                }
            };
            // ============================================================
            // POSTS EVENTS
            // ============================================================
            function attachPostEvents() {
                // Likes simples
                document.querySelectorAll('.like-btn').forEach(btn => {
                    btn.onclick = (e) => {
                        e.stopPropagation();
                        toggleLike(btn.dataset.postId);
                    };
                });

                document.querySelectorAll('.audio-player-wrap').forEach(wrap => {
                    const declaredDuration = parseFloat(wrap.dataset.duration) || 0;
                    setupAudioPlayer({
                        audioUrl: wrap.dataset.audio,
                        playBtn: wrap.querySelector('.play-btn'),
                        progress: wrap.querySelector('.a-progress'),
                        fill: wrap.querySelector('.a-fill'),
                        timeDisplay: wrap.querySelector('.a-time'),
                        disc: wrap.querySelector('.disc'),
                        discBadge: null,
                        declaredDuration
                    });
                });

                document.querySelectorAll('.audio-img-overlay .audio-controls').forEach(ctrl => {
                    const declaredDuration = parseFloat(ctrl.dataset.duration) || 0;
                    setupAudioPlayer({
                        audioUrl: ctrl.dataset.audio,
                        playBtn: ctrl.querySelector('.play-btn'),
                        progress: ctrl.querySelector('.a-progress'),
                        fill: ctrl.querySelector('.a-fill'),
                        timeDisplay: ctrl.querySelector('.a-time'),
                        disc: null,
                        discBadge: ctrl.closest('.audio-img-overlay')?.querySelector('.audio-disc-badge'),
                        declaredDuration
                    });
                });

                setupVideoAutoplayObservers();
                setupCarouselSwipes();
            }

            function setupVideoAutoplayObservers() {
                document.querySelectorAll('.post-card .video-wrapper').forEach(wrapper => {
                    const video = wrapper.querySelector('video');
                    if (!video) return;
                    if (videoObservers.has(video)) return;

                    video.muted = true;
                    videoMuteState.set(video, true);
                    wrapper.classList.remove('playing');

                    const observer = new IntersectionObserver((entries) => {
                        entries.forEach(entry => {
                            if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
                                try {
                                    video.play().catch(() => {});
                                } catch (e) {}
                                wrapper.classList.add('playing');
                            } else {
                                try {
                                    video.pause();
                                    video.currentTime = 0;
                                } catch (e) {}
                                wrapper.classList.remove('playing');
                            }
                        });
                    }, {
                        threshold: [0, 0.6, 0.9]
                    });

                    observer.observe(wrapper);
                    videoObservers.set(video, observer);
                });
            }

            window.toggleFeedVideoMute = function(badge, event) {
                event.stopPropagation();
                const wrapper = badge.closest('.video-wrapper');
                if (!wrapper) return;
                const video = wrapper.querySelector('video');
                if (!video) return;

                const isMuted = videoMuteState.get(video) !== false;
                video.muted = !isMuted;
                videoMuteState.set(video, video.muted);

                const icon = badge.querySelector('i');
                if (icon) icon.className = video.muted ? 'fas fa-volume-mute' : 'fas fa-volume-up';
            };

            function setupMediaObserver() {
                const observer = new IntersectionObserver((entries) => {
                    entries.forEach(entry => {
                        const card = entry.target.closest('.post-card');
                        if (!card) return;

                        if (!entry.isIntersecting) {
                            card.querySelectorAll('.audio-player-wrap, .audio-img-overlay .audio-controls').forEach(el => {
                                const playBtn = el.querySelector('.play-btn');

                                activeAudioPlayers.forEach(p => {
                                    if (p.playBtn === playBtn && p.audio && !p.audio.paused) {
                                        p.audio.pause();
                                        p.audio.currentTime = 0;
                                        playBtn.innerHTML = '<i class="fas fa-play"></i>';
                                        if (p.disc) p.disc.classList.remove('spinning');
                                        if (p.discBadge) p.discBadge.classList.remove('spinning');
                                        if (p.fill) p.fill.style.width = '0%';
                                    }
                                });
                            });
                        }
                    });
                }, {
                    threshold: 0.3
                });

                document.querySelectorAll('.post-card').forEach(card => observer.observe(card));
            }

            // ============================================================
            // REELS
            // ============================================================
            window.openReels = function(postId) {
                let videoPosts = posts.filter(p => p.media_type === 'video');
                videoPosts = shuffleArray(videoPosts);

                const index = videoPosts.findIndex(p => p.id === postId);

                if (index > 0) {
                    const clicked = videoPosts.splice(index, 1)[0];
                    videoPosts.unshift(clicked);
                }

                reelsPosts = videoPosts;
                currentReelsIndex = 0;

                renderReels();
                document.getElementById('reelsOverlay').classList.add('active');
                pushPage('reels');
            };

            function renderReels() {
                reelsWrapper.innerHTML = '';

                reelsPosts.forEach((post, idx) => {
                    const slide = document.createElement('div');
                    slide.className = 'reels-slide';
                    slide.dataset.index = idx;
                    slide.style.transform = 'translateY(' + (idx * 100) + '%)';
                    slide.innerHTML = createReelsSlide(post);
                    reelsWrapper.appendChild(slide);
                });

                updateReelsPosition();
                setupReelsSwipe();
                attachReelsEvents();
            }

            function createReelsSlide(post) {
                const profile = post.profiles || {};
                const avatarUrl = profile.avatar_url;
                const avatarColor = profile.avatar_color || '#6c63ff';
                const initial = (profile.full_name || 'U')[0].toUpperCase();
                const isLiked = userLikes.has(post.id);
                const likeCount = post.likes_count || 0;
                const commentCount = post.comments_count || 0;

                return `
                    <div class="reels-video-container">
                        <video src="${post.media_url}" playsinline preload="metadata"></video>
                    </div>
                    <button class="reels-close-top" onclick="closeReels()">&times;</button>
                    <div class="reels-bottom">
                        <div class="reels-user">
                            <div class="reels-avatar">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` : `<div class="fallback" style="background:${avatarColor};">${initial}</div>`}
                            </div>
                            <span class="reels-name">${profile.full_name || 'Usuário'}</span>
                        </div>
                        <div class="reels-caption">${escapeHtml(post.content || '')}</div>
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
                        <button onclick="sharePost('${post.id}')">
                            <i class="fas fa-share-alt"></i>
                        </button>
                    </div>
                `;
            }

            function updateReelsPosition() {
                const slides = reelsWrapper.querySelectorAll('.reels-slide');

                slides.forEach((slide, idx) => {
                    slide.style.transform = 'translateY(' + ((idx - currentReelsIndex) * 100) + '%)';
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
                const wrapper = reelsWrapper;
                let startY = 0,
                    isDragging = false;

                const handleStart = (y) => {
                    startY = y;
                    isDragging = true;
                };

                const handleMove = (y) => {
                    if (!isDragging) return;

                    const deltaY = y - startY;
                    const clamped = Math.max(-150, Math.min(150, deltaY));

                    wrapper.querySelectorAll('.reels-slide').forEach(slide => {
                        const idx = parseInt(slide.dataset.index);
                        slide.style.transition = 'none';
                        slide.style.transform = 'translateY(' + ((idx - currentReelsIndex) * 100 + (clamped / window.innerHeight) * 100) + '%)';
                    });
                };

                const handleEnd = (y) => {
                    if (!isDragging) return;
                    isDragging = false;

                    const deltaY = y - startY;
                    const threshold = window.innerHeight * 0.2;

                    if (Math.abs(deltaY) > threshold) {
                        if (deltaY < 0 && currentReelsIndex < reelsPosts.length - 1) currentReelsIndex++;
                        else if (deltaY > 0 && currentReelsIndex > 0) currentReelsIndex--;
                    }

                    wrapper.querySelectorAll('.reels-slide').forEach(slide => {
                        slide.style.transition = 'transform 0.4s cubic-bezier(0.25, 0.46, 0.45, 0.94)';
                    });

                    updateReelsPosition();
                };

                wrapper.addEventListener('touchstart', (e) => handleStart(e.touches[0].clientY), {
                    passive: true
                });
                wrapper.addEventListener('touchmove', (e) => handleMove(e.touches[0].clientY), {
                    passive: true
                });
                wrapper.addEventListener('touchend', (e) => handleEnd(e.changedTouches[0].clientY), {
                    passive: true
                });

                let mouseDown = false;
                wrapper.addEventListener('mousedown', (e) => {
                    mouseDown = true;
                    handleStart(e.clientY);
                });
                wrapper.addEventListener('mousemove', (e) => {
                    if (mouseDown) handleMove(e.clientY);
                });
                wrapper.addEventListener('mouseup', (e) => {
                    if (mouseDown) {
                        mouseDown = false;
                        handleEnd(e.clientY);
                    }
                });
                wrapper.addEventListener('mouseleave', () => {
                    if (mouseDown) {
                        mouseDown = false;
                        handleEnd(0);
                    }
                });
            }

            function attachReelsEvents() {
                document.querySelectorAll('.reels-like-btn').forEach(btn => {
                    btn.onclick = async function(e) {
                        e.stopPropagation();
                        const postId = this.dataset.postid;

                        await toggleLike(postId);

                        const post = posts.find(p => p.id === postId);
                        if (post) {
                            const isLiked = userLikes.has(postId);
                            this.classList.toggle('liked', isLiked);
                            this.querySelector('i').className = isLiked ? 'fas fa-heart' : 'far fa-heart';
                            this.querySelector('.reels-count').textContent = post.likes_count || 0;
                        }
                    };
                });

                document.querySelectorAll('.reels-comment-toggle').forEach(btn => {
                    btn.onclick = function(e) {
                        e.stopPropagation();
                        goToPost(this.dataset.postid);
                    };
                });
            }

            window.closeReels = function() {
                document.getElementById('reelsOverlay').classList.remove('active');
                document.querySelectorAll('#reelsWrapper video').forEach(v => v.pause());
                reelsPosts = [];
                currentReelsIndex = 0;
                reelsWrapper.innerHTML = '';
                if (pageHistory[pageHistory.length - 1] === 'reels') pageHistory.pop();
            };

            window.sharePost = function(postId) {
                const url = window.location.origin + '/post.html?id=' + postId;

                if (navigator.share) {
                    navigator.share({
                        title: 'Zonne',
                        text: 'Veja esta publicação!',
                        url
                    }).catch(() => {});
                } else {
                    navigator.clipboard.writeText(url).then(() => alert('Link copiado!')).catch(() => alert('Compartilhe: ' + url));
                }
            };

            // ============================================================
            // EXPLORE
            // ============================================================
            async function loadExplore() {
                const content = document.getElementById('exploreContent');
                content.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner"></i></div>';

                const {
                    data,
                    error
                } = await supabase
                    .from('posts')
                    .select(`
                            *,
                            profiles:user_id (*)
                        `)
                    .neq('user_id', currentUser.id)
                    .not('media_url', 'is', null)
                    .order('created_at', {
                        ascending: false
                    })
                    .limit(30);

                if (error) {
                    content.innerHTML = '<div class="empty-state"><i class="fas fa-exclamation-circle"></i><h3>Erro</h3></div>';
                    return;
                }

                explorePosts = data || [];

                if (explorePosts.length === 0) {
                    content.innerHTML = '<div class="empty-state"><i class="fas fa-compass"></i><h3>Nada por aqui</h3></div>';
                    return;
                }

                const postIds = explorePosts.map(p => p.id);
                const {
                    data: allLikes
                } = await supabase.from('likes').select('post_id').in('post_id', postIds);

                const likesCountMap = {};
                if (allLikes) allLikes.forEach(l => {
                    likesCountMap[l.post_id] = (likesCountMap[l.post_id] || 0) + 1;
                });

                explorePosts.forEach(p => {
                    p.likes_count = likesCountMap[p.id] || 0;
                });

                for (let i = explorePosts.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [explorePosts[i], explorePosts[j]] = [explorePosts[j], explorePosts[i]];
                }

                content.innerHTML = `
                    <div class="explore-grid">
                        ${explorePosts.map(post => {
                            const mediaUrl = post.media_url;
                            const isVideo = post.media_type === 'video';
                            const likes = post.likes_count || 0;
                            const comments = post.comments_count || 0;
                            return `
                                <div class="explore-item" onclick="goToPost('${post.id}')">
                                    ${isVideo ?
                                        `<video src="${mediaUrl}#t=0.1" muted preload="metadata" playsinline></video>
                                         <div class="explore-video-badge"><i class="fas fa-play"></i> Vídeo</div>` :
                                        `<img src="${mediaUrl}" alt="Post" loading="lazy">`
                                    }
                                    <div class="explore-overlay">
                                        <span><i class="fas fa-heart"></i> ${likes}</span>
                                        <span><i class="fas fa-comment"></i> ${comments}</span>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            // ============================================================
            // USER CARD
            // ============================================================
            window.openUserCard = async function(userId) {
                const overlay = document.getElementById('userCardOverlay');
                const content = document.getElementById('userCardContent');
                overlay.classList.add('active');
                content.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-secondary);"><i class="fas fa-spinner fa-spin"></i></div>';

                const {
                    data: profile,
                    error
                } = await supabase.from('profiles').select('*').eq('id', userId).single();

                if (error || !profile) {
                    content.innerHTML = '<div style="text-align:center;padding:20px;">Perfil não encontrado</div>';
                    return;
                }

                const isOwn = userId === currentUser.id;
                let isFollowing = false;

                if (!isOwn) {
                    const {
                        data: followData
                    } = await supabase.from('friends').select('id').eq('user_id', currentUser.id).eq('friend_id', userId).maybeSingle();
                    isFollowing = !!followData;
                }

                const avatarUrl = profile.avatar_url;
                const color = profile.avatar_color || '#6c63ff';
                const initial = (profile.full_name || 'U')[0].toUpperCase();

                content.innerHTML = `
                    <button class="close-card" onclick="closeUserCard()">&times;</button>
                    <div class="avatar-large">
                        ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar">` : `<div class="fallback" style="background:${color};">${initial}</div>`}
                    </div>
                    <div class="name user-card-name">${escapeHtml(profile.full_name || 'Usuário')} ${getVerifiedBadgeHtml(profile)}</div>
                    <div class="username">@${escapeHtml(profile.username || 'usuario')}</div>
                    ${profile.bio ? `<div class="bio">${escapeHtml(profile.bio)}</div>` : ''}
                    <div class="stats">
                        <div class="stat"><div class="number" id="followersCount">${profile.followers_count || 0}</div><div class="label">Seguidores</div></div>
                        <div class="stat"><div class="number" id="followingCount">${profile.following_count || 0}</div><div class="label">Seguindo</div></div>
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
                        // Deixar de seguir
                        await supabase.from('friends').delete().eq('user_id', currentUser.id).eq('friend_id', userId);
                        btn.classList.remove('following');
                        btn.innerHTML = '<i class="fas fa-plus"></i> Seguir';
                    } else {
                        // Seguir
                        await supabase.from('friends').insert({
                            user_id: currentUser.id,
                            friend_id: userId
                        });
                        btn.classList.add('following');
                        btn.innerHTML = '<i class="fas fa-check"></i> Seguindo';
                        
                        await supabase.from('notifications').insert({
                            user_id: userId,
                            sender_id: currentUser.id,
                            type: 'follow',
                            reference_id: null,
                            content: null,
                            read: false,
                            created_at: new Date().toISOString()
                        });
                        
                        // 🔔 DISPARA O PUSH DE SEGUIDOR
                        window.ZonneNotif.seguir(userId, currentProfile);
                        
                        await updateAllBadges();
                    }
                    
                    const followersSpan = document.getElementById('followersCount');
                    if (followersSpan) {
                        let current = parseInt(followersSpan.textContent) || 0;
                        followersSpan.textContent = isFollowing ? Math.max(0, current - 1) : current + 1;
                    }
                } catch (e) {
                    console.error(e);
                }
            };
            // ============================================================
            // STORIES
            // ============================================================
            async function loadStories() {
                const {
                    data,
                    error
                } = await supabase
                    .from('stories')
                    .select(`*, profiles:user_id (id, full_name, username, avatar_url, avatar_color)`)
                    .order('created_at', {
                        ascending: false
                    });

                if (error) {
                    console.error(error);
                    return;
                }

                const now = Date.now();
                const validStories = data.filter(s => (now - new Date(s.created_at).getTime()) < 24 * 60 * 60 * 1000);

                stories = validStories || [];
                usersWithActiveStory = new Set(stories.map(s => s.user_id));

                renderStories();
            }

            function renderStories() {
                const addStory = storiesRow.querySelector('.add-story');
                storiesRow.innerHTML = '';
                storiesRow.appendChild(addStory);

                const seenUsers = new Set();

                stories.forEach(story => {
                    const profile = story.profiles || {};
                    if (seenUsers.has(profile.id)) return;
                    seenUsers.add(profile.id);

                    const avatarUrl = profile.avatar_url;
                    const color = profile.avatar_color || '#6c63ff';
                    const initial = (profile.full_name || 'U')[0].toUpperCase();
                    const name = profile.full_name || 'Usuário';

                    const div = document.createElement('div');
                    div.className = 'story-item';
                    div.onclick = () => openStoryFullscreen(profile.id);

                    let previewContent = '';

                    if (story.media_url && story.media_type === 'image') {
                        previewContent = '<img src="' + story.media_url + '" alt="Story">';
                    } else if (story.media_url && story.media_type === 'video') {
                        previewContent = '<video src="' + story.media_url + '#t=0.1" muted preload="metadata" style="width:100%;height:100%;object-fit:cover;"></video>';
                    } else if (story.content) {
                        previewContent = '<div class="story-text-preview">' + escapeHtml(story.content) + '</div>';
                    }

                    div.innerHTML = `
                        <div class="story-circle">
                            <div class="inner">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="Avatar" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;z-index:0;">` : 
                                `<div class="fallback" style="background:${color};position:absolute;top:0;left:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;z-index:0;">${initial}</div>`}
                                <div style="position:relative;z-index:1;width:100%;height:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:50%;">
                                    ${previewContent}
                                </div>
                            </div>
                        </div>
                        <div class="story-name">${name}</div>
                    `;

                    storiesRow.appendChild(div);
                });
            }

            window.openStoryFullscreen = function(userId) {
                userStories = stories.filter(s => s.user_id === userId);
                if (userStories.length === 0) return;

                currentStoryIndex = 0;
                markStoryAsSeen(userId);

                document.getElementById('storyFullscreen').classList.add('active');
                showStoryFullscreen(currentStoryIndex);
                pushPage('story');
            };

            function showStoryFullscreen(index) {
                const story = userStories[index];
                if (!story) return;

                const profile = story.profiles || {};
                const body = document.getElementById('storyBody');
                const avatar = document.getElementById('storyAvatar');
                const name = document.getElementById('storyName');
                const time = document.getElementById('storyTime');
                const progress = document.getElementById('storyProgress');
                const deleteBtn = document.getElementById('storyDeleteBtn');

                deleteBtn.style.display = story.user_id === currentUser.id ? 'inline-block' : 'none';

                if (profile.avatar_url) {
                    avatar.innerHTML = '<img src="' + profile.avatar_url + '" alt="Avatar">';
                } else {
                    const color = profile.avatar_color || '#6c63ff';
                    const initial = (profile.full_name || 'U')[0].toUpperCase();
                    avatar.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }

                name.textContent = profile.full_name || 'Usuário';
                time.textContent = getTimeAgo(story.created_at);

                let contentHtml = '',
                    captionHtml = '',
                    autoAdvance = true;

                if (story.media_url && story.media_type === 'image') {
                    contentHtml = '<img src="' + story.media_url + '" alt="Story">';
                    if (story.content) captionHtml = '<div class="story-caption">' + escapeHtml(story.content) + '</div>';
                } else if (story.media_url && story.media_type === 'video') {
                    contentHtml = '<video id="storyVideo" src="' + story.media_url + '" autoplay muted playsinline></video>';
                    autoAdvance = false;
                    if (story.content) captionHtml = '<div class="story-caption">' + escapeHtml(story.content) + '</div>';
                } else if (story.content) {
                    const bgColor = story.background_color || '#1a1a2e';
                    const emoji = story.emoji || '🌙';
                    const bgStyle = bgColor.startsWith('linear-gradient') ? 'background: ' + bgColor + ';' : 'background: ' + bgColor + ';';

                    let emojiGrid = '';
                    for (let i = 0; i < 42; i++) emojiGrid += '<span>' + emoji + '</span>';

                    contentHtml = `
                        <div class="story-text-container" style="${bgStyle}">
                            <div class="emoji-bg">${emojiGrid}</div>
                            <div class="story-text-content">${escapeHtml(story.content)}</div>
                        </div>
                    `;
                } else {
                    contentHtml = '<div class="story-text-container" style="background:#1a1a2e;"><div class="story-text-content">📖</div></div>';
                }

                body.innerHTML = contentHtml + captionHtml;

                progress.innerHTML = userStories.map((_, i) => `
                    <div class="p-bar">
                        <div class="p-fill" style="width: ${i < index ? '100%' : i === index ? '0%' : '0%'};"></div>
                    </div>
                `).join('');

                if (storyInterval) clearInterval(storyInterval);

                const fills = progress.querySelectorAll('.p-fill');

                if (fills[index]) {
                    fills[index].style.transition = 'none';
                    fills[index].style.width = '0%';
                    requestAnimationFrame(() => {
                        fills[index].style.transition = 'width 0.1s linear';
                    });
                }

                if (autoAdvance) {
                    storyInterval = setInterval(() => {
                        if (currentStoryIndex < userStories.length - 1) {
                            currentStoryIndex++;
                            showStoryFullscreen(currentStoryIndex);
                        } else {
                            closeStoryFullscreen();
                        }
                    }, 5000);

                    let elapsed = 0;
                    const interval = setInterval(() => {
                        elapsed += 100;
                        const pct = Math.min(100, (elapsed / 5000) * 100);
                        if (fills[index]) fills[index].style.width = pct + '%';
                        if (elapsed >= 5000) clearInterval(interval);
                    }, 100);

                    window._storyProgressInterval = interval;
                } else {
                    const video = document.getElementById('storyVideo');

                    if (video) {
                        video.addEventListener('ended', () => {
                            if (currentStoryIndex < userStories.length - 1) {
                                currentStoryIndex++;
                                showStoryFullscreen(currentStoryIndex);
                            } else {
                                closeStoryFullscreen();
                            }
                        });

                        const updateProgress = () => {
                            if (video && !video.paused && !video.ended) {
                                const pct = (video.currentTime / video.duration) * 100;
                                if (fills[index]) fills[index].style.width = pct + '%';
                                requestAnimationFrame(updateProgress);
                            }
                        };

                        video.addEventListener('play', updateProgress);
                    }
                }
            }

            window.nextStory = function() {
                if (currentStoryIndex < userStories.length - 1) {
                    currentStoryIndex++;
                    showStoryFullscreen(currentStoryIndex);
                }
            };

            window.prevStory = function() {
                if (currentStoryIndex > 0) {
                    currentStoryIndex--;
                    showStoryFullscreen(currentStoryIndex);
                }
            };

            window.closeStoryFullscreen = function() {
                document.getElementById('storyFullscreen').classList.remove('active');
                if (storyInterval) clearInterval(storyInterval);
                if (window._storyProgressInterval) clearInterval(window._storyProgressInterval);

                const video = document.getElementById('storyVideo');
                if (video) video.pause();

                if (pageHistory[pageHistory.length - 1] === 'story') pageHistory.pop();
            };

            window.deleteCurrentStory = async function() {
                const story = userStories[currentStoryIndex];
                if (!story || story.user_id !== currentUser.id) return;
                if (!confirm('Tem certeza que deseja apagar este story?')) return;

                try {
                    const {
                        error
                    } = await supabase.from('stories').delete().eq('id', story.id);
                    if (error) throw error;

                    userStories.splice(currentStoryIndex, 1);

                    if (userStories.length === 0) {
                        closeStoryFullscreen();
                        await loadStories();
                    } else {
                        if (currentStoryIndex >= userStories.length) {
                            currentStoryIndex = userStories.length - 1;
                        }
                        showStoryFullscreen(currentStoryIndex);
                    }

                    await loadStories();
                } catch (e) {
                    alert('Erro ao apagar story: ' + e.message);
                }
            };

            // ============================================================
            // CRIAR STORY
            // ============================================================
            window.openStoryCreateOptions = function() {
                document.getElementById('storyCreateOverlay').classList.add('active');
                document.getElementById('storyPhotoInput').value = '';
                document.getElementById('storyVideoInput').value = '';
                updateStoryComposerPreview();
            };

            window.closeStoryCreateOptions = function() {
                document.getElementById('storyCreateOverlay').classList.remove('active');
            };

            window.startStoryText = function() {
                closeStoryCreateOptions();
                document.getElementById('storyTextEditor').classList.add('active');
                document.getElementById('storyTextContent').value = '';
                selectedStoryEmoji = '🌙';

                document.querySelectorAll('#storyEmojiGrid .emoji-opt').forEach(el => el.classList.toggle('active', el.dataset.emoji === '🌙'));
                document.querySelectorAll('#storyTextColors .color-opt').forEach(el => el.classList.toggle('active', el.dataset.color === '#1a1a2e'));

                if (!document.getElementById('storyTextColors').dataset.bound) {
                    document.getElementById('storyTextColors').dataset.bound = '1';

                    document.querySelectorAll('#storyTextColors .color-opt').forEach(el => {
                        el.onclick = function() {
                            document.querySelectorAll('#storyTextColors .color-opt').forEach(x => x.classList.remove('active'));
                            this.classList.add('active');
                            updateStoryPreview();
                        };
                    });
                }

                if (!document.getElementById('storyEmojiGrid').dataset.bound) {
                    document.getElementById('storyEmojiGrid').dataset.bound = '1';

                    document.querySelectorAll('#storyEmojiGrid .emoji-opt').forEach(el => {
                        el.onclick = function() {
                            document.querySelectorAll('#storyEmojiGrid .emoji-opt').forEach(x => x.classList.remove('active'));
                            this.classList.add('active');
                            selectedStoryEmoji = this.dataset.emoji;
                            updateStoryPreview();
                        };
                    });
                }

                updateStoryPreview();
            };

            window.closeStoryTextEditor = function() {
                document.getElementById('storyTextEditor').classList.remove('active');
            };

            window.updateStoryPreview = function() {
                const text = document.getElementById('storyTextContent').value.trim();
                const selectedColorEl = document.querySelector('#storyTextColors .color-opt.active');
                const bgColor = selectedColorEl ? selectedColorEl.dataset.color : '#1a1a2e';
                const previewBox = document.getElementById('storyPreviewBox');
                const previewText = document.getElementById('previewText');
                const placeholder = document.getElementById('previewPlaceholder');
                const emojiBg = document.getElementById('previewEmojiBg');

                previewBox.style.background = bgColor;

                let grid = '';
                for (let i = 0; i < 20; i++) grid += '<span>' + selectedStoryEmoji + '</span>';
                emojiBg.innerHTML = grid;

                if (text) {
                    previewText.textContent = text;
                    previewText.style.display = 'block';
                    placeholder.style.display = 'none';
                } else {
                    previewText.style.display = 'none';
                    placeholder.style.display = 'block';
                }
            };

            window.publishStoryText = async function() {
                const content = document.getElementById('storyTextContent').value.trim();
                if (!content) {
                    alert('Digite algo para o story');
                    return;
                }

                const selectedColor = document.querySelector('#storyTextColors .color-opt.active');
                const bgColor = selectedColor ? selectedColor.dataset.color : '#1a1a2e';

                const btn = document.querySelector('.story-text-editor .btn-publish-story');
                btn.disabled = true;
                btn.textContent = 'Publicando…';

                try {
                    const insertData = {
                        user_id: currentUser.id,
                        content: content,
                        media_url: null,
                        media_type: null,
                        background_color: bgColor
                    };

                    try {
                        insertData.emoji = selectedStoryEmoji;
                        const {
                            error
                        } = await supabase.from('stories').insert(insertData);
                        if (error) throw error;
                    } catch (e) {
                        delete insertData.emoji;
                        const {
                            error
                        } = await supabase.from('stories').insert(insertData);
                        if (error) throw error;
                    }

                    document.getElementById('storyTextContent').value = '';
                    closeStoryCreateOptions();
                    await loadStories();
                } catch (error) {
                    alert('Erro: ' + error.message);
                }

                btn.disabled = false;
                btn.textContent = 'Publicar Story';
            };


            window.updateStoryComposerPreview = function() {
                const field = document.getElementById('storyComposerText');
                const preview = document.getElementById('storyComposerPreview');
                const previewText = document.getElementById('storyComposerPreviewText');
                if (!field || !preview || !previewText) return;
                previewText.textContent = field.value.trim() || 'O teu texto vai aparecer aqui';
                const selected = document.querySelector('#storyComposerColors .story-composer-color.active');
                const emojiChoice = document.querySelector('#storyComposerEmojis .story-composer-emoji.active');
                const emoji = emojiChoice ? emojiChoice.dataset.emoji : '🌙';
                preview.style.background = selected ? selected.dataset.color : 'linear-gradient(135deg,#172554,#4f46e5)';
                const pattern = document.getElementById('storyComposerEmojiPattern');
                if (pattern) { pattern.innerHTML = ''; for (let i=0;i<18;i++) { const item=document.createElement('span'); item.textContent=emoji; pattern.appendChild(item); } }
            };
            document.querySelectorAll('#storyComposerColors .story-composer-color').forEach(option => option.addEventListener('click', function() {
                document.querySelectorAll('#storyComposerColors .story-composer-color').forEach(item=>item.classList.remove('active'));
                this.classList.add('active'); updateStoryComposerPreview();
            }));
            document.querySelectorAll('#storyComposerEmojis .story-composer-emoji').forEach(option => option.addEventListener('click', function() {
                document.querySelectorAll('#storyComposerEmojis .story-composer-emoji').forEach(item=>item.classList.remove('active'));
                this.classList.add('active'); updateStoryComposerPreview();
            }));
            window.setStoryComposerMediaMode = function(hasMedia) {
                const controls=document.getElementById('storyComposerStyleControls');
                const preview=document.getElementById('storyComposerPreview');
                if(controls) controls.style.display=hasMedia?'none':'';
                if(preview) preview.style.display=hasMedia?'none':'flex';
            };

            window.publishStoryFromComposer = async function() {
                const field = document.getElementById('storyComposerText');
                const text = field ? field.value.trim() : '';
                if (storyMediaFile) {
                    await publishStoryMedia();
                    return;
                }
                if (!text) {
                    alert('Escreve algo ou adiciona uma fotografia/vídeo ao story.');
                    return;
                }
                const selected = document.querySelector('#storyComposerColors .story-composer-color.active');
                const bgColor = selected ? selected.dataset.color : 'linear-gradient(135deg,#172554,#4f46e5)';
                const btn = document.querySelector('.story-inline-publish');
                const original = btn.innerHTML;
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> A publicar…';
                try {
                    const emojiChoice = document.querySelector('#storyComposerEmojis .story-composer-emoji.active');
                    const selectedEmoji = emojiChoice ? emojiChoice.dataset.emoji : '🌙';
                    const payload = {user_id: currentUser.id, content: text, media_url: null, media_type: null, background_color: bgColor};
                    const first = await supabase.from('stories').insert({...payload, emoji: selectedEmoji});
                    if (first.error) {
                        const retry = await supabase.from('stories').insert(payload);
                        if (retry.error) throw retry.error;
                    }
                    field.value = '';
                    clearStoryInlineMedia();
                    updateStoryComposerPreview();
                    closeStoryCreateOptions();
                    await loadStories();
                } catch (error) {
                    alert('Erro ao publicar story: ' + (error.message || error));
                } finally {
                    btn.disabled = false;
                    btn.innerHTML = original;
                }
            };

            window.clearStoryInlineMedia = function() {
                if (storyMediaFile && storyMediaFile.previewUrl) URL.revokeObjectURL(storyMediaFile.previewUrl);
                storyMediaFile = null;
                storyMediaType = null;
                document.getElementById('storyMediaPreviewContent').innerHTML = '';
                document.getElementById('storyInlineMedia').style.display = 'none';
                setStoryComposerMediaMode(false);
                document.getElementById('storyPhotoInput').value = '';
                document.getElementById('storyVideoInput').value = '';
            };

            window.handleStoryMediaFile = function(event, type) {
                const file = event.target.files[0];
                if (!file) return;
                clearStoryInlineMedia();
                storyMediaFile = file;
                storyMediaType = type;
                const previewContainer = document.getElementById('storyMediaPreviewContent');
                previewContainer.innerHTML = '';
                const previewUrl = URL.createObjectURL(file);
                storyMediaFile.previewUrl = previewUrl;
                if (type === 'image') {
                    const img = document.createElement('img');
                    img.src = previewUrl;
                    img.alt = 'Pré-visualização do story';
                    previewContainer.appendChild(img);
                } else {
                    const player = document.createElement('div');
                    player.className = 'story-video-player';
                    const video = document.createElement('video');
                    video.src = previewUrl;
                    video.playsInline = true;
                    video.preload = 'metadata';
                    video.controls = false;
                    const controls = document.createElement('div');
                    controls.className = 'story-video-controls';
                    const play = document.createElement('button');
                    play.type = 'button';
                    play.className = 'story-video-play';
                    play.setAttribute('aria-label', 'Reproduzir vídeo');
                    play.innerHTML = '<i class="fas fa-play"></i>';
                    const progress = document.createElement('div');
                    progress.className = 'story-video-progress';
                    const fill = document.createElement('span');
                    progress.appendChild(fill);
                    const time = document.createElement('span');
                    time.className = 'story-video-time';
                    time.textContent = '0:00 / 0:00';
                    controls.append(play, progress, time);
                    player.append(video, controls);
                    previewContainer.appendChild(player);

                    const formatTime = seconds => {
                        if (!Number.isFinite(seconds)) return '0:00';
                        const mins = Math.floor(seconds / 60);
                        const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
                        return mins + ':' + secs;
                    };
                    const syncPlayer = () => {
                        const duration = video.duration || 0;
                        const current = video.currentTime || 0;
                        fill.style.width = (duration ? current / duration * 100 : 0) + '%';
                        time.textContent = formatTime(current) + ' / ' + formatTime(duration);
                        play.innerHTML = video.paused
                            ? '<i class="fas fa-play"></i>'
                            : '<i class="fas fa-pause"></i>';
                        play.setAttribute('aria-label', video.paused ? 'Reproduzir vídeo' : 'Pausar vídeo');
                    };
                    play.addEventListener('click', () => {
                        if (video.paused) video.play().catch(() => {});
                        else video.pause();
                    });
                    video.addEventListener('loadedmetadata', syncPlayer);
                    video.addEventListener('timeupdate', syncPlayer);
                    video.addEventListener('play', syncPlayer);
                    video.addEventListener('pause', syncPlayer);
                    video.addEventListener('ended', syncPlayer);
                    progress.addEventListener('click', event => {
                        if (!video.duration) return;
                        const rect = progress.getBoundingClientRect();
                        video.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * video.duration;
                    });
                }
                document.getElementById('storyInlineMedia').style.display = 'block';
                setStoryComposerMediaMode(true);
            };

            window.closeStoryMediaPreview = function() {
                document.getElementById('storyMediaPreview').classList.remove('active');
                storyMediaFile = null;
                storyMediaType = null;
                document.getElementById('storyMediaPreviewContent').innerHTML = '';
            };

            window.publishStoryMedia = async function() {
                if (!storyMediaFile) return;
                const caption = document.getElementById('storyMediaCaption').value.trim();

                const btn = document.querySelector('.story-media-preview .btn-publish-media');
                btn.disabled = true;
                btn.textContent = 'Publicando…';

                try {
                    const fileExt = storyMediaFile.name.split('.').pop();
                    const fileName = currentUser.id + '-story-' + Date.now() + '.' + fileExt;

                    const {
                        error: uploadError
                    } = await supabase.storage.from('stories').upload(fileName, storyMediaFile, {
                        cacheControl: '3600'
                    });

                    if (uploadError) throw uploadError;

                    const {
                        data: urlData
                    } = supabase.storage.from('stories').getPublicUrl(fileName);

                    const {
                        error
                    } = await supabase.from('stories').insert({
                        user_id: currentUser.id,
                        content: caption || null,
                        media_url: urlData.publicUrl,
                        media_type: storyMediaType,
                        background_color: null
                    });

                    if (error) throw error;

                    clearStoryInlineMedia();
                    closeStoryCreateOptions();
                    await loadStories();
                } catch (error) {
                    alert('Erro: ' + error.message);
                }

                btn.disabled = false;
                btn.textContent = 'Publicar';
            };

            // ============================================================
            // MODAL MENÇÃO
            // ============================================================
            window.openMentionModal = function() {
                document.getElementById('mentionModal').classList.add('active');
                document.getElementById('mentionSearchInput').value = '';
                renderMentionList('');
                setTimeout(() => document.getElementById('mentionSearchInput').focus(), 200);
            };

            window.closeMentionModal = function() {
                document.getElementById('mentionModal').classList.remove('active');
            };

            window.renderMentionList = function(query) {
                const list = document.getElementById('mentionList');
                const q = query.toLowerCase().trim();

                const matches = friendsList.filter(f => {
                    if (!q) return true;
                    return (f.full_name && f.full_name.toLowerCase().includes(q)) ||
                        (f.username && f.username.toLowerCase().includes(q));
                }).slice(0, 30);

                if (matches.length === 0) {
                    list.innerHTML = '<div class="mention-empty"><i class="fas fa-user-slash"></i><p>Nenhum amigo encontrado</p></div>';
                    return;
                }

                list.innerHTML = matches.map(f => {
                    const avatarUrl = f.avatar_url;
                    const color = f.avatar_color || '#6c63ff';
                    const initial = (f.full_name || 'U')[0].toUpperCase();
                    const isSelected = mentionedFriends.has(f.id);

                    return `
                        <div class="mention-friend ${isSelected ? 'selected' : ''}" onclick="toggleMentionFriend('${f.id}')">
                            <div class="mf-avatar">
                                ${avatarUrl ? `<img src="${avatarUrl}" alt="">` : `<div class="fallback" style="background:${color};">${initial}</div>`}
                            </div>
                            <div class="mf-info">
                                <div class="mf-name">${escapeHtml(f.full_name || 'Usuário')}</div>
                                <div class="mf-username">@${escapeHtml(f.username || 'usuario')}</div>
                            </div>
                            <div class="mf-check"><i class="fas fa-check"></i></div>
                        </div>
                    `;
                }).join('');
            };

            window.toggleMentionFriend = function(userId) {
                if (mentionedFriends.has(userId)) mentionedFriends.delete(userId);
                else mentionedFriends.add(userId);

                renderMentionList(document.getElementById('mentionSearchInput').value);
                updateMentionsInTextarea();

                setTimeout(() => closeMentionModal(), 200);
            };

            window.updateMentionsInTextarea = function() {
                const textarea = document.getElementById('createPostContent');
                let text = textarea.value;
                text = text.replace(/\n?🔗 Menções:[^\n]*/g, '').trim();

                if (mentionedFriends.size > 0) {
                    const names = [];
                    mentionedFriends.forEach(id => {
                        const f = friendsList.find(x => x.id === id);
                        if (f) names.push('@' + (f.username || f.full_name || 'usuario'));
                    });

                    if (names.length > 0) text = text + '\n\n🔗 Menções: ' + names.join(' ');
                }

                textarea.value = text;
                updateCharCounter();
            };

            document.getElementById('mentionSearchInput')?.addEventListener('input', function() {
                renderMentionList(this.value);
            });

            function updateCharCounter() {
                const textarea = document.getElementById('createPostContent');
                const counter = document.getElementById('charCounter');
                const len = textarea.value.length;
                counter.textContent = len + ' / 1000';
                counter.style.color = len > 900 ? '#ff4757' : 'var(--text-secondary)';
            }

            document.addEventListener('input', function(e) {
                if (e.target && e.target.id === 'createPostContent') updateCharCounter();
            });

            // ============================================================
            // ÁUDIO - GRAVAÇÃO
            // ============================================================
            const MAX_AUDIO_DURATION = 300;

            window.toggleAudioSelector = function() {
                const sel = document.getElementById('audioSelector');
                sel.style.display = sel.style.display === 'none' ? 'block' : 'none';

                if (sel.style.display === 'none') {
                    resetAudioRecorder();
                    document.getElementById('audioRecorder').style.display = 'none';
                }

                document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
                if (sel.style.display === 'block') document.querySelector('.tb-audio').classList.add('active');
            };

            window.showAudioRecorder = function() {
                document.getElementById('audioRecorder').style.display = 'block';
            };

            window.handleAudioFileSelect = function(event) {
                const file = event.target.files[0];
                if (!file) return;

                if (file.size > 30 * 1024 * 1024) {
                    document.getElementById('createMediaStatus').textContent = '❌ Arquivo muito grande (máx 30MB)';
                    return;
                }

                const tempAudio = new Audio(URL.createObjectURL(file));

                tempAudio.onloadedmetadata = () => {
                    const dur = Math.floor(tempAudio.duration);

                    if (dur > MAX_AUDIO_DURATION) {
                        document.getElementById('createMediaStatus').textContent = '❌ Áudio excede 5min';
                        return;
                    }

                    selectedAudioFile = file;
                    audioUrl = URL.createObjectURL(file);
                    recordTimer = dur;

                    document.getElementById('audioSelector').style.display = 'none';
                    showAudioPreview(file, dur);
                    document.getElementById('createMediaStatus').textContent = '🎵 Áudio carregado (' + formatDuration(dur) + ')';
                };
            };

            function showAudioPreview(blobOrFile, duration) {
                const box = document.getElementById('audioPreviewBox');
                const title = document.getElementById('apTitle');
                const timeEl = document.getElementById('apTime');

                box.style.display = 'block';

                if (audioPreviewElement) audioPreviewElement.pause();

                audioPreviewElement = new Audio(URL.createObjectURL(blobOrFile));
                audioPreviewElement.preload = 'metadata';

                title.textContent = blobOrFile.name ? blobOrFile.name : 'Áudio gravado';
                timeEl.textContent = '0:00 / ' + formatDuration(duration);

                audioPreviewElement.addEventListener('loadedmetadata', () => {
                    const realDur = isFinite(audioPreviewElement.duration) ? audioPreviewElement.duration : duration;
                    timeEl.textContent = '0:00 / ' + formatDuration(realDur);
                });

                audioPreviewElement.addEventListener('timeupdate', () => {
                    const dur = isFinite(audioPreviewElement.duration) ? audioPreviewElement.duration : duration;
                    if (!dur) return;

                    const pct = (audioPreviewElement.currentTime / dur) * 100;
                    document.getElementById('apFill').style.width = pct + '%';
                    timeEl.textContent = formatDuration(audioPreviewElement.currentTime) + ' / ' + formatDuration(dur);
                });

                audioPreviewElement.addEventListener('ended', () => {
                    document.getElementById('apPlayBtn').innerHTML = '<i class="fas fa-play"></i>';
                    document.getElementById('apFill').style.width = '0%';
                });
            }

            window.toggleAudioPreviewPlay = function() {
                if (!audioPreviewElement) return;
                const btn = document.getElementById('apPlayBtn');

                if (!audioPreviewElement.paused) {
                    audioPreviewElement.pause();
                    btn.innerHTML = '<i class="fas fa-play"></i>';
                } else {
                    audioPreviewElement.play().catch(() => {});
                    btn.innerHTML = '<i class="fas fa-pause"></i>';
                }
            };

            window.seekAudioPreview = function(event) {
                if (!audioPreviewElement) return;
                const dur = isFinite(audioPreviewElement.duration) ? audioPreviewElement.duration : recordTimer;
                if (!dur) return;

                const rect = document.getElementById('apProgress').getBoundingClientRect();
                const pct = (event.clientX - rect.left) / rect.width;
                audioPreviewElement.currentTime = Math.max(0, Math.min(1, pct)) * dur;
            };

            window.removeAudioPreview = function() {
                if (audioPreviewElement) {
                    audioPreviewElement.pause();
                    audioPreviewElement = null;
                }

                document.getElementById('audioPreviewBox').style.display = 'none';
                document.getElementById('apFill').style.width = '0%';
                document.getElementById('apPlayBtn').innerHTML = '<i class="fas fa-play"></i>';

                selectedAudioFile = null;
                audioUrl = null;
                recordTimer = 0;

                document.getElementById('createMediaStatus').textContent = '';
                document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
            };

            function resetAudioRecorder() {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                    try {
                        mediaRecorder.stop();
                    } catch (e) {}
                    if (mediaRecorder.stream) mediaRecorder.stream.getTracks().forEach(t => t.stop());
                }

                mediaRecorder = null;

                if (timerInterval) clearInterval(timerInterval);
                if (animationId) cancelAnimationFrame(animationId);
                if (audioContext && audioContext.state !== 'closed') try {
                    audioContext.close();
                } catch (e) {}

                audioContext = null;
                isRecording = false;
                isPaused = false;
                recordTimer = 0;
                audioChunks = [];

                const recordBtn = document.getElementById('recordBtn');
                if (recordBtn) {
                    recordBtn.className = 'record-btn';
                    recordBtn.innerHTML = '<i class="fas fa-microphone"></i>';
                }

                document.getElementById('recordTimer').textContent = '0:00';
                document.getElementById('pauseBtn').disabled = true;
                document.getElementById('stopBtn').disabled = true;

                document.querySelectorAll('#waveVisual .bar').forEach(b => {
                    b.style.height = '4px';
                    b.classList.remove('active');
                });
            }

            window.toggleRecording = async function() {
                if (isRecording) {
                    stopRecording();
                    return;
                }

                try {
                    const stream = await navigator.mediaDevices.getUserMedia({
                        audio: true
                    });

                    audioContext = new(window.AudioContext || window.webkitAudioContext)();
                    analyser = audioContext.createAnalyser();
                    analyser.fftSize = 128;

                    const source = audioContext.createMediaStreamSource(stream);
                    source.connect(analyser);
                    dataArray = new Uint8Array(analyser.frequencyBinCount);

                    mediaRecorder = new MediaRecorder(stream);
                    audioChunks = [];

                    mediaRecorder.ondataavailable = (event) => {
                        if (event.data.size > 0) audioChunks.push(event.data);
                    };

                    mediaRecorder.onstop = () => {
                        const blob = new Blob(audioChunks, {
                            type: 'audio/webm'
                        });

                        if (blob.size > 0) {
                            selectedAudioFile = blob;
                            audioUrl = URL.createObjectURL(blob);
                            showAudioPreview(blob, recordTimer);
                            document.getElementById('createMediaStatus').textContent = '🎵 Áudio gravado (' + Math.round(blob.size / 1024) + 'KB)';
                        } else {
                            document.getElementById('createMediaStatus').textContent = '⚠️ Gravação vazia';
                        }

                        document.getElementById('audioRecorder').style.display = 'none';
                    };

                    mediaRecorder.start(100);
                    isRecording = true;
                    isPaused = false;
                    recordTimer = 0;

                    document.getElementById('recordBtn').className = 'record-btn recording';
                    document.getElementById('recordBtn').innerHTML = '<i class="fas fa-stop"></i>';
                    document.getElementById('pauseBtn').disabled = false;
                    document.getElementById('stopBtn').disabled = false;
                    document.getElementById('createMediaStatus').textContent = '🔴 Gravando…';

                    if (timerInterval) clearInterval(timerInterval);

                    timerInterval = setInterval(() => {
                        if (!isPaused && isRecording) {
                            recordTimer++;
                            document.getElementById('recordTimer').textContent = formatDuration(recordTimer);

                            if (recordTimer >= MAX_AUDIO_DURATION) {
                                stopRecording();
                                document.getElementById('createMediaStatus').textContent = '⏱️ Limite de 5min atingido';
                            }
                        }
                    }, 1000);

                    updateWaveVisual();
                } catch (err) {
                    document.getElementById('createMediaStatus').textContent = '❌ Erro ao acessar microfone';
                }
            };

            function updateWaveVisual() {
                if (!analyser || !dataArray || !isRecording) return;
                analyser.getByteFrequencyData(dataArray);

                document.querySelectorAll('#waveVisual .bar').forEach((bar, i) => {
                    const val = dataArray[i] || 0;
                    bar.style.height = Math.max(4, (val / 255) * 30) + 'px';
                    bar.classList.toggle('active', val > 50);
                });

                animationId = requestAnimationFrame(updateWaveVisual);
            }

            window.pauseRecording = function() {
                if (!mediaRecorder || mediaRecorder.state === 'inactive') return;

                if (isPaused) {
                    mediaRecorder.resume();
                    isPaused = false;
                    document.getElementById('pauseBtn').innerHTML = '<i class="fas fa-pause"></i>';
                    document.getElementById('createMediaStatus').textContent = '🔴 Gravando…';
                } else {
                    mediaRecorder.pause();
                    isPaused = true;
                    document.getElementById('pauseBtn').innerHTML = '<i class="fas fa-play"></i>';
                    document.getElementById('createMediaStatus').textContent = '⏸️ Pausado';
                }
            };

            window.stopRecording = function() {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                    try {
                        mediaRecorder.stop();
                    } catch (e) {}
                    if (mediaRecorder.stream) mediaRecorder.stream.getTracks().forEach(t => t.stop());
                }

                isRecording = false;
                isPaused = false;

                document.getElementById('recordBtn').className = 'record-btn';
                document.getElementById('recordBtn').innerHTML = '<i class="fas fa-microphone"></i>';
                document.getElementById('pauseBtn').disabled = true;
                document.getElementById('stopBtn').disabled = true;

                if (timerInterval) clearInterval(timerInterval);
                if (animationId) cancelAnimationFrame(animationId);
                if (audioContext && audioContext.state !== 'closed') try {
                    audioContext.close();
                } catch (e) {}

                audioContext = null;
                document.getElementById('createMediaStatus').textContent = '⏹️ Gravação finalizada';
                document.getElementById('audioRecorder').style.display = 'none';
            };

            window.confirmAudio = function() {
                if (selectedAudioFile) {
                    document.getElementById('audioSelector').style.display = 'none';
                    document.getElementById('createMediaStatus').textContent = '🎵 Áudio pronto (' + formatDuration(recordTimer) + ')';
                } else {
                    document.getElementById('createMediaStatus').textContent = '⚠️ Nenhum áudio';
                }
            };

            window.cancelAudio = function() {
                resetAudioRecorder();
                document.getElementById('audioRecorder').style.display = 'none';
                document.getElementById('createMediaStatus').textContent = '';
            };

            // ============================================================
            // IMAGEM / VÍDEO (múltiplas imagens)
            // ============================================================
            window.handleFileSelect = function(event, type) {
                const files = event.target.files;
                if (!files || files.length === 0) return;

                const preview = document.getElementById('createPreview');
                const img = document.getElementById('createPreviewImg');
                const video = document.getElementById('createPreviewVideo');
                const carousel = document.getElementById('previewCarousel');
                const track = document.getElementById('previewCarouselTrack');
                const dots = document.getElementById('previewCarouselDots');
                const counter = document.getElementById('previewCarouselCounter');

                document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));

                if (type === 'image') {
                    const arr = Array.from(files).slice(0, 10);
                    selectedImageFiles = arr;
                    selectedVideoFile = null;

                    document.querySelector('.tb-photo').classList.add('active');

                    preview.style.display = 'block';
                    img.style.display = 'none';
                    video.style.display = 'none';
                    carousel.style.display = 'block';
                    track.innerHTML = '';

                    arr.forEach((file) => {
                        const slide = document.createElement('div');
                        slide.style.cssText = 'flex:0 0 100%;width:100%;background:#000;';

                        const image = document.createElement('img');
                        image.src = URL.createObjectURL(file);
                        image.style.cssText = 'width:100%;max-height:380px;object-fit:contain;background:#000;display:block;';

                        slide.appendChild(image);
                        track.appendChild(slide);
                    });

                    dots.innerHTML = '';

                    if (arr.length > 1) {
                        arr.forEach((_, i) => {
                            const dot = document.createElement('div');
                            dot.style.cssText = `width:${i===0?'20px':'6px'};height:6px;border-radius:${i===0?'4px':'50%'};background:${i===0?'#fff':'rgba(255,255,255,0.4)'};cursor:pointer;transition:all 0.25s;`;
                            dot.onclick = () => previewCarouselGoTo(i);
                            dots.appendChild(dot);
                        });
                        dots.style.display = 'flex';
                        counter.style.display = 'flex';
                    } else {
                        dots.style.display = 'none';
                        counter.style.display = 'none';
                    }

                    counter.textContent = '1/' + arr.length;
                    setupPreviewCarouselSwipe();
                    currentPreviewSlide = 0;
                    track.style.transform = 'translateX(0%)';

                    document.getElementById('createMediaStatus').textContent =
                        '📷 ' + arr.length + ' imagem' + (arr.length > 1 ? 'ns' : '') + ' selecionada' + (arr.length > 1 ? 's' : '');
                } else if (type === 'video') {
                    const file = files[0];
                    if (!file) return;

                    selectedVideoFile = file;
                    selectedImageFiles = [];

                    document.querySelector('.tb-video').classList.add('active');

                    const reader = new FileReader();

                    reader.onload = function(ev) {
                        video.src = ev.target.result;
                        video.style.display = 'block';
                        img.style.display = 'none';
                        carousel.style.display = 'none';
                        preview.style.display = 'block';
                        document.getElementById('createMediaStatus').textContent = '🎬 Vídeo selecionado';
                    };

                    reader.readAsDataURL(file);
                }

                document.getElementById('audioSelector').style.display = 'none';
            };

            window.previewCarouselGoTo = function(i) {
                const track = document.getElementById('previewCarouselTrack');
                const dots = document.getElementById('previewCarouselDots');
                const counter = document.getElementById('previewCarouselCounter');
                const total = selectedImageFiles.length;

                if (i < 0) i = 0;
                if (i >= total) i = total - 1;

                currentPreviewSlide = i;
                track.style.transform = 'translateX(-' + (i * 100) + '%)';

                dots.querySelectorAll('div').forEach((d, idx) => {
                    d.style.width = idx === i ? '20px' : '6px';
                    d.style.borderRadius = idx === i ? '4px' : '50%';
                    d.style.background = idx === i ? '#fff' : 'rgba(255,255,255,0.4)';
                });

                counter.textContent = (i + 1) + '/' + total;
            };

            function setupPreviewCarouselSwipe() {
                const carousel = document.getElementById('previewCarousel');
                if (carousel.dataset.bound) return;
                carousel.dataset.bound = '1';

                let startX = 0,
                    isDragging = false;

                carousel.addEventListener('touchstart', (e) => {
                    startX = e.touches[0].clientX;
                    isDragging = true;
                }, {
                    passive: true
                });

                carousel.addEventListener('touchend', (e) => {
                    if (!isDragging) return;
                    isDragging = false;

                    const deltaX = e.changedTouches[0].clientX - startX;

                    if (Math.abs(deltaX) > 50) {
                        if (deltaX < 0) previewCarouselGoTo(currentPreviewSlide + 1);
                        else previewCarouselGoTo(currentPreviewSlide - 1);
                    }
                }, {
                    passive: true
                });
            }

            // ============================================================
            // SUBMIT POST
            // ============================================================
            window.submitPost = async function() {
                const content = document.getElementById('createPostContent').value.trim();

                if (!content && selectedImageFiles.length === 0 && !selectedAudioFile && !selectedVideoFile) {
                    document.getElementById('createMediaStatus').textContent = '⚠️ Digite algo ou adicione uma mídia';
                    return;
                }

                const btn = document.querySelector('.create-post-page .btn-submit');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Publicando…';

                try {
                    let mediaUrl = null,
                        mediaType = null,
                        audioUrlUp = null,
                        audioDuration = null;
                    let mediaUrls = [];
                    let mediaTypes = [];

                    if (selectedImageFiles.length > 0) {
                        for (let i = 0; i < selectedImageFiles.length; i++) {
                            const file = selectedImageFiles[i];
                            const fileExt = file.name.split('.').pop();
                            const fileName = currentUser.id + '-' + Date.now() + '-' + i + '-img.' + fileExt;

                            const {
                                error: uploadError
                            } = await supabase.storage.from('posts').upload(fileName, file, {
                                cacheControl: '3600'
                            });

                            if (uploadError) throw new Error('Falha imagem ' + (i + 1) + ': ' + uploadError.message);

                            const {
                                data: urlData
                            } = supabase.storage.from('posts').getPublicUrl(fileName);

                            mediaUrls.push(urlData.publicUrl);
                            mediaTypes.push('image');
                        }

                        mediaUrl = mediaUrls[0];
                        mediaType = 'image';
                    }

                    if (selectedVideoFile) {
                        const fileExt = selectedVideoFile.name.split('.').pop();
                        const fileName = currentUser.id + '-' + Date.now() + '-vid.' + fileExt;

                        const {
                            error: uploadError
                        } = await supabase.storage.from('posts').upload(fileName, selectedVideoFile, {
                            cacheControl: '3600'
                        });

                        if (uploadError) throw new Error('Falha vídeo: ' + uploadError.message);

                        const {
                            data: urlData
                        } = supabase.storage.from('posts').getPublicUrl(fileName);

                        mediaUrl = urlData.publicUrl;
                        mediaType = 'video';
                        mediaUrls = [mediaUrl];
                        mediaTypes = ['video'];
                    }

                    if (selectedAudioFile) {
                        const fileExt = selectedAudioFile.name ? selectedAudioFile.name.split('.').pop() : 'webm';
                        const fileName = currentUser.id + '-' + Date.now() + '-audio.' + fileExt;

                        const {
                            error: uploadError
                        } = await supabase.storage.from('posts').upload(fileName, selectedAudioFile, {
                            cacheControl: '3600'
                        });

                        if (uploadError) throw new Error('Falha áudio: ' + uploadError.message);

                        const {
                            data: urlData
                        } = supabase.storage.from('posts').getPublicUrl(fileName);

                        audioUrlUp = urlData.publicUrl;
                        audioDuration = recordTimer || 0;
                    }

                    const postData = {
                        user_id: currentUser.id,
                        content: content || null,
                        media_url: mediaUrl,
                        media_type: mediaType,
                        media_urls: mediaUrls,
                        media_types: mediaTypes,
                        audio_url: audioUrlUp,
                        audio_duration: audioDuration,
                        background_color: null,
                        feeling: null,
                        views_count: 0
                    };

                    if (audioUrlUp && !mediaUrl) {
                        postData.media_url = audioUrlUp;
                        postData.media_type = 'audio';
                        postData.audio_url = null;
                        postData.media_urls = [audioUrlUp];
                        postData.media_types = ['audio'];
                    }

                    const {
                        data: post,
                        error
                    } = await supabase.from('posts').insert(postData).select().single();
                    if (error) throw error;

                    if (mentionedFriends.size > 0) {
                        for (const userId of mentionedFriends) {
                            try {
                                await supabase.from('notifications').insert({
                                    user_id: userId,
                                    sender_id: currentUser.id,
                                    type: 'mention',
                                    reference_id: post.id,
                                    content: currentProfile.full_name + ' mencionou você em uma publicação.',
                                    read: false,
                                    created_at: new Date().toISOString()
                                });
                            } catch (e) {}
                        }

                        await updateAllBadges();
                    }

                    document.getElementById('createMediaStatus').textContent = '✅ Publicado!';
                    resetAudioRecorder();

                    if (audioPreviewElement) {
                        audioPreviewElement.pause();
                        audioPreviewElement = null;
                    }

                    mentionedFriends.clear();
                    setTimeout(() => goToFeed(), 500);
                } catch (error) {
                    console.error('Erro:', error);
                    document.getElementById('createMediaStatus').textContent = '❌ ' + error.message;
                }

                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-paper-plane"></i> Publicar';
            };

            window.openNotifications = () => window.location.href = 'notificacoes.html';
            window.openFriends = () => window.location.href = 'amigos.html';
            window.openMessages = () => window.location.href = 'chat.html';
            window.openLive = () => window.location.href = 'live.html';

            document.addEventListener('DOMContentLoaded', () => {
                setupSearchInput();
                checkAuth();
                setInterval(loadNotifications, 30000);
                setInterval(updateMessageBadge, 15000);
            });
        })();
