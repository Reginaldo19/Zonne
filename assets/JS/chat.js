        (function() {
            'use strict';
            // ESTADO
            // ============================================================
            let isPreviewMode = false;
            let currentUser = null;
            let currentProfile = null;
            let chats = [];
            let currentChatId = null;
            let currentChatData = null;
            let messages = [];
            let chatSubscription = null;
            let friendsList = [];
            let selectedFriendId = null;
            let groupSelectedMembers = [];
            let groupAvatarFile = null;
            let chatMediaFiles = [];
            let editGroupAvatarFile = null;
            let editingMessageId = null;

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
            let stream = null;

            let stories = [];
            let storyInterval = null;
            let currentStoryIndex = 0;
            let userStories = [];

            let activeTab = 'all';

            let fabDragging = false;
            let fabOffset = { x: 0, y: 0 };
            let fabStart = { x: 0, y: 0 };
            let fabMoved = false;

            let pushCount = 0;

            const profileCache = new Map();

            // ============================================================
            // DOM
            // ============================================================
            const chatListEl = document.getElementById('chatList');
            const chatMessagesEl = document.getElementById('chatMessages');
            const chatListPanel = document.getElementById('chatListPanel');
            const chatInputArea = document.getElementById('chatInputArea');
            const infoScreen = document.getElementById('infoScreen');
            const infoScreenContent = document.getElementById('infoScreenContent');
            const toastContainer = document.getElementById('toastContainer');
            const confirmModal = document.getElementById('confirmModal');
            const canvas = document.getElementById('audioWaveCanvas');
            const ctx = canvas ? canvas.getContext('2d') : null;
            const recorderView = document.getElementById('audioRecorderView');
            const recorderTimer = document.getElementById('recorderTimer');
            const recorderPause = document.getElementById('recorderPause');
            const recorderStop = document.getElementById('recorderStop');
            const recorderCancel = document.getElementById('recorderCancel');
            const audioRecordBtn = document.getElementById('audioRecordBtn');
            const chatInput = document.getElementById('chatInput');
            const mediaViewerOverlay = document.getElementById('mediaViewerOverlay');
            const mediaViewerContent = document.getElementById('mediaViewerContent');
            const mediaViewerDownload = document.getElementById('mediaViewerDownload');
            const mediaViewerTitle = document.getElementById('mediaViewerTitle');
            const addFriendsScreen = document.getElementById('addFriendsScreen');
            const storyOverlay = document.getElementById('storyOverlay');
            const listTitle = document.getElementById('listTitle');
            const searchWrap = document.getElementById('searchWrap');

            function getSafePathname() {
                try {
                    const p = window.location && window.location.pathname;
                    if (p && p.startsWith('/') && !p.includes('srcdoc')) return p;
                } catch (e) {}
                return '/';
            }

            function safeNavigate(url) {
                try {
                    if (!url || typeof url !== 'string') return;
                    if (window.location && window.location.protocol === 'about:') {
                        showToast('Navegação externa indisponível neste preview.', 'info');
                        return;
                    }
                    window.location.href = url;
                } catch (e) {
                    showToast('Não foi possível abrir a página.', 'warning');
                }
            }

            // ============================================================
            // NAVEGAÇÃO / POPSTATE
            // ============================================================
            window.goBackToFeed = function() {
                try {
                    if (storyOverlay && storyOverlay.classList.contains('active')) { window.closeStoryViewer(); return; }
                    if (mediaViewerOverlay && mediaViewerOverlay.classList.contains('active')) { window.closeMediaViewer(); return; }
                    if (currentChatId && window.innerWidth <= 768) { window.closeChatView(); return; }
                    if (infoScreen && infoScreen.classList.contains('active')) { window.closeInfoScreen(); return; }
                    if (addFriendsScreen && addFriendsScreen.classList.contains('active')) { window.closeAddFriends(); return; }
                    if (!isPreviewMode && history.length > 1) {
                        history.back();
                    } else if (!isPreviewMode) {
                        safeNavigate('feed.html');
                    } else {
                        showToast('Você já está na tela de conversas.', 'info');
                    }
                } catch (e) {
                    showToast('Você já está na tela de conversas.', 'info');
                }
            };

            window.addEventListener('popstate', function() {
                if (storyOverlay && storyOverlay.classList.contains('active')) { window.closeStoryViewer(); return; }
                if (mediaViewerOverlay && mediaViewerOverlay.classList.contains('active')) { window.closeMediaViewer(); return; }
                if (infoScreen && infoScreen.classList.contains('active')) { window.closeInfoScreen(); return; }
                if (addFriendsScreen && addFriendsScreen.classList.contains('active')) { window.closeAddFriends(); return; }
                if (currentChatId && window.innerWidth <= 768) {
                    window.closeChatView();
                    if (pushCount > 0) {
                        pushCount--;
                        try { history.replaceState(null, '', getSafePathname()); } catch (e) {}
                    }
                }
            });

            function pushChatState() {
                if (currentChatId) {
                    try {
                        history.pushState({ chatOpen: true }, '', getSafePathname());
                        pushCount++;
                    } catch (e) {}
                }
            }

            // ============================================================
            // AUTENTICAÇÃO E MODO LOCAL VAZIO (SEM DADOS DE EXEMPLO)
            // ============================================================
            function setupEmptyLocalMode() {
                isPreviewMode = true;
                currentUser = {
                    id: 'local-user',
                    email: 'usuario@zonne.local',
                    user_metadata: { full_name: 'Você', username: 'voce' }
                };
                currentProfile = {
                    id: 'local-user',
                    full_name: 'Você',
                    username: 'voce',
                    avatar_color: '#3b82f6'
                };
                profileCache.set('local-user', currentProfile);
                chats = [];
                friendsList = [];
                stories = [];
                updateUI();
                if (activeTab === 'stories') {
                    renderStoriesTab();
                } else {
                    renderChatList();
                }
            }

            async function checkAuth() {
                try {
                    const result = await supabase.auth.getSession();
                    if (result.error || !result.data || !result.data.session) {
                        setupEmptyLocalMode();
                        return;
                    }
                    isPreviewMode = false;
                    currentUser = result.data.session.user;
                    await loadProfile();
                    await loadStories();
                    await loadChats();
                } catch (err) {
                    setupEmptyLocalMode();
                }
            }

            async function loadProfile() {
                try {
                    const result = await supabase
                        .from('profiles')
                        .select('*')
                        .eq('id', currentUser.id)
                        .single();
                    if (result.error) {
                        if (result.error.code === 'PGRST116') {
                            const newProfileResult = await supabase
                                .from('profiles')
                                .insert({
                                    id: currentUser.id,
                                    full_name: currentUser.user_metadata?.full_name || 'Usuário',
                                    username: currentUser.user_metadata?.username || 'usuario_' + Math.random().toString(36).substr(2, 5),
                                    avatar_color: '#3b82f6'
                                })
                                .select()
                                .single();
                            currentProfile = newProfileResult.error
                                ? { id: currentUser.id, full_name: 'Usuário', username: 'usuario', avatar_color: '#3b82f6' }
                                : newProfileResult.data;
                        } else {
                            currentProfile = { id: currentUser.id, full_name: 'Usuário', username: 'usuario', avatar_color: '#3b82f6' };
                        }
                    } else {
                        currentProfile = result.data;
                    }
                    profileCache.set(currentProfile.id, currentProfile);
                    updateUI();
                } catch (err) {
                    currentProfile = { id: currentUser.id, full_name: 'Usuário', username: 'usuario', avatar_color: '#3b82f6' };
                    updateUI();
                }
            }

            function updateUI() {
                if (!currentProfile) return;
                const avatarEl = document.getElementById('userAvatar');
                if (!avatarEl) return;
                if (currentProfile.avatar_url) {
                    avatarEl.innerHTML = '<img src="' + currentProfile.avatar_url + '" alt="Avatar" />';
                } else {
                    const color = currentProfile.avatar_color || '#3b82f6';
                    const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                    avatarEl.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }
            }

            // ============================================================
            // ABAS
            // ============================================================
            window.switchTab = function(tab) {
                activeTab = tab;
                document.querySelectorAll('.chat-tabs .tab').forEach(function(t) {
                    t.classList.toggle('active', t.dataset.tab === tab);
                });

                if (tab === 'stories') {
                    listTitle.textContent = 'Stories';
                    searchWrap.style.display = 'none';
                    renderStoriesTab();
                } else {
                    listTitle.textContent = 'Conversas';
                    searchWrap.style.display = 'block';
                    renderChatList();
                }
            };

            // ============================================================
            // STORIES
            // ============================================================
            async function loadStories() {
                if (isPreviewMode) {
                    stories = [];
                    if (activeTab === 'stories') renderStoriesTab();
                    return;
                }
                try {
                    const result = await supabase
                        .from('stories')
                        .select('*, profiles:user_id (id, full_name, username, avatar_url, avatar_color)')
                        .order('created_at', { ascending: false });

                    if (result.error) {
                        stories = [];
                        return;
                    }
                    const now = Date.now();
                    stories = (result.data || []).filter(function(s) {
                        return (now - new Date(s.created_at).getTime()) < 24 * 60 * 60 * 1000;
                    });
                    if (activeTab === 'stories') renderStoriesTab();
                } catch (err) {
                    stories = [];
                }
            }

            function renderStoriesTab() {
                if (!chatListEl) return;

                if (!stories || stories.length === 0) {
                    chatListEl.innerHTML = `
                        <div class="stories-list">
                            <div class="story-empty">
                                <i class="fas fa-camera-retro"></i>
                                <h3>Nenhum story ativo</h3>
                                <p>Os stories publicados aparecem aqui.</p>
                            </div>
                        </div>
                    `;
                    document.getElementById('chatCount').textContent = '0';
                    return;
                }

                const grouped = {};
                const order = [];
                stories.forEach(function(s) {
                    if (!grouped[s.user_id]) {
                        grouped[s.user_id] = [];
                        order.push(s.user_id);
                    }
                    grouped[s.user_id].push(s);
                });

                document.getElementById('chatCount').textContent = order.length;

                let html = '<div class="stories-list">';
                order.forEach(function(userId) {
                    const userStoriesGroup = grouped[userId];
                    const lastStory = userStoriesGroup[0];
                    const profile = lastStory.profiles || {};
                    const avatarUrl = profile.avatar_url;
                    const color = profile.avatar_color || '#3b82f6';
                    const initial = (profile.full_name || 'U')[0].toUpperCase();
                    const name = profile.full_name || 'Usuário';
                    const count = userStoriesGroup.length;
                    const timeAgo = getTimeAgo(lastStory.created_at);

                    let previewContent = '';
                    if (lastStory.media_url && lastStory.media_type === 'image') {
                        previewContent = '<img src="' + lastStory.media_url + '" alt="Story" />';
                    } else if (lastStory.media_url && lastStory.media_type === 'video') {
                        previewContent = '<video src="' + lastStory.media_url + '#t=0.1" muted playsinline preload="metadata"></video>';
                    } else if (avatarUrl) {
                        previewContent = '<img src="' + avatarUrl + '" alt="Avatar" />';
                    } else {
                        previewContent = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                    }

                    html += `
                        <div class="story-row" onclick="openStoryViewer('${userId}')">
                            <div class="story-thumb">
                                <div class="inner">${previewContent}</div>
                            </div>
                            <div class="story-info">
                                <div class="story-name">${escapeHtml(name)}</div>
                                <div class="story-meta">
                                    <i class="fas fa-circle" style="color:var(--accent);font-size:8px;"></i>
                                    ${count} ${count === 1 ? 'story' : 'stories'}
                                </div>
                            </div>
                            <div class="story-time">${timeAgo}</div>
                        </div>
                    `;
                });
                html += '</div>';
                chatListEl.innerHTML = html;
            }

            window.openStoryViewer = function(userId) {
                userStories = stories.filter(function(s) { return s.user_id === userId; });
                if (userStories.length === 0) return;
                currentStoryIndex = 0;
                storyOverlay.classList.add('active');
                document.body.style.overflow = 'hidden';
                showStoryContent(currentStoryIndex);
            };

            function showStoryContent(index) {
                const story = userStories[index];
                if (!story) return;

                const profile = story.profiles || {};
                const body = document.getElementById('storyBody');
                const avatar = document.getElementById('storyAvatar');
                const name = document.getElementById('storyName');
                const time = document.getElementById('storyTime');
                const progress = document.getElementById('storyProgress');

                if (profile.avatar_url) {
                    avatar.innerHTML = '<img src="' + profile.avatar_url + '" alt="Avatar">';
                } else {
                    const color = profile.avatar_color || '#3b82f6';
                    const initial = (profile.full_name || 'U')[0].toUpperCase();
                    avatar.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }

                name.textContent = profile.full_name || 'Usuário';
                time.textContent = getTimeAgo(story.created_at);

                let contentHtml = '';
                if (story.media_url && story.media_type === 'image') {
                    contentHtml = '<img src="' + story.media_url + '" alt="Story">';
                    if (story.content) contentHtml += '<div class="story-caption">' + escapeHtml(story.content) + '</div>';
                } else if (story.media_url && story.media_type === 'video') {
                    contentHtml = '<video id="storyVideo" src="' + story.media_url + '" autoplay muted playsinline></video>';
                    if (story.content) contentHtml += '<div class="story-caption">' + escapeHtml(story.content) + '</div>';
                } else if (story.content) {
                    const bgColor = story.background_color || '#1d4ed8';
                    contentHtml = '<div class="story-text-container" style="background:' + bgColor + ';"><div class="story-text-content">' + escapeHtml(story.content) + '</div></div>';
                } else {
                    contentHtml = '<div class="story-text-container" style="background:#1d4ed8;"><div class="story-text-content">Story</div></div>';
                }

                body.innerHTML = contentHtml +
                    '<div class="story-nav prev" onclick="event.stopPropagation();prevStory()"></div>' +
                    '<div class="story-nav next" onclick="event.stopPropagation();nextStory()"></div>';

                progress.innerHTML = userStories.map(function(_, i) {
                    return '<div class="p-bar"><div class="p-fill" data-index="' + i + '" style="width:' + (i < index ? '100%' : '0%') + ';"></div></div>';
                }).join('');

                if (storyInterval) clearInterval(storyInterval);

                const currentFill = progress.querySelector('[data-index="' + index + '"]');
                if (currentFill) {
                    currentFill.style.transition = 'none';
                    currentFill.style.width = '0%';
                    void currentFill.offsetWidth;
                    currentFill.style.transition = 'width 5s linear';
                    currentFill.style.width = '100%';
                }

                storyInterval = setTimeout(function() {
                    if (currentStoryIndex < userStories.length - 1) {
                        currentStoryIndex++;
                        showStoryContent(currentStoryIndex);
                    } else {
                        window.closeStoryViewer();
                    }
                }, 5000);
            }

            window.nextStory = function() {
                if (currentStoryIndex < userStories.length - 1) {
                    currentStoryIndex++;
                    showStoryContent(currentStoryIndex);
                } else {
                    window.closeStoryViewer();
                }
            };

            window.prevStory = function() {
                if (currentStoryIndex > 0) {
                    currentStoryIndex--;
                    showStoryContent(currentStoryIndex);
                }
            };

            window.closeStoryViewer = function() {
                storyOverlay.classList.remove('active');
                document.body.style.overflow = '';
                if (storyInterval) { clearTimeout(storyInterval); storyInterval = null; }
                const video = document.getElementById('storyVideo');
                if (video) { try { video.pause(); } catch (e) {} }
            };

            // ============================================================
            // CHATS
            // ============================================================
            async function loadChats() {
                if (!chatListEl) return;
                if (isPreviewMode) {
                    renderChatList();
                    return;
                }
                chatListEl.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner"></i></div>';

                try {
                    const memberResult = await supabase
                        .from('chat_members')
                        .select('chat_id, role')
                        .eq('user_id', currentUser.id);

                    if (memberResult.error || !memberResult.data || memberResult.data.length === 0) {
                        chats = [];
                        if (activeTab !== 'stories') renderChatList();
                        return;
                    }

                    const chatIds = memberResult.data.map(function(m) { return m.chat_id; });
                    const chatResult = await supabase
                        .from('chats')
                        .select('*')
                        .in('id', chatIds)
                        .order('last_message_at', { ascending: false });

                    if (chatResult.error) {
                        if (activeTab !== 'stories') renderChatList();
                        return;
                    }

                    chats = chatResult.data || [];
                    const memberMap = {};
                    memberResult.data.forEach(function(m) { memberMap[m.chat_id] = m.role; });

                    await Promise.all(chats.map(async function(chat) {
                        const membersResult = await supabase
                            .from('chat_members')
                            .select('user_id, role')
                            .eq('chat_id', chat.id);
                        chat._members = membersResult.data ? membersResult.data.map(function(m) {
                            return { user_id: m.user_id, role: m.role };
                        }) : [];
                        chat._myRole = memberMap[chat.id] || 'member';

                        for (let i = 0; i < chat._members.length; i++) {
                            const m = chat._members[i];
                            if (!profileCache.has(m.user_id)) {
                                await getProfileById(m.user_id);
                            }
                        }

                        const lastMsgResult = await supabase
                            .from('messages')
                            .select('*')
                            .eq('chat_id', chat.id)
                            .order('created_at', { ascending: false })
                            .limit(1);
                        chat._lastMessage = lastMsgResult.data && lastMsgResult.data.length > 0 ? lastMsgResult.data[0] : null;

                        const countResult = await supabase
                            .from('messages')
                            .select('id', { count: 'exact', head: true })
                            .eq('chat_id', chat.id)
                            .neq('sender_id', currentUser.id)
                            .is('read_at', null);
                        chat._unread = countResult.count || 0;
                    }));

                    if (activeTab !== 'stories') renderChatList();
                } catch (err) {
                    if (activeTab !== 'stories') renderChatList();
                }
            }

            function renderChatList() {
                if (!chatListEl) return;

                let filtered = chats;
                if (activeTab === 'unread') {
                    filtered = chats.filter(function(c) { return c._unread > 0; });
                }

                if (filtered.length === 0) {
                    chatListEl.innerHTML = `
                        <div class="empty-state">
                            <i class="fas fa-comment-slash"></i>
                            <h3>${activeTab === 'unread' ? 'Nenhuma conversa não lida' : 'Nenhuma conversa'}</h3>
                            <p>${activeTab === 'unread' ? 'Tudo em dia por aqui.' : 'Toque no botão azul para iniciar uma conversa ou criar um grupo.'}</p>
                        </div>
                    `;
                    document.getElementById('chatCount').textContent = '0';
                    return;
                }

                document.getElementById('chatCount').textContent = filtered.length;

                chatListEl.innerHTML = filtered.map(function(chat) {
                    const isGroup = chat.type === 'group';
                    const chatName = isGroup ? chat.name : getChatPartnerName(chat);
                    const chatPartner = !isGroup ? chat._members?.find(function(m) { return m.user_id !== currentUser.id; }) : null;
                    const chatPartnerProfile = chatPartner ? profileCache.get(chatPartner.user_id) : null;
                    const verifiedBadge = !isGroup ? getVerifiedBadgeHtml(chatPartnerProfile) : '';
                    const chatPhoto = isGroup ? chat.photo : getChatPartnerPhoto(chat);
                    const color = '#3b82f6';
                    const initial = (chatName || 'U')[0].toUpperCase();

                    let lastMsgText = 'Nenhuma mensagem';
                    let lastMsgTime = '';
                    let senderPrefix = '';
                    if (chat._lastMessage) {
                        const lm = chat._lastMessage;
                        if (lm.system) {
                            lastMsgText = lm.content;
                        } else if (lm.content && lm.media_type === 'image') {
                            lastMsgText = 'Foto: ' + lm.content;
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.content && lm.media_type === 'video') {
                            lastMsgText = 'Vídeo: ' + lm.content;
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.content && lm.media_type === 'audio') {
                            lastMsgText = 'Áudio: ' + lm.content;
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.content && lm.media_type === 'file') {
                            const fName = lm.file_name || 'Arquivo';
                            lastMsgText = fName + ' · ' + lm.content;
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.content) {
                            lastMsgText = lm.content;
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.media_type === 'image') {
                            lastMsgText = 'Foto';
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.media_type === 'video') {
                            lastMsgText = 'Vídeo';
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.media_type === 'audio') {
                            lastMsgText = 'Áudio';
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        } else if (lm.media_type === 'file') {
                            lastMsgText = lm.file_name || 'Arquivo';
                            senderPrefix = lm.sender_id === currentUser.id ? 'Você: ' : (getSenderName(lm.sender_id) + ': ');
                        }
                        lastMsgTime = getTimeAgo(lm.created_at);
                    }

                    const unread = chat._unread || 0;
                    const active = currentChatId === chat.id ? 'active' : '';

                    const menuOptions = [];
                    if (isGroup && (chat._myRole === 'owner' || chat._myRole === 'admin')) {
                        menuOptions.push('<button onclick="event.stopPropagation();openEditGroup(\'' + chat.id + '\')">Editar grupo</button>');
                    }
                    menuOptions.push('<button class="danger" onclick="event.stopPropagation();deleteChat(\'' + chat.id + '\')">' + (isGroup ? 'Sair do grupo' : 'Apagar conversa') + '</button>');

                    return `
                        <div class="chat-item ${active}" onclick="openChat('${chat.id}')" data-chat-id="${chat.id}">
                            <div class="chat-avatar">
                                ${chatPhoto ? '<img src="' + chatPhoto + '" alt="Avatar" />' : '<div class="fallback" style="background:' + color + ';">' + initial + '</div>'}
                                ${isGroup ? '<div class="group-icon"><i class="fas fa-users"></i></div>' : ''}
                            </div>
                            <div class="chat-info">
                                <div class="chat-name">
                                    <span class="chat-name-text">${escapeHtml(chatName)}</span>
                                    ${verifiedBadge}
                                    ${isGroup ? '<span class="chat-type-badge">Grupo</span>' : ''}
                                </div>
                                <div class="chat-last-msg">
                                    ${senderPrefix ? '<span class="sender-name">' + escapeHtml(senderPrefix) + '</span>' : ''}
                                    ${escapeHtml(lastMsgText)}
                                </div>
                            </div>
                            <div class="chat-meta">
                                ${lastMsgTime ? '<div class="chat-time">' + lastMsgTime + '</div>' : ''}
                                ${unread > 0 ? '<div class="unread-badge">' + (unread > 9 ? '9+' : unread) + '</div>' : ''}
                            </div>
                            <div class="chat-menu">
                                <button onclick="event.stopPropagation();toggleChatItemMenu(this)">
                                    <i class="fas fa-ellipsis-v"></i>
                                </button>
                                <div class="chat-menu-dropdown">
                                    ${menuOptions.join('')}
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');

                const searchInput = document.getElementById('chatSearch');
                if (searchInput) {
                    const newInput = searchInput.cloneNode(true);
                    searchInput.parentNode.replaceChild(newInput, searchInput);
                    newInput.addEventListener('input', function() {
                        const term = this.value.toLowerCase().trim();
                        document.querySelectorAll('.chat-item').forEach(function(el) {
                            const name = el.querySelector('.chat-name')?.textContent?.toLowerCase() || '';
                            const last = el.querySelector('.chat-last-msg')?.textContent?.toLowerCase() || '';
                            el.style.display = (name.includes(term) || last.includes(term)) ? '' : 'none';
                        });
                    });
                }

                document.querySelectorAll('.chat-item').forEach(function(item) {
                    const menuBtn = item.querySelector('.chat-menu > button');
                    const dropdown = item.querySelector('.chat-menu-dropdown');
                    if (menuBtn && dropdown) {
                        menuBtn.addEventListener('click', function(e) {
                            e.stopPropagation();
                            const isOpen = dropdown.style.display === 'block';
                            document.querySelectorAll('.chat-menu-dropdown').forEach(function(d) { d.style.display = 'none'; });
                            dropdown.style.display = isOpen ? 'none' : 'block';
                        });
                    }
                });
            }

            window.toggleChatItemMenu = function() {};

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

            function getChatPartnerName(chat) {
                if (chat.type === 'group') return chat.name || 'Grupo';
                const partner = chat._members?.find(function(m) { return m.user_id !== currentUser.id; });
                if (!partner) return 'Usuário';
                const profile = profileCache.get(partner.user_id);
                return profile ? profile.full_name || 'Usuário' : 'Usuário';
            }

            function getChatPartnerPhoto(chat) {
                if (chat.type === 'group') return chat.photo || null;
                const partner = chat._members?.find(function(m) { return m.user_id !== currentUser.id; });
                if (!partner) return null;
                const profile = profileCache.get(partner.user_id);
                return profile ? profile.avatar_url : null;
            }

            function getSenderName(senderId) {
                if (senderId === currentUser.id) return 'Você';
                const profile = profileCache.get(senderId);
                return profile ? profile.full_name || 'Usuário' : 'Usuário';
            }

            async function getProfileById(userId) {
                if (profileCache.has(userId)) return profileCache.get(userId);
                if (isPreviewMode) return null;
                try {
                    const result = await supabase.from('profiles').select('*').eq('id', userId).single();
                    if (result.error) return null;
                    profileCache.set(userId, result.data);
                    return result.data;
                } catch (err) {
                    return null;
                }
            }

            // ============================================================
            // ABRIR CHAT
            // ============================================================
            window.openChat = async function(chatId) {
                if (!chatId) return;
                window.closeInfoScreen();
                window.closeAddFriends();
                currentChatId = chatId;
                currentChatData = chats.find(function(c) { return c.id === chatId; });
                if (!currentChatData) {
                    await loadChats();
                    currentChatData = chats.find(function(c) { return c.id === chatId; });
                    if (!currentChatData) return;
                }

                await markMessagesRead(chatId);
                currentChatData._unread = 0;
                renderChatList();

                document.body.classList.add('chat-open');
                if (window.innerWidth <= 768) {
                    chatListPanel.classList.add('hidden');
                }

                renderChatHeader();
                await loadMessages(chatId);
                scrollToBottom();

                updateInputVisibility();
                updateInputPermission();

                if (chatInput) chatInput.disabled = false;
                const sendBtn = document.getElementById('sendBtn');
                if (sendBtn) sendBtn.disabled = false;

                pushChatState();

                if (!isPreviewMode) {
                    if (chatSubscription) { try { await chatSubscription.unsubscribe(); } catch (e) {} }
                    chatSubscription = supabase
                        .channel('chat-' + chatId + '-' + Date.now())
                        .on('postgres_changes', {
                            event: 'INSERT', schema: 'public', table: 'messages',
                            filter: 'chat_id=eq.' + chatId
                        }, function(payload) {
                            const msg = payload.new;
                            if (!messages.some(function(m) { return m.id === msg.id; })) {
                                messages.push(msg);
                                renderMessages();
                                scrollToBottom();
                                updateChatLastMessage(chatId, msg);
                                if (msg.sender_id !== currentUser.id) {
                                    markMessageDelivered(msg.id);
                                }
                            }
                        })
                        .on('postgres_changes', {
                            event: 'UPDATE', schema: 'public', table: 'chats',
                            filter: 'id=eq.' + chatId
                        }, function(payload) {
                            const updated = payload.new;
                            if (currentChatData) {
                                Object.assign(currentChatData, updated);
                                renderChatHeader();
                                renderChatList();
                                updateInputVisibility();
                                updateInputPermission();
                            }
                        })
                        .on('postgres_changes', {
                            event: 'DELETE', schema: 'public', table: 'messages',
                            filter: 'chat_id=eq.' + chatId
                        }, function(payload) {
                            const deletedId = payload.old.id;
                            messages = messages.filter(function(m) { return m.id !== deletedId; });
                            renderMessages();
                            updateChatLastMessageAfterDelete(chatId);
                        })
                        .on('postgres_changes', {
                            event: 'UPDATE', schema: 'public', table: 'messages',
                            filter: 'chat_id=eq.' + chatId
                        }, function(payload) {
                            const updated = payload.new;
                            const idx = messages.findIndex(function(m) { return m.id === updated.id; });
                            if (idx !== -1) { messages[idx] = updated; renderMessages(); }
                        })
                        .subscribe();
                }
            };

            function updateInputVisibility() {
                if (!currentChatData) return;
                const isGroup = currentChatData.type === 'group';
                const isAdmin = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role === 'admin' || currentChatData.created_by === currentUser.id;
                if (isGroup && currentChatData.only_admins_can_send && !isAdmin) {
                    chatInputArea.classList.add('hidden');
                } else {
                    chatInputArea.classList.remove('hidden');
                }
            }

            function updateInputPermission() {
                if (!currentChatData) return;
                const msgEl = chatInputArea.querySelector('.no-chat-message');
                const isGroup = currentChatData.type === 'group';
                const isAdmin = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role === 'admin' || currentChatData.created_by === currentUser.id;
                if (isGroup && currentChatData.only_admins_can_send && !isAdmin) {
                    if (msgEl) msgEl.textContent = 'Apenas administradores podem enviar mensagens.';
                    return;
                }
                if (msgEl) msgEl.textContent = 'Arquivos permitidos: 0 B até 10 MB';
            }

            window.closeChatView = function() {
                if (window.innerWidth <= 768) chatListPanel.classList.remove('hidden');
                document.body.classList.remove('chat-open');
                if (chatSubscription) { try { chatSubscription.unsubscribe(); } catch (e) {} chatSubscription = null; }
                currentChatId = null;
                currentChatData = null;
                messages = [];
                window.closeInfoScreen();
                window.closeAddFriends();
                document.getElementById('cvName').textContent = 'Selecione uma conversa';
                document.getElementById('cvMembers').textContent = '';
                document.getElementById('cvAvatar').innerHTML = '<div class="fallback">U</div>';
                document.getElementById('chatMessages').innerHTML = `
                    <div class="empty-chat-state">
                        <i class="fas fa-comment-dots"></i>
                        <h3>Nenhuma mensagem ainda</h3>
                        <p>Selecione uma conversa ou inicie uma nova</p>
                        <button class="btn-start-chat" onclick="openNewChat()">
                            <i class="fas fa-plus"></i> Iniciar conversa
                        </button>
                    </div>
                `;
                chatInputArea.classList.remove('hidden');
                chatInputArea.classList.add('show-placeholder');
                const msgEl = chatInputArea.querySelector('.no-chat-message');
                if (msgEl) msgEl.textContent = 'Selecione uma conversa para enviar mensagens (arquivos até 10 MB)';
                const textarea = document.getElementById('chatInput');
                if (textarea) { textarea.disabled = true; textarea.value = ''; }
                const sendBtn = document.getElementById('sendBtn');
                if (sendBtn) sendBtn.disabled = true;
                window.clearMediaPreviews();
                cancelRecording();
            };

            function renderChatHeader() {
                if (!currentChatData) return;
                const isGroup = currentChatData.type === 'group';
                const name = isGroup ? currentChatData.name : getChatPartnerName(currentChatData);
                const photo = isGroup ? currentChatData.photo : getChatPartnerPhoto(currentChatData);
                const color = '#3b82f6';
                const initial = (name || 'U')[0].toUpperCase();
                const avatarEl = document.getElementById('cvAvatar');
                if (avatarEl) {
                    if (photo) avatarEl.innerHTML = '<img src="' + photo + '" alt="Avatar" />';
                    else avatarEl.innerHTML = '<div class="fallback" style="background:' + color + ';">' + initial + '</div>';
                }
                const nameEl = document.getElementById('cvName');
                const partner = !isGroup ? currentChatData._members?.find(function(m) { return m.user_id !== currentUser.id; }) : null;
                const partnerProfile = partner ? profileCache.get(partner.user_id) : null;
                if (nameEl) nameEl.innerHTML = '<span>' + escapeHtml(name) + '</span>' + (!isGroup ? getVerifiedBadgeHtml(partnerProfile) : '');
                document.getElementById('cvMembers').textContent = isGroup ? (currentChatData._members?.length || 0) + ' membros' : 'Conversa privada';
            }

            // ============================================================
            // INFO SCREEN & ADD FRIENDS
            // ============================================================
            window.openInfoScreen = function() {
                if (!currentChatData) return;
                window.closeAddFriends();
                infoScreen.classList.add('active');
                renderInfoScreenContent();
            };

            window.closeInfoScreen = function() {
                infoScreen.classList.remove('active');
            };

            window.openAddFriends = function() {
                if (!currentChatData || currentChatData.type !== 'group') {
                    showToast('Apenas grupos suportam adicionar membros.', 'warning');
                    return;
                }
                const canAdd = currentChatData.members_can_add !== false;
                if (!canAdd) {
                    const isAdmin = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role === 'admin' || currentChatData.created_by === currentUser.id;
                    if (!isAdmin) {
                        showToast('Apenas administradores podem adicionar membros.', 'warning');
                        return;
                    }
                }
                addFriendsScreen.classList.add('active');
                loadFriendsForAdd();
            };

            window.closeAddFriends = function() {
                addFriendsScreen.classList.remove('active');
            };

            async function loadFriendsForAdd() {
                const container = document.getElementById('addFriendsList');
                if (!container) return;
                if (isPreviewMode) {
                    container.innerHTML = '<div class="af-empty">Nenhum amigo disponível no momento.</div>';
                    return;
                }
                container.innerHTML = '<div class="af-empty">Carregando...</div>';
                try {
                    const result = await supabase.from('friends').select('friend_id').eq('user_id', currentUser.id);
                    if (result.error || !result.data || result.data.length === 0) {
                        container.innerHTML = '<div class="af-empty">Você não tem amigos disponíveis.</div>';
                        return;
                    }
                    const friendIds = result.data.map(function(f) { return f.friend_id; });
                    const memberIds = currentChatData._members.map(function(m) { return m.user_id; });
                    const available = friendIds.filter(function(id) { return !memberIds.includes(id); });
                    if (available.length === 0) {
                        container.innerHTML = '<div class="af-empty">Todos os seus amigos já estão no grupo.</div>';
                        return;
                    }
                    const profiles = await Promise.all(available.map(function(id) { return getProfileById(id); }));
                    const validProfiles = profiles.filter(function(p) { return p !== null; });
                    container.innerHTML = validProfiles.map(function(p) {
                        const avatar = p.avatar_url || null;
                        const color = p.avatar_color || '#3b82f6';
                        const initial = (p.full_name || 'U')[0].toUpperCase();
                        return `
                            <div class="af-item" data-user-id="${p.id}">
                                <div class="af-avatar">
                                    ${avatar ? '<img src="' + avatar + '" alt="Avatar" />' : '<div class="fallback" style="background:' + color + ';">' + initial + '</div>'}
                                </div>
                                <div class="af-name">${escapeHtml(p.full_name || 'Usuário')} <span style="font-size:12px;color:var(--text-secondary);">@${escapeHtml(p.username || 'usuario')}</span></div>
                                <button class="af-add-btn" onclick="addFriendToGroup('${p.id}')">Adicionar</button>
                            </div>
                        `;
                    }).join('');
                } catch (err) {
                    container.innerHTML = '<div class="af-empty">Erro ao carregar amigos.</div>';
                }
            }

            window.addFriendToGroup = async function(userId) {
                const profile = await getProfileById(userId);
                const newName = profile?.full_name || 'Usuário';
                const actorName = currentProfile?.full_name || 'Alguém';
                if (isPreviewMode) {
                    currentChatData._members.push({ user_id: userId, role: 'member' });
                    messages.push({
                        id: 'sys-' + Date.now(),
                        chat_id: currentChatId,
                        sender_id: currentUser.id,
                        content: newName + ' foi adicionado por ' + actorName,
                        system: true,
                        created_at: new Date().toISOString()
                    });
                    window.closeAddFriends();
                    renderChatHeader();
                    renderMessages();
                    showToast(newName + ' adicionado.', 'success');
                    return;
                }
                try {
                    await supabase.from('chat_members').insert({ chat_id: currentChatId, user_id: userId, role: 'member' });
                    await sendSystemMessage(newName + ' foi adicionado por ' + actorName);
                    currentChatData._members.push({ user_id: userId, role: 'member' });
                    showToast(newName + ' adicionado!', 'success');
                    window.closeAddFriends();
                    await loadChats();
                    if (currentChatId) {
                        renderChatHeader();
                        await loadMessages(currentChatId);
                        renderMessages();
                        scrollToBottom();
                        updateInputVisibility();
                    }
                } catch (e) {
                    showToast('Erro ao adicionar ' + newName, 'error');
                }
            };

            async function renderInfoScreenContent() {
                if (!currentChatData) return;
                const isGroup = currentChatData.type === 'group';
                let html = '';

                if (!isGroup) {
                    const partner = currentChatData._members.find(function(m) { return m.user_id !== currentUser.id; });
                    const profile = partner ? await getProfileById(partner.user_id) : null;
                    if (!profile) {
                        html = '<div style="padding:16px;color:var(--text-secondary);">Informações da conversa não disponíveis.</div>';
                        infoScreenContent.innerHTML = html;
                        return;
                    }
                    const avatar = profile.avatar_url || null;
                    const color = profile.avatar_color || '#3b82f6';
                    const initial = (profile.full_name || 'U')[0].toUpperCase();
                    html = `
                        <div class="info-profile-card">
                            <div class="profile-avatar">
                                ${avatar ? '<img src="' + avatar + '" alt="Avatar" />' : '<div class="fallback" style="background:' + color + ';">' + initial + '</div>'}
                            </div>
                            <div class="profile-name">${escapeHtml(profile.full_name || 'Usuário')}${getVerifiedBadgeHtml(profile)}</div>
                            <div class="profile-username">@${escapeHtml(profile.username || 'usuario')}</div>
                            <div class="profile-status"><i class="fas fa-circle" style="font-size:10px;margin-right:4px;"></i>Disponível</div>
                        </div>
                        <section class="info-section-block">
                            <div class="info-section-title">Arquivos compartilhados</div>
                            <div id="infoFileListPrivate">Carregando...</div>
                        </section>
                    `;
                    infoScreenContent.innerHTML = html;
                    await loadPrivateFiles();
                    return;
                }

                html = `
                    <div class="info-profile-card">
                        <div class="profile-avatar">
                            ${currentChatData.photo ? '<img src="' + currentChatData.photo + '" alt="Grupo" />' : '<div class="fallback"><i class="fas fa-users"></i></div>'}
                        </div>
                        <div class="profile-name">${escapeHtml(currentChatData.name || 'Grupo')}</div>
                        ${currentChatData.description ? '<div style="font-size:14px;color:var(--text-secondary);text-align:center;margin-top:4px;">' + escapeHtml(currentChatData.description) + '</div>' : ''}
                        <div style="font-size:13px;color:var(--text-secondary);margin-top:4px;">${currentChatData._members?.length || 0} membros</div>
                        <button class="btn-profile" onclick="openAddFriends()" style="margin-top:10px;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:#ffffff;border:none;border-radius:30px;padding:10px 20px;font-size:14px;cursor:pointer;display:flex;align-items:center;gap:8px;box-shadow:0 4px 16px var(--accent-glow);font-family:var(--font);font-weight:600;">
                            <i class="fas fa-plus"></i> Adicionar amigos
                        </button>
                    </div>
                    <section class="info-section-block info-members-section">
                        <div class="info-section-title">Membros</div>
                        <div id="infoMemberList">Carregando...</div>
                    </section>
                    <section class="info-section-block info-files-section">
                        <div class="info-section-title">Arquivos compartilhados</div>
                        <div id="infoFileListGroup">Carregando...</div>
                    </section>
                `;

                const isOwner = currentChatData.created_by === currentUser.id;
                const myRole = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role;
                const canManage = isOwner || myRole === 'admin';
                if (canManage) {
                    html += `
                        <div class="info-actions-block" style="margin-top: 20px; display: flex; gap: 10px; flex-wrap: wrap;">
                            <button onclick="closeGroup('${currentChatData.id}')" style="background:var(--danger-soft);border:1px solid var(--danger);color:var(--danger);border-radius:30px;padding:10px 20px;cursor:pointer;font-family:var(--font);font-weight:600;display:flex;align-items:center;gap:8px;">
                                <i class="fas fa-times-circle"></i> Fechar grupo
                            </button>
                            <button onclick="leaveGroup('${currentChatData.id}')" style="background:var(--warning-soft);border:1px solid var(--warning);color:var(--warning);border-radius:30px;padding:10px 20px;cursor:pointer;font-family:var(--font);font-weight:600;display:flex;align-items:center;gap:8px;">
                                <i class="fas fa-sign-out-alt"></i> Sair do grupo
                            </button>
                        </div>
                    `;
                } else {
                    html += `
                        <div class="info-actions-block" style="margin-top: 20px;">
                            <button onclick="leaveGroup('${currentChatData.id}')" style="background:var(--warning-soft);border:1px solid var(--warning);color:var(--warning);border-radius:30px;padding:10px 20px;cursor:pointer;font-family:var(--font);font-weight:600;display:flex;align-items:center;gap:8px;">
                                <i class="fas fa-sign-out-alt"></i> Sair do grupo
                            </button>
                        </div>
                    `;
                }

                infoScreenContent.innerHTML = html;
                await renderGroupMembersInfo();
                await loadGroupFilesInfo();
            }

            async function renderGroupMembersInfo() {
                if (!currentChatData || currentChatData.type !== 'group') return;
                const container = document.getElementById('infoMemberList');
                if (!container) return;
                const memberList = currentChatData._members || [];
                const profiles = await Promise.all(memberList.map(function(m) { return getProfileById(m.user_id); }));
                const isOwner = currentChatData.created_by === currentUser.id;
                const myRole = memberList.find(function(m) { return m.user_id === currentUser.id; })?.role;
                const isAdmin = isOwner || myRole === 'admin';

                container.innerHTML = memberList.map(function(member, idx) {
                    const p = profiles[idx] || { id: member.user_id, full_name: 'Usuário', avatar_color: '#3b82f6' };
                    const avatar = p.avatar_url || null;
                    const color = p.avatar_color || '#3b82f6';
                    const initial = (p.full_name || 'U')[0].toUpperCase();
                    const isCreator = currentChatData.created_by === p.id;
                    const role = member?.role || 'member';
                    const canRemove = isAdmin && p.id !== currentUser.id;
                    const canPromote = isAdmin && role === 'member' && p.id !== currentUser.id;
                    const canDemote = isAdmin && role === 'admin' && p.id !== currentUser.id && !isCreator;

                    return `
                        <div class="info-member">
                            <div class="im-avatar">
                                ${avatar ? '<img src="' + avatar + '" alt="Avatar" />' : '<div class="fallback" style="background:' + color + ';">' + initial + '</div>'}
                            </div>
                            <div class="im-name">
                                ${escapeHtml(p.full_name || 'Usuário')}${getVerifiedBadgeHtml(p)}
                                ${isCreator ? '<span class="owner-tag">Criador</span>' : ''}
                                ${role === 'admin' && !isCreator ? '<span class="admin-tag">Admin</span>' : ''}
                            </div>
                            <div class="im-actions">
                                ${canRemove ? '<button class="btn-remove" onclick="removeMemberInfo(\'' + p.id + '\')" title="Remover"><i class="fas fa-user-minus"></i></button>' : ''}
                                ${canPromote ? '<button class="btn-promote" onclick="promoteMemberInfo(\'' + p.id + '\')" title="Promover a admin"><i class="fas fa-user-cog"></i></button>' : ''}
                                ${canDemote ? '<button class="btn-demote" onclick="demoteMemberInfo(\'' + p.id + '\')" title="Despromover"><i class="fas fa-user-times"></i></button>' : ''}
                            </div>
                        </div>
                    `;
                }).join('');
            }

            window.removeMemberInfo = async function(userId) {
                if (!currentChatData || currentChatData.type !== 'group') return;
                const isAdmin = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role === 'admin' || currentChatData.created_by === currentUser.id;
                if (!isAdmin) { showToast('Apenas administradores podem remover membros.', 'error'); return; }
                if (userId === currentUser.id) { showToast('Você não pode remover a si mesmo.', 'warning'); return; }
                const profile = await getProfileById(userId);
                const name = profile?.full_name || 'Usuário';
                const actorName = currentProfile?.full_name || 'Alguém';
                const confirmed = await showConfirm('Remover membro', 'Remover ' + name + ' do grupo?');
                if (!confirmed) return;

                if (isPreviewMode) {
                    currentChatData._members = currentChatData._members.filter(function(m) { return m.user_id !== userId; });
                    await renderInfoScreenContent();
                    renderChatHeader();
                    showToast(name + ' removido.', 'success');
                    return;
                }

                try {
                    await supabase.from('chat_members').delete().eq('chat_id', currentChatId).eq('user_id', userId);
                    await sendSystemMessage(name + ' foi removido por ' + actorName);
                    currentChatData._members = currentChatData._members.filter(function(m) { return m.user_id !== userId; });
                    await renderInfoScreenContent();
                    renderChatHeader();
                    await loadChats();
                    if (currentChatId) { await loadMessages(currentChatId); renderMessages(); }
                    showToast(name + ' removido.', 'success');
                } catch (error) {
                    showToast('Erro ao remover membro.', 'error');
                }
            };

            window.promoteMemberInfo = async function(userId) {
                if (!currentChatData || currentChatData.type !== 'group') return;
                const isAdmin = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role === 'admin' || currentChatData.created_by === currentUser.id;
                if (!isAdmin) { showToast('Apenas administradores podem promover.', 'error'); return; }
                const profile = await getProfileById(userId);
                const name = profile?.full_name || 'Usuário';
                const actorName = currentProfile?.full_name || 'Alguém';
                const confirmed = await showConfirm('Promover membro', 'Promover ' + name + ' a administrador?');
                if (!confirmed) return;

                if (isPreviewMode) {
                    const member = currentChatData._members.find(function(m) { return m.user_id === userId; });
                    if (member) member.role = 'admin';
                    await renderInfoScreenContent();
                    showToast(name + ' promovido.', 'success');
                    return;
                }

                try {
                    await supabase.from('chat_members').update({ role: 'admin' }).eq('chat_id', currentChatId).eq('user_id', userId);
                    await sendSystemMessage(name + ' foi promovido a administrador por ' + actorName);
                    const member = currentChatData._members.find(function(m) { return m.user_id === userId; });
                    if (member) member.role = 'admin';
                    await renderInfoScreenContent();
                    await loadChats();
                    if (currentChatId) { await loadMessages(currentChatId); renderMessages(); }
                    showToast(name + ' promovido.', 'success');
                } catch (error) {
                    showToast('Erro ao promover.', 'error');
                }
            };

            window.demoteMemberInfo = async function(userId) {
                if (!currentChatData || currentChatData.type !== 'group') return;
                const isAdmin = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role === 'admin' || currentChatData.created_by === currentUser.id;
                if (!isAdmin) { showToast('Apenas administradores podem despromover.', 'error'); return; }
                if (currentChatData.created_by === userId) { showToast('Não é possível despromover o criador.', 'warning'); return; }
                const profile = await getProfileById(userId);
                const name = profile?.full_name || 'Usuário';
                const actorName = currentProfile?.full_name || 'Alguém';
                const confirmed = await showConfirm('Despromover membro', 'Despromover ' + name + ' a membro?');
                if (!confirmed) return;

                if (isPreviewMode) {
                    const member = currentChatData._members.find(function(m) { return m.user_id === userId; });
                    if (member) member.role = 'member';
                    await renderInfoScreenContent();
                    showToast(name + ' despromovido.', 'success');
                    return;
                }

                try {
                    await supabase.from('chat_members').update({ role: 'member' }).eq('chat_id', currentChatId).eq('user_id', userId);
                    await sendSystemMessage(name + ' foi despromovido a membro por ' + actorName);
                    const member = currentChatData._members.find(function(m) { return m.user_id === userId; });
                    if (member) member.role = 'member';
                    await renderInfoScreenContent();
                    await loadChats();
                    if (currentChatId) { await loadMessages(currentChatId); renderMessages(); }
                    showToast(name + ' despromovido.', 'success');
                } catch (error) {
                    showToast('Erro ao despromover.', 'error');
                }
            };

            async function sendSystemMessage(content) {
                if (!currentChatId || isPreviewMode) return;
                try {
                    await supabase.from('messages').insert({
                        chat_id: currentChatId,
                        sender_id: currentUser.id,
                        content: content,
                        system: true,
                        media_url: null,
                        media_type: null,
                        read_at: new Date().toISOString()
                    });
                } catch (e) {}
            }

            // ============================================================
            // ARQUIVOS COMPARTILHADOS
            // ============================================================
            function renderSharedFilesList(container, items) {
                if (!container) return;
                if (!items || items.length === 0) {
                    container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:13px;">Nenhum arquivo compartilhado.</div>';
                    return;
                }
                container.innerHTML = items.map(function(msg) {
                    const isImage = msg.media_type === 'image';
                    const isVideo = msg.media_type === 'video';
                    const name = msg.file_name || (msg.media_url ? msg.media_url.split('/').pop() : 'Arquivo');
                    const sender = msg.sender_id ? getSenderName(msg.sender_id) : 'Sistema';
                    const time = new Date(msg.created_at).toLocaleString('pt-BR');
                    return `
                        <div class="info-file-item" style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--border);">
                            <div class="file-thumb" style="width:44px;height:44px;border-radius:8px;overflow:hidden;flex-shrink:0;background:var(--surface-soft);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;">
                                ${isImage ? '<img src="' + msg.media_url + '" style="width:100%;height:100%;object-fit:cover;" />' :
                                isVideo ? '<video src="' + msg.media_url + '#t=0.1" muted preload="metadata" style="width:100%;height:100%;object-fit:cover;"></video>' :
                                '<i class="fas fa-file" style="color:var(--accent);font-size:18px;"></i>'}
                            </div>
                            <div class="file-info" style="flex:1;min-width:0;">
                                <div class="file-name" style="font-size:14px;color:var(--text);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(name)}</div>
                                <div class="file-meta" style="font-size:12px;color:var(--text-secondary);">${escapeHtml(sender)} · ${time}</div>
                            </div>
                            ${msg.media_url ? '<a class="msg-file-download-btn" href="' + msg.media_url + '" download="' + escapeHtml(name) + '" title="Baixar arquivo"><i class="fas fa-download"></i></a>' : ''}
                        </div>
                    `;
                }).join('');
            }

            async function loadPrivateFiles() {
                const container = document.getElementById('infoFileListPrivate');
                if (!container) return;
                if (isPreviewMode) {
                    const shared = messages.filter(function(m) { return !!m.media_url; });
                    renderSharedFilesList(container, shared);
                    return;
                }
                if (!currentChatId) {
                    renderSharedFilesList(container, []);
                    return;
                }
                container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner"></i></div>';
                try {
                    const result = await supabase.from('messages').select('*').eq('chat_id', currentChatId).not('media_url', 'is', null).order('created_at', { ascending: false });
                    if (result.error) throw result.error;
                    renderSharedFilesList(container, result.data || []);
                } catch (err) {
                    renderSharedFilesList(container, []);
                }
            }

            async function loadGroupFilesInfo() {
                const container = document.getElementById('infoFileListGroup');
                if (!container) return;
                if (isPreviewMode) {
                    const shared = messages.filter(function(m) { return !!m.media_url; });
                    renderSharedFilesList(container, shared);
                    return;
                }
                if (!currentChatId) {
                    renderSharedFilesList(container, []);
                    return;
                }
                container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner"></i></div>';
                try {
                    const result = await supabase.from('messages').select('*').eq('chat_id', currentChatId).not('media_url', 'is', null).order('created_at', { ascending: false });
                    if (result.error) throw result.error;
                    renderSharedFilesList(container, result.data || []);
                } catch (err) {
                    renderSharedFilesList(container, []);
                }
            }

            // ============================================================
            // EDITAR GRUPO / DELETAR / SAIR
            // ============================================================
            window.openEditGroup = function(chatId) {
                const chat = chats.find(function(c) { return c.id === chatId; });
                if (!chat || chat.type !== 'group') return;
                if (chat._myRole !== 'owner' && chat._myRole !== 'admin') {
                    showToast('Apenas administradores podem editar o grupo.', 'warning');
                    return;
                }
                document.getElementById('editGroupNameInput').value = chat.name || '';
                document.getElementById('editGroupDescInput').value = chat.description || '';
                const toggleAdm = document.getElementById('editOnlyAdminsToggle');
                if (chat.only_admins_can_send) toggleAdm.classList.add('active'); else toggleAdm.classList.remove('active');
                const toggleAdd = document.getElementById('editMembersAddToggle');
                if (chat.members_can_add !== false) toggleAdd.classList.add('active'); else toggleAdd.classList.remove('active');
                const preview = document.getElementById('editGroupAvatarPreview');
                if (chat.photo) preview.innerHTML = '<img src="' + chat.photo + '" alt="Foto do grupo" />';
                else preview.innerHTML = '<div class="fallback"><i class="fas fa-users"></i></div>';
                editGroupAvatarFile = null;
                document.getElementById('editGroupModal').classList.add('active');
                document.getElementById('editGroupBtn').dataset.chatId = chatId;
            };

            window.toggleOnlyAdminsSwitch = function() { document.getElementById('editOnlyAdminsToggle').classList.toggle('active'); };
            window.toggleMembersAddSwitch = function() { document.getElementById('editMembersAddToggle').classList.toggle('active'); };

            const editGroupAvatarInput = document.getElementById('editGroupAvatarInput');
            if (editGroupAvatarInput) {
                editGroupAvatarInput.addEventListener('change', function(e) {
                    const file = e.target.files[0];
                    if (!file) return;
                    if (!file.type.startsWith('image/')) { showToast('Selecione uma imagem.', 'warning'); this.value = ''; return; }
                    if (file.size > MAX_FILE_BYTES) { showToast('A imagem deve ter no máximo 10 MB.', 'warning'); this.value = ''; return; }
                    editGroupAvatarFile = file;
                    const reader = new FileReader();
                    reader.onload = function(ev) {
                        const preview = document.getElementById('editGroupAvatarPreview');
                        if (preview) preview.innerHTML = '<img src="' + ev.target.result + '" alt="Grupo" />';
                    };
                    reader.readAsDataURL(file);
                });
            }

            window.submitEditGroup = async function() {
                const chatId = document.getElementById('editGroupBtn').dataset.chatId;
                const chat = chats.find(function(c) { return c.id === chatId; });
                if (!chat) return;
                const name = document.getElementById('editGroupNameInput').value.trim();
                const description = document.getElementById('editGroupDescInput').value.trim();
                const onlyAdmins = document.getElementById('editOnlyAdminsToggle').classList.contains('active');
                const membersCanAdd = document.getElementById('editMembersAddToggle').classList.contains('active');
                if (!name) { showToast('O nome do grupo é obrigatório.', 'warning'); return; }

                const btn = document.getElementById('editGroupBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...';

                try {
                    let photoUrl = chat.photo;
                    if (editGroupAvatarFile && !isPreviewMode) {
                        const fileExt = editGroupAvatarFile.name.split('.').pop();
                        const fileName = 'group-' + Date.now() + '.' + fileExt;
                        const uploadResult = await supabase.storage.from('group_avatars').upload(fileName, editGroupAvatarFile, { cacheControl: '3600' });
                        if (!uploadResult.error) {
                            const urlResult = supabase.storage.from('group_avatars').getPublicUrl(fileName);
                            photoUrl = urlResult.data.publicUrl;
                        }
                    } else if (editGroupAvatarFile && isPreviewMode) {
                        photoUrl = URL.createObjectURL(editGroupAvatarFile);
                    }

                    if (!isPreviewMode) {
                        const updates = { name: name, description: description || null, photo: photoUrl, only_admins_can_send: onlyAdmins, members_can_add: membersCanAdd };
                        const updateResult = await supabase.from('chats').update(updates).eq('id', chatId);
                        if (updateResult.error) throw updateResult.error;
                        await sendSystemMessage(currentProfile.full_name + ' editou o grupo');
                    }

                    chat.name = name;
                    chat.description = description || null;
                    chat.photo = photoUrl;
                    chat.only_admins_can_send = onlyAdmins;
                    chat.members_can_add = membersCanAdd;

                    window.closeModal('editGroupModal');
                    renderChatList();
                    if (currentChatId === chatId) {
                        currentChatData = chat;
                        renderChatHeader();
                        if (infoScreen.classList.contains('active')) renderInfoScreenContent();
                        updateInputVisibility();
                        updateInputPermission();
                    }
                    showToast('Grupo atualizado!', 'success');
                } catch (error) {
                    showToast('Erro ao atualizar grupo.', 'error');
                }
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-save"></i> Salvar alterações';
            };

            window.deleteChat = async function(chatId) {
                const chat = chats.find(function(c) { return c.id === chatId; });
                if (!chat) return;
                const isGroup = chat.type === 'group';
                const confirmMsg = isGroup
                    ? 'Tem certeza que deseja sair do grupo? Você não receberá mais mensagens.'
                    : 'Tem certeza que deseja apagar esta conversa? Esta ação não pode ser desfeita.';
                const confirmed = await showConfirm('Confirmar', confirmMsg);
                if (!confirmed) return;

                if (isPreviewMode) {
                    chats = chats.filter(function(c) { return c.id !== chatId; });
                    if (currentChatId === chatId) window.closeChatView();
                    renderChatList();
                    showToast(isGroup ? 'Você saiu do grupo.' : 'Conversa apagada.', 'success');
                    return;
                }

                try {
                    if (isGroup) {
                        await sendSystemMessage(currentProfile.full_name + ' saiu do grupo');
                        await supabase.from('chat_members').delete().eq('chat_id', chatId).eq('user_id', currentUser.id);
                    } else {
                        await supabase.from('chat_members').delete().eq('chat_id', chatId);
                        await supabase.from('chats').delete().eq('id', chatId);
                    }
                    if (currentChatId === chatId) window.closeChatView();
                    await loadChats();
                    showToast(isGroup ? 'Você saiu do grupo.' : 'Conversa apagada.', 'success');
                } catch (error) {
                    showToast('Erro ao executar ação.', 'error');
                }
            };

            window.closeGroup = async function(chatId) {
                const confirmed = await showConfirm('Fechar grupo', 'Tem certeza que deseja fechar este grupo? Todos os membros serão removidos e o grupo será excluído permanentemente.');
                if (!confirmed) return;
                if (isPreviewMode) {
                    chats = chats.filter(function(c) { return c.id !== chatId; });
                    if (currentChatId === chatId) window.closeChatView();
                    renderChatList();
                    showToast('Grupo fechado.', 'success');
                    return;
                }
                try {
                    await supabase.from('chat_members').delete().eq('chat_id', chatId);
                    await supabase.from('chats').delete().eq('id', chatId);
                    if (currentChatId === chatId) window.closeChatView();
                    await loadChats();
                    showToast('Grupo fechado.', 'success');
                } catch (e) {
                    showToast('Erro ao fechar grupo: ' + e.message, 'error');
                }
            };

            window.leaveGroup = async function(chatId) {
                const confirmed = await showConfirm('Sair do grupo', 'Deseja realmente sair do grupo?');
                if (!confirmed) return;
                if (isPreviewMode) {
                    chats = chats.filter(function(c) { return c.id !== chatId; });
                    if (currentChatId === chatId) window.closeChatView();
                    renderChatList();
                    showToast('Você saiu do grupo.', 'success');
                    return;
                }
                try {
                    await sendSystemMessage(currentProfile.full_name + ' saiu do grupo');
                    await supabase.from('chat_members').delete().eq('chat_id', chatId).eq('user_id', currentUser.id);
                    if (currentChatId === chatId) window.closeChatView();
                    await loadChats();
                    showToast('Você saiu do grupo.', 'success');
                } catch (e) {
                    showToast('Erro ao sair do grupo: ' + e.message, 'error');
                }
            };

            // ============================================================
            // MENSAGENS
            // ============================================================
            async function loadMessages(chatId) {
                messages = [];
                if (isPreviewMode) {
                    renderMessages();
                    return;
                }
                try {
                    const result = await supabase
                        .from('messages')
                        .select('*')
                        .eq('chat_id', chatId)
                        .order('created_at', { ascending: true })
                        .limit(200);
                    if (result.error) return;
                    messages = result.data || [];
                    renderMessages();
                } catch (err) {}
            }

            function renderMessages() {
                if (!chatMessagesEl) return;
                if (messages.length === 0) {
                    chatMessagesEl.innerHTML = `
                        <div class="empty-chat-state">
                            <i class="fas fa-comment-dots"></i>
                            <h3>Nenhuma mensagem ainda</h3>
                            <p>Seja o primeiro a enviar uma mensagem ou arquivo (até 10 MB).</p>
                        </div>
                    `;
                    return;
                }

                let html = '';
                let lastDate = null;

                for (let i = 0; i < messages.length; i++) {
                    const msg = messages[i];
                    const msgDate = new Date(msg.created_at).toLocaleDateString('pt-BR');

                    if (msgDate !== lastDate) {
                        html += '<div class="message-date-divider">' + msgDate + '</div>';
                        lastDate = msgDate;
                    }

                    const isSystem = msg.system === true;
                    const isSent = msg.sender_id === currentUser.id;

                    if (isSystem) {
                        html += `
                            <div class="message-item system-msg">
                                <div class="msg-bubble">
                                    <div class="msg-system">${escapeHtml(msg.content || '')}</div>
                                </div>
                            </div>
                        `;
                        continue;
                    }

                    const senderProfile = msg.sender_id ? profileCache.get(msg.sender_id) : null;
                    const senderName = senderProfile ? senderProfile.full_name || 'Usuário' : 'Usuário';
                    const avatarUrl = senderProfile ? senderProfile.avatar_url : null;
                    const avatarColor = senderProfile ? senderProfile.avatar_color || '#3b82f6' : '#3b82f6';
                    const initial = (senderName || 'U')[0].toUpperCase();

                    const displayCaption = getDisplayCaption(msg);

                    let mediaHtml = '';
                    if (msg.media_url) {
                        const safeTitle = escapeHtml(msg.file_name || (msg.media_type === 'video' ? 'Vídeo' : 'Imagem'));
                        if (msg.media_type === 'image') {
                            mediaHtml = `
                                <div class="msg-media-wrapper">
                                    <div class="msg-media-item" onclick="openMediaViewer('${msg.media_url}', 'image', '${safeTitle}')">
                                        <img src="${msg.media_url}" alt="Imagem" loading="lazy" />
                                    </div>
                                </div>
                            `;
                        } else if (msg.media_type === 'video') {
                            const dur = msg.audio_duration ? formatDuration(msg.audio_duration) : '';
                            mediaHtml = `
                                <div class="msg-media-wrapper">
                                    <div class="msg-media-item">
                                        <div class="video-thumb" onclick="openMediaViewer('${msg.media_url}', 'video', '${safeTitle}')">
                                            <video src="${msg.media_url}#t=0.1" preload="metadata" muted playsinline></video>
                                            <div class="play-overlay">
                                                <div class="play-btn-large"><i class="fas fa-play"></i></div>
                                            </div>
                                            ${dur ? '<div class="video-duration">' + dur + '</div>' : ''}
                                        </div>
                                    </div>
                                </div>
                            `;
                        } else if (msg.media_type === 'audio') {
                            const audioId = 'audio-' + msg.id;
                            const dur2 = msg.audio_duration ? formatDuration(msg.audio_duration) : '0:00';
                            mediaHtml = `
                                <div class="msg-audio" id="${audioId}">
                                    <button onclick="playChatAudio('${msg.media_url}', '${audioId}')"><i class="fas fa-play"></i></button>
                                    <div class="audio-wave">${Array(15).fill('<span></span>').join('')}</div>
                                    <span class="audio-dur">${dur2}</span>
                                </div>
                            `;
                        } else if (msg.media_type === 'file') {
                            const fileName = msg.file_name || extractFileNameFromUrl(msg.media_url) || 'Arquivo';
                            const formatMeta = getFileFormatMeta(fileName);
                            const fileSizeText = (typeof msg.file_size === 'number' && msg.file_size > 0)
                                ? formatFileSize(msg.file_size)
                                : '';
                            mediaHtml = `
                                <div class="msg-file-card">
                                    <div class="msg-file-icon" style="background:${formatMeta.gradient};">
                                        <i class="fas ${formatMeta.icon}"></i>
                                    </div>
                                    <div class="msg-file-details">
                                        <div class="msg-file-name" title="${escapeHtml(fileName)}">${escapeHtml(fileName)}</div>
                                        <div class="msg-file-size">
                                            <span class="msg-file-badge">${escapeHtml(formatMeta.label)}</span>${fileSizeText ? escapeHtml(fileSizeText) : ''}
                                        </div>
                                    </div>
                                    ${!isSent ? `
                                        <button type="button" class="msg-file-download-btn" onclick="event.stopPropagation();downloadFileDirect('${msg.media_url}', '${escapeHtml(fileName).replace(/'/g, "\\'")}')" title="Baixar arquivo">
                                            <i class="fas fa-download"></i>
                                        </button>
                                    ` : ''}
                                </div>
                            `;
                        }
                    }

                    const timeStr = new Date(msg.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                    const isEdited = !!msg.edited_at;

                    let statusHtml = '';
                    if (isSent && !msg.system) {
                        if (msg.read_at) statusHtml = '<span class="msg-status read"><i class="fas fa-check-double"></i></span>';
                        else statusHtml = '<span class="msg-status sent"><i class="fas fa-check"></i></span>';
                    }

                    let actionsHtml = '';
                    if (isSent && !msg.system) {
                        if (displayCaption) {
                            actionsHtml = `
                                <div class="message-actions-wrapper">
                                    <button class="menu-trigger" onclick="toggleMessageMenu(this)"><i class="fas fa-ellipsis-v"></i></button>
                                    <div class="dropdown-menu">
                                        <button onclick="editMessage('${msg.id}')">Editar</button>
                                        <button class="danger" onclick="deleteMessage('${msg.id}')">Excluir</button>
                                    </div>
                                </div>
                            `;
                        } else {
                            actionsHtml = `
                                <div class="message-actions-wrapper">
                                    <button class="menu-trigger" onclick="toggleMessageMenu(this)"><i class="fas fa-ellipsis-v"></i></button>
                                    <div class="dropdown-menu">
                                        <button class="danger" onclick="deleteMessage('${msg.id}')">Excluir</button>
                                    </div>
                                </div>
                            `;
                        }
                    }

                    html += `
                        <div class="message-item ${isSent ? 'sent' : 'received'}">
                            ${actionsHtml}
                            <div class="msg-avatar">
                                ${avatarUrl ? '<img src="' + avatarUrl + '" alt="Avatar" />' : '<div class="fallback" style="background:' + avatarColor + ';">' + initial + '</div>'}
                            </div>
                            <div class="msg-bubble">
                                ${!isSent && currentChatData?.type === 'group' ? '<div class="msg-sender">' + escapeHtml(senderName) + '</div>' : ''}
                                ${displayCaption ? '<div class="msg-text' + (isEdited ? ' edited' : '') + '">' + escapeHtml(displayCaption) + (isEdited ? ' (editado)' : '') + '</div>' : ''}
                                ${mediaHtml}
                                <div class="msg-time">
                                    ${timeStr}
                                    ${statusHtml}
                                </div>
                            </div>
                        </div>
                    `;
                }

                chatMessagesEl.innerHTML = html;
            }

            window.playChatAudio = function(url, containerId) {
                const container = document.getElementById(containerId);
                if (!container) return;
                const btn = container.querySelector('button');
                const wave = container.querySelectorAll('.audio-wave span');
                if (btn.dataset.playing === 'true') {
                    if (window._chatAudio) { window._chatAudio.pause(); window._chatAudio = null; }
                    btn.dataset.playing = 'false';
                    btn.innerHTML = '<i class="fas fa-play"></i>';
                    wave.forEach(function(w) { w.classList.remove('active'); });
                    return;
                }
                const audio = new Audio(url);
                window._chatAudio = audio;
                audio.onplay = function() {
                    btn.dataset.playing = 'true';
                    btn.innerHTML = '<i class="fas fa-pause"></i>';
                    if (window._waveInterval) clearInterval(window._waveInterval);
                    window._waveInterval = setInterval(function() {
                        wave.forEach(function(w) {
                            const h = 4 + Math.random() * 20;
                            w.style.height = h + 'px';
                            w.classList.toggle('active', h > 12);
                        });
                    }, 150);
                };
                audio.onpause = audio.onended = audio.onerror = function() {
                    btn.dataset.playing = 'false';
                    btn.innerHTML = '<i class="fas fa-play"></i>';
                    if (window._waveInterval) { clearInterval(window._waveInterval); window._waveInterval = null; }
                    wave.forEach(function(w) { w.style.height = '3px'; w.classList.remove('active'); });
                    window._chatAudio = null;
                };
                audio.play().catch(function() {});
            };

            // ============================================================
            // ENVIAR MENSAGEM
            // ============================================================
            // ============================================================
            // ENVIAR MENSAGEM
            // ============================================================
            window.sendMessage = async function() {
                if (!currentChatId) {
                    showToast('Selecione uma conversa primeiro.', 'warning');
                    return;
                }
                if (currentChatData.type === 'group' && currentChatData.only_admins_can_send) {
                    const myRole = currentChatData._members.find(function(m) { return m.user_id === currentUser.id; })?.role;
                    if (myRole !== 'admin' && myRole !== 'owner') {
                        showToast('Apenas administradores podem enviar mensagens.', 'warning');
                        return;
                    }
                }
                const input = document.getElementById('chatInput');
                const content = input.value.trim();
                const mediaFiles = chatMediaFiles.slice();
                if (!content && mediaFiles.length === 0) return;
                
                const btn = document.getElementById('sendBtn');
                btn.disabled = true;
                
                try {
                    if (isPreviewMode) {
                        const nowIso = new Date().toISOString();
                        const primaryMedia = mediaFiles.length > 0 ? mediaFiles[0] : null;
                        const extraMedia = mediaFiles.length > 1 ? mediaFiles.slice(1) : [];
                        
                        if (primaryMedia) {
                            const combinedMsg = {
                                id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
                                chat_id: currentChatId,
                                sender_id: currentUser.id,
                                content: content || null,
                                media_url: primaryMedia.previewUrl,
                                media_type: primaryMedia.type,
                                file_name: primaryMedia.fileName || null,
                                file_size: typeof primaryMedia.fileSize === 'number' ? primaryMedia.fileSize : null,
                                audio_duration: primaryMedia.duration || null,
                                created_at: nowIso,
                                read_at: nowIso
                            };
                            messages.push(combinedMsg);
                            updateChatLastMessage(currentChatId, combinedMsg);
                        } else if (content) {
                            const textMsg = {
                                id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
                                chat_id: currentChatId,
                                sender_id: currentUser.id,
                                content: content,
                                media_url: null,
                                media_type: null,
                                created_at: nowIso,
                                read_at: nowIso
                            };
                            messages.push(textMsg);
                            updateChatLastMessage(currentChatId, textMsg);
                        }
                        
                        for (let i = 0; i < extraMedia.length; i++) {
                            const media = extraMedia[i];
                            const mediaMsg = {
                                id: 'msg-' + Date.now() + '-' + (i + 1) + '-' + Math.random().toString(36).slice(2, 6),
                                chat_id: currentChatId,
                                sender_id: currentUser.id,
                                content: null,
                                media_url: media.previewUrl,
                                media_type: media.type,
                                file_name: media.fileName || null,
                                file_size: typeof media.fileSize === 'number' ? media.fileSize : null,
                                audio_duration: media.duration || null,
                                created_at: nowIso,
                                read_at: nowIso
                            };
                            messages.push(mediaMsg);
                            updateChatLastMessage(currentChatId, mediaMsg);
                        }
                        
                        input.value = '';
                        input.style.height = 'auto';
                        chatMediaFiles = [];
                        renderMediaPreviews();
                        cancelRecording();
                        renderMessages();
                        scrollToBottom();
                        btn.disabled = false;
                        return;
                    }
                    
                    const uploadedMedia = [];
                    for (let i = 0; i < mediaFiles.length; i++) {
                        const media = mediaFiles[i];
                        let fileName;
                        if (media.file.name) {
                            const rawName = media.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
                            fileName = 'chat-' + currentChatId + '-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4) + '-' + rawName;
                        } else {
                            fileName = 'chat-' + currentChatId + '-audio-' + Date.now() + '.webm';
                        }
                        const uploadResult = await supabase.storage.from('chat_media').upload(fileName, media.file, { cacheControl: '3600' });
                        if (uploadResult.error) throw uploadResult.error;
                        const urlResult = supabase.storage.from('chat_media').getPublicUrl(fileName);
                        uploadedMedia.push({
                            url: urlResult.data.publicUrl,
                            type: media.type,
                            duration: media.duration || null,
                            fileName: media.fileName || fileName,
                            fileSize: typeof media.fileSize === 'number' ? media.fileSize : null
                        });
                    }
                    
                    if (uploadedMedia.length > 0) {
                        const firstMedia = uploadedMedia[0];
                        const safeDbMediaType = (firstMedia.type === 'image' || firstMedia.type === 'video' || firstMedia.type === 'audio') ?
                            firstMedia.type :
                            'file';
                        const encodedContent = content ?
                            (safeDbMediaType === 'file' && firstMedia.fileName ?
                                encodeFileCaption(firstMedia.fileName, content, firstMedia.fileSize) :
                                content) :
                            (safeDbMediaType === 'file' && firstMedia.fileName ?
                                encodeFileCaption(firstMedia.fileName, '', firstMedia.fileSize) :
                                null);
                        
                        let firstInsert = await supabase.from('messages').insert({
                            chat_id: currentChatId,
                            sender_id: currentUser.id,
                            content: encodedContent,
                            media_url: firstMedia.url,
                            media_type: safeDbMediaType,
                            audio_duration: firstMedia.duration,
                            read_at: null
                        });
                        
                        if (firstInsert.error && safeDbMediaType === 'file') {
                            firstInsert = await supabase.from('messages').insert({
                                chat_id: currentChatId,
                                sender_id: currentUser.id,
                                content: encodedContent || encodeFileCaption(firstMedia.fileName || 'Arquivo', '', firstMedia.fileSize),
                                media_url: firstMedia.url,
                                media_type: null,
                                audio_duration: firstMedia.duration,
                                read_at: null
                            });
                        }
                        
                        if (firstInsert.error) throw firstInsert.error;
                        
                        for (let j = 1; j < uploadedMedia.length; j++) {
                            const media2 = uploadedMedia[j];
                            const safeDbMediaType2 = (media2.type === 'image' || media2.type === 'video' || media2.type === 'audio') ?
                                media2.type :
                                'file';
                            const encodedExtraContent = safeDbMediaType2 === 'file' && media2.fileName ?
                                encodeFileCaption(media2.fileName, '', media2.fileSize) :
                                null;
                            
                            let insertResult2 = await supabase.from('messages').insert({
                                chat_id: currentChatId,
                                sender_id: currentUser.id,
                                content: encodedExtraContent,
                                media_url: media2.url,
                                media_type: safeDbMediaType2,
                                audio_duration: media2.duration,
                                read_at: null
                            });
                            
                            if (insertResult2.error && safeDbMediaType2 === 'file') {
                                insertResult2 = await supabase.from('messages').insert({
                                    chat_id: currentChatId,
                                    sender_id: currentUser.id,
                                    content: encodedExtraContent || encodeFileCaption(media2.fileName || 'Arquivo', '', media2.fileSize),
                                    media_url: media2.url,
                                    media_type: null,
                                    audio_duration: media2.duration,
                                    read_at: null
                                });
                            }
                            
                            if (insertResult2.error) throw insertResult2.error;
                        }
                    } else if (content) {
                        const insertResult = await supabase.from('messages').insert({
                            chat_id: currentChatId,
                            sender_id: currentUser.id,
                            content: content,
                            media_url: null,
                            media_type: null,
                            audio_duration: null,
                            read_at: null
                        });
                        if (insertResult.error) throw insertResult.error;
                    }
                    
                    await supabase.from('chats').update({ last_message_at: new Date().toISOString() }).eq('id', currentChatId);
                    
                    // 🔔 DISPARA O PUSH DA MENSAGEM
                    if (currentChatData && currentChatData.type !== 'group') {
                        const outroMembro = currentChatData._members.find(m => m.user_id !== currentUser.id);
                        if (outroMembro) {
                            window.ZonneNotif.mensagem(outroMembro.user_id, currentProfile, content || 'Enviou um anexo', currentChatId);
                        }
                    }
                    
                    input.value = '';
                    input.style.height = 'auto';
                    window.clearMediaPreviews();
                    cancelRecording();
                    
                    setTimeout(async function() {
                        await loadMessages(currentChatId);
                        scrollToBottom();
                        await loadChats();
                    }, 300);
                } catch (error) {
                    showToast('Erro ao enviar: ' + (error.message || 'Tente novamente.'), 'error');
                }
                btn.disabled = false;
            };

            function updateChatLastMessage(chatId, msg) {
                const chat = chats.find(function(c) { return c.id === chatId; });
                if (chat) {
                    chat._lastMessage = msg;
                    chat._unread = 0;
                    renderChatList();
                }
            }

            async function updateChatLastMessageAfterDelete(chatId) {
                if (isPreviewMode) {
                    const chat = chats.find(function(c) { return c.id === chatId; });
                    if (chat) {
                        chat._lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;
                        renderChatList();
                    }
                    return;
                }
                const result = await supabase.from('messages').select('*').eq('chat_id', chatId).order('created_at', { ascending: false }).limit(1);
                const chat = chats.find(function(c) { return c.id === chatId; });
                if (chat) {
                    chat._lastMessage = result.data && result.data.length > 0 ? result.data[0] : null;
                    renderChatList();
                }
            }

            function scrollToBottom() {
                setTimeout(function() {
                    if (chatMessagesEl) chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
                }, 100);
            }

            async function markMessageDelivered(messageId) {
                if (isPreviewMode) return;
                try {
                    await supabase.from('messages').update({ read_at: new Date().toISOString() }).eq('id', messageId).is('read_at', null);
                } catch (e) {}
            }

            async function markMessagesRead(chatId) {
                if (isPreviewMode) return;
                try {
                    const result = await supabase.from('messages').update({ read_at: new Date().toISOString() }).eq('chat_id', chatId).neq('sender_id', currentUser.id).is('read_at', null).select('id');
                    if (result.data && result.data.length > 0) {
                        for (let i = 0; i < result.data.length; i++) {
                            const idx = messages.findIndex(function(m) { return m.id === result.data[i].id; });
                            if (idx !== -1 && !messages[idx].read_at) messages[idx].read_at = new Date().toISOString();
                        }
                    }
                } catch (e) {}
            }

            window.toggleMessageMenu = function(btn) {
                const wrapper = btn.closest('.message-actions-wrapper');
                if (!wrapper) return;
                const isOpen = wrapper.classList.contains('open');
                document.querySelectorAll('.message-actions-wrapper').forEach(function(w) { w.classList.remove('open'); });
                if (!isOpen) wrapper.classList.add('open');
            };

            document.addEventListener('click', function(e) {
                if (!e.target.closest('.message-actions-wrapper')) {
                    document.querySelectorAll('.message-actions-wrapper').forEach(function(w) { w.classList.remove('open'); });
                }
                if (!e.target.closest('.chat-menu')) {
                    document.querySelectorAll('.chat-menu-dropdown').forEach(function(d) { d.style.display = 'none'; });
                }
            });

            window.editMessage = function(msgId) {
                const msg = messages.find(function(m) { return m.id === msgId; });
                if (!msg || msg.sender_id !== currentUser.id) return;
                editingMessageId = msgId;
                document.getElementById('editMessageInput').value = getDisplayCaption(msg);
                document.getElementById('editMessageModal').classList.add('active');
                document.querySelectorAll('.message-actions-wrapper').forEach(function(w) { w.classList.remove('open'); });
            };

            window.submitEditMessage = async function() {
                if (!editingMessageId) return;
                const newContent = document.getElementById('editMessageInput').value.trim();
                const msgObj = messages.find(function(m) { return m.id === editingMessageId; });
                const hasMedia = !!(msgObj && msgObj.media_url);
                if (!newContent && !hasMedia) { showToast('A mensagem não pode estar vazia.', 'warning'); return; }
                const btn = document.getElementById('editMessageBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...';

                const finalDbContent = (msgObj && msgObj.media_type === 'file' && msgObj.file_name)
                    ? encodeFileCaption(msgObj.file_name, newContent, msgObj.file_size)
                    : (newContent || null);

                try {
                    if (!isPreviewMode) {
                        const result = await supabase.from('messages').update({ content: finalDbContent, edited_at: new Date().toISOString() }).eq('id', editingMessageId).eq('sender_id', currentUser.id);
                        if (result.error) throw result.error;
                    }
                    const idx = messages.findIndex(function(m) { return m.id === editingMessageId; });
                    if (idx !== -1) {
                        messages[idx].content = finalDbContent;
                        messages[idx].edited_at = new Date().toISOString();
                        renderMessages();
                    }
                    window.closeModal('editMessageModal');
                    editingMessageId = null;
                    showToast('Mensagem editada.', 'success');
                } catch (error) {
                    showToast('Erro ao editar mensagem.', 'error');
                }
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-save"></i> Salvar';
            };

            window.deleteMessage = async function(msgId) {
                const confirmed = await showConfirm('Excluir mensagem', 'Tem certeza que deseja excluir esta mensagem?');
                if (!confirmed) return;
                try {
                    if (!isPreviewMode) {
                        const result = await supabase.from('messages').delete().eq('id', msgId).eq('sender_id', currentUser.id);
                        if (result.error) throw result.error;
                    }
                    messages = messages.filter(function(m) { return m.id !== msgId; });
                    renderMessages();
                    await updateChatLastMessageAfterDelete(currentChatId);
                    document.querySelectorAll('.message-actions-wrapper').forEach(function(w) { w.classList.remove('open'); });
                    showToast('Mensagem excluída.', 'success');
                } catch (error) {
                    showToast('Erro ao excluir mensagem.', 'error');
                }
            };

            // ============================================================
            // INPUT E ANEXOS (0 B ATÉ 10 MB)
            // ============================================================
            if (chatInput) {
                chatInput.addEventListener('input', function() {
                    this.style.height = 'auto';
                    this.style.height = Math.min(this.scrollHeight, 100) + 'px';
                });
                chatInput.addEventListener('keydown', function(e) {
                    if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        window.sendMessage();
                    }
                });
            }

            const fileInput = document.getElementById('chatFileInput');
            if (fileInput) {
                fileInput.addEventListener('change', function(e) {
                    const files = e.target.files;
                    if (!files || files.length === 0) return;

                    for (let i = 0; i < files.length; i++) {
                        const file = files[i];
                        if (file.size > MAX_FILE_BYTES) {
                            showToast('O arquivo "' + file.name + '" excede o limite máximo de 10 MB.', 'warning');
                            continue;
                        }

                        let type = 'file';
                        if (file.type && file.type.startsWith('image/')) {
                            type = 'image';
                        } else if (file.type && file.type.startsWith('video/')) {
                            type = 'video';
                        }

                        const previewUrl = URL.createObjectURL(file);
                        chatMediaFiles.push({
                            file: file,
                            type: type,
                            previewUrl: previewUrl,
                            fileName: file.name,
                            fileSize: file.size
                        });
                    }
                    renderMediaPreviews();
                    this.value = '';
                });
            }

            function renderMediaPreviews() {
                const container = document.getElementById('mediaPreview');
                if (!container) return;
                if (chatMediaFiles.length === 0) {
                    container.style.display = 'none';
                    container.innerHTML = '';
                    return;
                }
                container.style.display = 'flex';
                container.innerHTML = chatMediaFiles.map(function(media, index) {
                    const isImage = media.type === 'image';
                    const isAudio = media.type === 'audio';
                    const isVideo = media.type === 'video';
                    let content = '';
                    if (isImage) content = '<img src="' + media.previewUrl + '" alt="Preview" />';
                    else if (isVideo) content = '<video src="' + media.previewUrl + '#t=0.1" muted playsinline preload="metadata"></video>';
                    else if (isAudio) content = '<div class="audio-icon"><i class="fas fa-music"></i></div>';
                    else content = '<div class="file-icon-thumb"><i class="fas fa-file-alt"></i></div>';

                    let infoText = '';
                    if (isImage) infoText = media.fileName || 'Imagem';
                    else if (isVideo) infoText = media.fileName || 'Vídeo';
                    else if (isAudio) infoText = 'Áudio (' + formatDuration(media.duration || recordTimer) + ')';
                    else infoText = (media.fileName || 'Arquivo') + ' (' + formatFileSize(media.fileSize || 0) + ')';

                    return `
                        <div class="preview-item">
                            <div class="preview-thumb" ${isAudio ? 'onclick="playPreviewAudioInline(\'' + media.previewUrl + '\')"' : ''}>
                                ${content}
                            </div>
                            <span class="preview-info" title="${escapeHtml(infoText)}">${escapeHtml(infoText)}</span>
                            <button class="preview-remove" onclick="removeMediaPreview(${index})">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>
                    `;
                }).join('');
            }

            let inlinePreviewAudio = null;
            window.playPreviewAudioInline = function(url) {
                if (inlinePreviewAudio && !inlinePreviewAudio.paused) {
                    inlinePreviewAudio.pause();
                    inlinePreviewAudio = null;
                    return;
                }
                if (inlinePreviewAudio) { inlinePreviewAudio.pause(); inlinePreviewAudio = null; }
                inlinePreviewAudio = new Audio(url);
                inlinePreviewAudio.play().catch(function() {});
                inlinePreviewAudio.onended = function() { inlinePreviewAudio = null; };
                inlinePreviewAudio.onerror = function() {
                    showToast('Erro ao tocar áudio.', 'error');
                    inlinePreviewAudio = null;
                };
            };

            window.removeMediaPreview = function(index) {
                if (index >= 0 && index < chatMediaFiles.length) {
                    const media = chatMediaFiles[index];
                    if (media.previewUrl) URL.revokeObjectURL(media.previewUrl);
                    chatMediaFiles.splice(index, 1);
                    renderMediaPreviews();
                }
            };

            window.clearMediaPreviews = function() {
                chatMediaFiles.forEach(function(media) {
                    if (media.previewUrl) URL.revokeObjectURL(media.previewUrl);
                });
                chatMediaFiles = [];
                renderMediaPreviews();
            };

            // ============================================================
            // GRAVAÇÃO DE ÁUDIO
            // ============================================================
            function resizeCanvas() {
                if (!canvas) return;
                const parent = canvas.parentElement;
                if (!parent) return;
                const rect = parent.getBoundingClientRect();
                if (rect.width <= 0) return;
                canvas.width = Math.max(60, rect.width - 130);
                canvas.height = 40;
            }
            window.addEventListener('resize', resizeCanvas);

            async function startRecording() {
                if (isRecording) return;
                try {
                    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    audioContext = new (window.AudioContext || window.webkitAudioContext)();
                    analyser = audioContext.createAnalyser();
                    analyser.fftSize = 128;
                    const source = audioContext.createMediaStreamSource(stream);
                    source.connect(analyser);
                    dataArray = new Uint8Array(analyser.frequencyBinCount);
                    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
                    audioChunks = [];
                    mediaRecorder.ondataavailable = function(event) {
                        if (event.data.size > 0) audioChunks.push(event.data);
                    };
                    mediaRecorder.onstop = function() {
                        const blob = new Blob(audioChunks, { type: 'audio/webm' });
                        if (blob.size > 0 && blob.size <= MAX_FILE_BYTES) {
                            audioBlob = blob;
                            audioUrl = URL.createObjectURL(blob);
                            chatMediaFiles.push({
                                file: blob,
                                type: 'audio',
                                previewUrl: audioUrl,
                                duration: recordTimer,
                                fileSize: blob.size
                            });
                            renderMediaPreviews();
                        }
                        finishRecording();
                    };
                    mediaRecorder.start(1000);
                    isRecording = true;
                    isPaused = false;
                    recordTimer = 0;
                    chatInput.style.display = 'none';
                    recorderView.classList.add('active');
                    audioRecordBtn.style.display = 'none';
                    resizeCanvas();
                    recorderPause.innerHTML = '<i class="fas fa-pause"></i>';
                    recorderPause.classList.remove('paused');
                    recorderPause.classList.add('recording');
                    recorderTimer.textContent = '0:00';
                    if (timerInterval) clearInterval(timerInterval);
                    timerInterval = setInterval(function() {
                        if (!isPaused && isRecording) {
                            recordTimer++;
                            const mins = Math.floor(recordTimer / 60);
                            const secs = recordTimer % 60;
                            recorderTimer.textContent = mins + ':' + secs.toString().padStart(2, '0');
                            if (recordTimer >= 120) {
                                stopRecording();
                                showToast('Limite de 2 minutos atingido.', 'warning');
                            }
                        }
                    }, 1000);
                    drawWave();
                } catch (err) {
                    showToast('Não foi possível acessar o microfone.', 'error');
                }
            }

            function drawWave() {
                if (!analyser || !isRecording || !ctx || !canvas) return;
                const width = canvas.width;
                const height = canvas.height;
                analyser.getByteFrequencyData(dataArray);
                ctx.clearRect(0, 0, width, height);
                const barWidth = (width / dataArray.length) * 2.5;
                let x = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    const value = dataArray[i] / 255;
                    const barHeight = value * height;
                    ctx.fillStyle = value > 0.3 ? '#3b82f6' : '#bfdbfe';
                    ctx.fillRect(x, height - barHeight, barWidth, barHeight);
                    x += barWidth + 1;
                }
                animationId = requestAnimationFrame(drawWave);
            }

            function pauseRecording() {
                if (!isRecording || isPaused) return;
                isPaused = true;
                if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.pause();
                recorderPause.innerHTML = '<i class="fas fa-play"></i>';
                recorderPause.classList.remove('recording');
                recorderPause.classList.add('paused');
                if (animationId) cancelAnimationFrame(animationId);
            }

            function resumeRecording() {
                if (!isRecording || !isPaused) return;
                isPaused = false;
                if (mediaRecorder && mediaRecorder.state === 'paused') mediaRecorder.resume();
                recorderPause.innerHTML = '<i class="fas fa-pause"></i>';
                recorderPause.classList.remove('paused');
                recorderPause.classList.add('recording');
                drawWave();
            }

            function stopRecording() {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                    try { mediaRecorder.stop(); } catch (e) {}
                }
                finishRecording();
            }

            function cancelRecording() {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                    try { mediaRecorder.stop(); } catch (e) {}
                }
                audioChunks = [];
                audioBlob = null;
                audioUrl = null;
                finishRecording();
            }

            function finishRecording() {
                isRecording = false;
                isPaused = false;
                if (timerInterval) clearInterval(timerInterval);
                if (animationId) cancelAnimationFrame(animationId);
                if (audioContext && audioContext.state !== 'closed') audioContext.close().catch(function() {});
                if (stream) {
                    stream.getTracks().forEach(function(track) { track.stop(); });
                    stream = null;
                }
                chatInput.style.display = 'block';
                recorderView.classList.remove('active');
                audioRecordBtn.style.display = 'block';
                recorderTimer.textContent = '0:00';
                recordTimer = 0;
                if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
            }

            window.toggleChatAudioRecording = function() {
                if (isRecording) {
                    if (isPaused) resumeRecording();
                    else pauseRecording();
                } else {
                    startRecording();
                }
            };

            if (recorderPause) recorderPause.addEventListener('click', function(e) {
                e.stopPropagation();
                if (isRecording) { if (isPaused) resumeRecording(); else pauseRecording(); }
            });
            if (recorderStop) recorderStop.addEventListener('click', function(e) {
                e.stopPropagation();
                if (isRecording) stopRecording();
            });
            if (recorderCancel) recorderCancel.addEventListener('click', function(e) {
                e.stopPropagation();
                if (isRecording) cancelRecording();
            });

            // ============================================================
            // NOVO CHAT / GRUPO
            // ============================================================
            window.openNewChat = function() {
                window.closeFabMenu();
                document.getElementById('newChatModal').classList.add('active');
                loadFriendsForNewChat();
            };

            async function loadFriendsForNewChat() {
                const container = document.getElementById('newChatFriendList');
                if (!container) return;
                if (isPreviewMode) {
                    container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Nenhum amigo cadastrado no momento.</div>';
                    document.getElementById('newChatBtn').disabled = true;
                    return;
                }
                container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Carregando...</div>';
                try {
                    const result = await supabase.from('friends').select('friend_id').eq('user_id', currentUser.id);
                    if (result.error || !result.data || result.data.length === 0) {
                        container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Você não tem amigos ainda.</div>';
                        return;
                    }
                    const friendIds = result.data.map(function(f) { return f.friend_id; });
                    const profilesResult = await supabase.from('profiles').select('*').in('id', friendIds);
                    friendsList = profilesResult.data || [];
                    selectedFriendId = null;
                    container.innerHTML = friendsList.map(function(f) {
                        const avatarUrl = f.avatar_url;
                        const color = f.avatar_color || '#3b82f6';
                        const initial = (f.full_name || 'U')[0].toUpperCase();
                        return `
                            <div class="member-option" onclick="selectNewChatFriend('${f.id}')" data-user-id="${f.id}">
                                <div class="mo-avatar">
                                    ${avatarUrl ? '<img src="' + avatarUrl + '" alt="Avatar" />' : '<div class="fallback" style="background:' + color + ';">' + initial + '</div>'}
                                </div>
                                <div class="mo-name">${escapeHtml(f.full_name || 'Usuário')} <span style="color:var(--text-secondary);font-size:12px;">@${escapeHtml(f.username || 'usuario')}</span></div>
                                <div class="mo-check"><i class="fas fa-circle"></i></div>
                            </div>
                        `;
                    }).join('');
                    document.getElementById('newChatBtn').disabled = true;
                } catch (err) {
                    container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Erro ao carregar amigos</div>';
                }
            }

            window.selectNewChatFriend = function(userId) {
                selectedFriendId = userId;
                document.querySelectorAll('#newChatFriendList .member-option').forEach(function(el) {
                    el.classList.toggle('selected', el.dataset.userId === userId);
                    el.querySelector('.mo-check i').className = el.classList.contains('selected') ? 'fas fa-check-circle' : 'fas fa-circle';
                });
                document.getElementById('newChatBtn').disabled = false;
            };

            window.startNewChat = async function() {
                if (!selectedFriendId || isPreviewMode) return;
                const btn = document.getElementById('newChatBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Criando...';
                try {
                    const existingResult = await supabase.from('chat_members').select('chat_id').eq('user_id', currentUser.id);
                    if (existingResult.data && existingResult.data.length > 0) {
                        const chatIds = existingResult.data.map(function(m) { return m.chat_id; });
                        for (let i = 0; i < chatIds.length; i++) {
                            const cid = chatIds[i];
                            const membersResult = await supabase.from('chat_members').select('user_id').eq('chat_id', cid);
                            const userIds = membersResult.data ? membersResult.data.map(function(m) { return m.user_id; }) : [];
                            if (userIds.length === 2 && userIds.includes(currentUser.id) && userIds.includes(selectedFriendId)) {
                                window.closeModal('newChatModal');
                                selectedFriendId = null;
                                await loadChats();
                                window.openChat(cid);
                                btn.disabled = false;
                                btn.innerHTML = '<i class="fas fa-comment"></i> Iniciar conversa';
                                return;
                            }
                        }
                    }
                    const chatResult = await supabase.from('chats').insert({ type: 'direct' }).select().single();
                    if (chatResult.error) throw chatResult.error;
                    await supabase.from('chat_members').insert([
                        { chat_id: chatResult.data.id, user_id: currentUser.id, role: 'member' },
                        { chat_id: chatResult.data.id, user_id: selectedFriendId, role: 'member' }
                    ]);
                    window.closeModal('newChatModal');
                    selectedFriendId = null;
                    await loadChats();
                    window.openChat(chatResult.data.id);
                } catch (error) {
                    showToast('Erro ao iniciar conversa: ' + (error.message || 'Verifique as permissões.'), 'error');
                }
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-comment"></i> Iniciar conversa';
            };

            window.openCreateGroup = function() {
                window.closeFabMenu();
                document.getElementById('createGroupModal').classList.add('active');
                loadFriendsForGroup();
            };

            async function loadFriendsForGroup() {
                const container = document.getElementById('groupMemberList');
                if (!container) return;
                if (isPreviewMode) {
                    container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Nenhum amigo disponível para adicionar ao grupo.</div>';
                    document.getElementById('createGroupBtn').disabled = true;
                    return;
                }
                container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Carregando...</div>';
                try {
                    const result = await supabase.from('friends').select('friend_id').eq('user_id', currentUser.id);
                    if (result.error || !result.data || result.data.length === 0) {
                        container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Você precisa de amigos para criar um grupo.</div>';
                        return;
                    }
                    const friendIds = result.data.map(function(f) { return f.friend_id; });
                    const profilesResult = await supabase.from('profiles').select('*').in('id', friendIds);
                    groupSelectedMembers = [];
                    document.getElementById('groupSelectedCount').textContent = '0 membros selecionados';
                    document.getElementById('createGroupBtn').disabled = true;
                    container.innerHTML = profilesResult.data.map(function(f) {
                        const avatarUrl = f.avatar_url;
                        const color = f.avatar_color || '#3b82f6';
                        const initial = (f.full_name || 'U')[0].toUpperCase();
                        return `
                            <div class="member-option" onclick="toggleGroupMember('${f.id}')" data-user-id="${f.id}">
                                <div class="mo-avatar">
                                    ${avatarUrl ? '<img src="' + avatarUrl + '" alt="Avatar" />' : '<div class="fallback" style="background:' + color + ';">' + initial + '</div>'}
                                </div>
                                <div class="mo-name">${escapeHtml(f.full_name || 'Usuário')} <span style="color:var(--text-secondary);font-size:12px;">@${escapeHtml(f.username || 'usuario')}</span></div>
                                <div class="mo-check"><i class="fas fa-circle"></i></div>
                            </div>
                        `;
                    }).join('');
                    friendsList = profilesResult.data || [];
                } catch (err) {
                    container.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:14px;">Erro ao carregar amigos</div>';
                }
            }

            window.toggleGroupMember = function(userId) {
                const index = groupSelectedMembers.indexOf(userId);
                if (index > -1) groupSelectedMembers.splice(index, 1);
                else groupSelectedMembers.push(userId);
                document.querySelectorAll('#groupMemberList .member-option').forEach(function(el) {
                    const isSelected = groupSelectedMembers.includes(el.dataset.userId);
                    el.classList.toggle('selected', isSelected);
                    el.querySelector('.mo-check i').className = isSelected ? 'fas fa-check-circle' : 'fas fa-circle';
                });
                document.getElementById('groupSelectedCount').textContent =
                    groupSelectedMembers.length + ' membro' + (groupSelectedMembers.length > 1 ? 's' : '') +
                    ' selecionado' + (groupSelectedMembers.length > 1 ? 's' : '');
                document.getElementById('createGroupBtn').disabled = groupSelectedMembers.length === 0;
            };

            const groupAvatarInput = document.getElementById('groupAvatarInput');
            if (groupAvatarInput) {
                groupAvatarInput.addEventListener('change', function(e) {
                    const file = e.target.files[0];
                    if (!file) return;
                    if (!file.type.startsWith('image/')) { showToast('Selecione uma imagem.', 'warning'); this.value = ''; return; }
                    if (file.size > MAX_FILE_BYTES) { showToast('A imagem deve ter no máximo 10 MB.', 'warning'); this.value = ''; return; }
                    groupAvatarFile = file;
                    const reader = new FileReader();
                    reader.onload = function(ev) {
                        document.getElementById('groupAvatarPreview').innerHTML = '<img src="' + ev.target.result + '" alt="Grupo" />';
                    };
                    reader.readAsDataURL(file);
                });
            }

            window.submitCreateGroup = async function() {
                const name = document.getElementById('groupNameInput').value.trim();
                const description = document.getElementById('groupDescInput').value.trim();
                if (!name) { showToast('Por favor, insira um nome para o grupo.', 'warning'); return; }
                if (groupSelectedMembers.length === 0) { showToast('Adicione pelo menos 1 membro ao grupo.', 'warning'); return; }

                const btn = document.getElementById('createGroupBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Criando...';

                try {
                    let photoUrl = null;
                    if (groupAvatarFile) {
                        const fileExt = groupAvatarFile.name.split('.').pop();
                        const fileName = 'group-' + Date.now() + '.' + fileExt;
                        const uploadResult = await supabase.storage.from('group_avatars').upload(fileName, groupAvatarFile, { cacheControl: '3600' });
                        if (!uploadResult.error) {
                            const urlResult = supabase.storage.from('group_avatars').getPublicUrl(fileName);
                            photoUrl = urlResult.data.publicUrl;
                        }
                    }

                    const insertData = { name: name, description: description || null, photo: photoUrl, type: 'group', created_by: currentUser.id, members_can_add: true };
                    let chatResult;
                    try {
                        const result = await supabase.from('chats').insert({ ...insertData, only_admins_can_send: false }).select().single();
                        if (result.error) throw result.error;
                        chatResult = result;
                    } catch (err) {
                        if (err.code === 'PGRST204') {
                            const result2 = await supabase.from('chats').insert(insertData).select().single();
                            if (result2.error) throw result2.error;
                            chatResult = result2;
                        } else { throw err; }
                    }

                    const members = [currentUser.id, ...groupSelectedMembers];
                    const inserts = members.map(function(userId) {
                        return { chat_id: chatResult.data.id, user_id: userId, role: userId === currentUser.id ? 'owner' : 'member' };
                    });
                    await supabase.from('chat_members').insert(inserts);

                    await supabase.from('messages').insert({
                        chat_id: chatResult.data.id,
                        sender_id: currentUser.id,
                        content: currentProfile.full_name + ' criou o grupo',
                        system: true,
                        media_url: null, media_type: null, read_at: new Date().toISOString()
                    });

                    window.closeModal('createGroupModal');
                    groupSelectedMembers = [];
                    groupAvatarFile = null;
                    document.getElementById('groupNameInput').value = '';
                    document.getElementById('groupDescInput').value = '';
                    document.getElementById('groupAvatarPreview').innerHTML = '<div class="fallback"><i class="fas fa-users"></i></div>';
                    document.getElementById('groupAvatarInput').value = '';
                    await loadChats();
                    window.openChat(chatResult.data.id);
                    showToast('Grupo criado com sucesso!', 'success');
                } catch (error) {
                    showToast('Erro ao criar grupo: ' + (error.message || 'Verifique as permissões.'), 'error');
                }
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-users"></i> Criar grupo';
            };

            // ============================================================
            // UTILS
            // ============================================================
            function getTimeAgo(date) {
                if (!date) return '';
                const diff = Date.now() - new Date(date).getTime();
                const minutes = Math.floor(diff / 60000);
                const hours = Math.floor(diff / 3600000);
                const days = Math.floor(diff / 86400000);
                if (minutes < 1) return 'agora';
                if (minutes < 60) return minutes + 'm';
                if (hours < 24) return hours + 'h';
                if (days < 7) return days + 'd';
                return new Date(date).toLocaleDateString('pt-BR');
            }

            function formatDuration(seconds) {
                if (!seconds || seconds < 0 || !isFinite(seconds)) seconds = 0;
                const m = Math.floor(seconds / 60);
                const s = Math.floor(seconds % 60);
                return m + ':' + s.toString().padStart(2, '0');
            }

            function formatFileSize(bytes) {
                if (!bytes || bytes <= 0) return '0 B';
                if (bytes < 1024) return bytes + ' B';
                if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
                return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
            }

            function extractFileNameFromUrl(url) {
                if (!url) return '';
                try {
                    const clean = url.split('?')[0];
                    const part = clean.split('/').pop() || '';
                    return decodeURIComponent(part);
                } catch (e) {
                    return '';
                }
            }

            function encodeFileCaption(fileName, caption, fileSize) {
                const safeName = fileName || 'Arquivo';
                const safeCap = caption ? caption.trim() : '';
                const sizeTag = (typeof fileSize === 'number' && fileSize > 0) ? ('|' + fileSize) : '';
                return safeCap
                    ? ('[ZNFILE:' + safeName + sizeTag + ']' + safeCap)
                    : ('[ZNFILE:' + safeName + sizeTag + ']');
            }

            function getDisplayCaption(msg) {
                if (!msg) return '';
                const raw = msg.content || '';
                const match = raw.match(/^\[ZNFILE:([^|\]]+)(?:\|(\d+))?\]([\s\S]*)$/);
                if (match) {
                    if (!msg.file_name) msg.file_name = match[1];
                    if (!msg.file_size && match[2]) msg.file_size = parseInt(match[2], 10);
                    if (!msg.media_type && msg.media_url) msg.media_type = 'file';
                    return (match[3] || '').trim();
                }
                if (msg.media_type === 'file' && raw.startsWith('Arquivo: ') && !msg.edited_at) {
                    return '';
                }
                return raw;
            }

            function getFileFormatMeta(fileName) {
                const name = (fileName || '').toLowerCase();
                const ext = name.includes('.') ? name.split('.').pop() : '';

                const map = {
                    pdf: { label: 'PDF', icon: 'fa-file-pdf', gradient: 'linear-gradient(135deg, #ef4444, #f87171)' },
                    doc: { label: 'DOC', icon: 'fa-file-word', gradient: 'linear-gradient(135deg, #2563eb, #60a5fa)' },
                    docx: { label: 'DOCX', icon: 'fa-file-word', gradient: 'linear-gradient(135deg, #2563eb, #60a5fa)' },
                    xls: { label: 'XLS', icon: 'fa-file-excel', gradient: 'linear-gradient(135deg, #059669, #34d399)' },
                    xlsx: { label: 'XLSX', icon: 'fa-file-excel', gradient: 'linear-gradient(135deg, #059669, #34d399)' },
                    csv: { label: 'CSV', icon: 'fa-file-csv', gradient: 'linear-gradient(135deg, #0d9488, #2dd4bf)' },
                    ppt: { label: 'PPT', icon: 'fa-file-powerpoint', gradient: 'linear-gradient(135deg, #ea580c, #fb923c)' },
                    pptx: { label: 'PPTX', icon: 'fa-file-powerpoint', gradient: 'linear-gradient(135deg, #ea580c, #fb923c)' },
                    zip: { label: 'ZIP', icon: 'fa-file-archive', gradient: 'linear-gradient(135deg, #7c3aed, #a78bfa)' },
                    rar: { label: 'RAR', icon: 'fa-file-archive', gradient: 'linear-gradient(135deg, #7c3aed, #a78bfa)' },
                    '7z': { label: '7Z', icon: 'fa-file-archive', gradient: 'linear-gradient(135deg, #7c3aed, #a78bfa)' },
                    txt: { label: 'TXT', icon: 'fa-file-alt', gradient: 'linear-gradient(135deg, #475569, #94a3b8)' },
                    json: { label: 'JSON', icon: 'fa-file-code', gradient: 'linear-gradient(135deg, #0284c7, #38bdf8)' },
                    html: { label: 'HTML', icon: 'fa-file-code', gradient: 'linear-gradient(135deg, #e11d48, #fb7185)' },
                    js: { label: 'JS', icon: 'fa-file-code', gradient: 'linear-gradient(135deg, #d97706, #fbbf24)' },
                    py: { label: 'PY', icon: 'fa-file-code', gradient: 'linear-gradient(135deg, #2563eb, #38bdf8)' },
                    mp3: { label: 'MP3', icon: 'fa-file-audio', gradient: 'linear-gradient(135deg, #0ea5e9, #38bdf8)' },
                    wav: { label: 'WAV', icon: 'fa-file-audio', gradient: 'linear-gradient(135deg, #0ea5e9, #38bdf8)' },
                    ogg: { label: 'OGG', icon: 'fa-file-audio', gradient: 'linear-gradient(135deg, #0ea5e9, #38bdf8)' },
                    mp4: { label: 'MP4', icon: 'fa-file-video', gradient: 'linear-gradient(135deg, #3b82f6, #6366f1)' },
                    mov: { label: 'MOV', icon: 'fa-file-video', gradient: 'linear-gradient(135deg, #3b82f6, #6366f1)' },
                    mkv: { label: 'MKV', icon: 'fa-file-video', gradient: 'linear-gradient(135deg, #3b82f6, #6366f1)' },
                    png: { label: 'PNG', icon: 'fa-file-image', gradient: 'linear-gradient(135deg, #2563eb, #60a5fa)' },
                    jpg: { label: 'JPG', icon: 'fa-file-image', gradient: 'linear-gradient(135deg, #2563eb, #60a5fa)' },
                    jpeg: { label: 'JPEG', icon: 'fa-file-image', gradient: 'linear-gradient(135deg, #2563eb, #60a5fa)' },
                    webp: { label: 'WEBP', icon: 'fa-file-image', gradient: 'linear-gradient(135deg, #2563eb, #60a5fa)' }
                };

                if (map[ext]) return map[ext];
                if (ext) {
                    return {
                        label: ext.toUpperCase().slice(0, 5),
                        icon: 'fa-file',
                        gradient: 'linear-gradient(135deg, #3b82f6, #60a5fa)'
                    };
                }
                return {
                    label: 'ARQ',
                    icon: 'fa-file-alt',
                    gradient: 'linear-gradient(135deg, #3b82f6, #60a5fa)'
                };
            }

            function escapeHtml(text) {
                if (!text) return '';
                const div = document.createElement('div');
                div.textContent = text;
                return div.innerHTML;
            }

            function showToast(message, type = 'info', duration = 3000) {
                const toast = document.createElement('div');
                toast.className = 'toast ' + type;
                toast.innerHTML = '<span>' + message + '</span><button class="toast-close">&times;</button>';
                toastContainer.appendChild(toast);
                toast.querySelector('.toast-close').addEventListener('click', function() {
                    toast.remove();
                });
                setTimeout(function() {
                    if (toast.parentNode) toast.remove();
                }, duration);
            }

            function showConfirm(title, message) {
                return new Promise(function(resolve) {
                    document.getElementById('confirmTitle').textContent = title;
                    document.getElementById('confirmMessage').textContent = message;
                    confirmModal.classList.add('active');
                    const ok = document.getElementById('confirmOk');
                    const cancel = document.getElementById('confirmCancel');
                    const cleanup = function() {
                        confirmModal.classList.remove('active');
                        ok.removeEventListener('click', onOk);
                        cancel.removeEventListener('click', onCancel);
                    };
                    const onOk = function() { cleanup(); resolve(true); };
                    const onCancel = function() { cleanup(); resolve(false); };
                    ok.addEventListener('click', onOk);
                    cancel.addEventListener('click', onCancel);
                });
            }

            window.closeModal = function(id) {
                document.getElementById(id).classList.remove('active');
            };

            document.querySelectorAll('.inline-modal').forEach(function(modal) {
                modal.addEventListener('click', function(e) {
                    if (e.target === this) this.classList.remove('active');
                });
            });

            // ============================================================
            // MEDIA VIEWER TELA INTEIRA + PLAYER DE VÍDEO CUSTOMIZADO
            // ============================================================
            window.downloadFileDirect = async function(url, filename) {
                if (!url) return;
                const finalName = filename || 'arquivo';
                try {
                    const response = await fetch(url);
                    if (!response.ok) throw new Error('Falha ao buscar arquivo');
                    const blob = await response.blob();
                    const blobUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = blobUrl;
                    a.download = finalName;
                    a.style.display = 'none';
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(function() {
                        document.body.removeChild(a);
                        URL.revokeObjectURL(blobUrl);
                    }, 1000);
                    showToast('Baixando "' + finalName + '"...', 'success');
                } catch (err) {
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = finalName;
                    a.rel = 'noopener noreferrer';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                }
            };

            window.openMediaViewer = function(url, type, titleText) {
                mediaViewerContent.innerHTML = '';
                mediaViewerTitle.textContent = titleText || (type === 'video' ? 'Player de Vídeo' : 'Visualização de Foto');
                mediaViewerDownload.href = url;
                mediaViewerDownload.setAttribute('download', titleText || (type === 'video' ? 'video.mp4' : 'imagem.jpg'));
                mediaViewerDownload.onclick = function(e) {
                    e.preventDefault();
                    window.downloadFileDirect(url, titleText || (type === 'video' ? 'video.mp4' : 'imagem.jpg'));
                };

                if (type === 'image') {
                    const img = document.createElement('img');
                    img.src = url;
                    img.alt = titleText || 'Imagem';
                    mediaViewerContent.appendChild(img);
                } else if (type === 'video') {
                    const playerWrap = document.createElement('div');
                    playerWrap.className = 'custom-video-player';
                    playerWrap.innerHTML = `
                        <video src="${url}" playsinline preload="metadata"></video>
                        <button type="button" class="center-play-toggle" title="Reproduzir / Pausar">
                            <i class="fas fa-play"></i>
                        </button>
                        <div class="video-controls-bar">
                            <div class="video-seek-row">
                                <input type="range" class="video-seek-slider" min="0" max="100" step="0.1" value="0" />
                            </div>
                            <div class="video-buttons-row">
                                <div class="video-left-controls">
                                    <button type="button" class="video-ctrl-btn vid-play-btn" title="Reproduzir / Pausar">
                                        <i class="fas fa-play"></i>
                                    </button>
                                    <span class="video-time-readout"><span class="vid-cur">0:00</span> / <span class="vid-tot">0:00</span></span>
                                </div>
                                <div class="video-right-controls">
                                    <button type="button" class="video-ctrl-btn vid-mute-btn" title="Mudo"><i class="fas fa-volume-up"></i></button>
                                    <button type="button" class="video-ctrl-btn vid-fs-btn" title="Tela cheia"><i class="fas fa-expand"></i></button>
                                </div>
                            </div>
                        </div>
                    `;
                    mediaViewerContent.appendChild(playerWrap);

                    const vid = playerWrap.querySelector('video');
                    const centerBtn = playerWrap.querySelector('.center-play-toggle');
                    const playPauseBtn = playerWrap.querySelector('.vid-play-btn');
                    const slider = playerWrap.querySelector('.video-seek-slider');
                    const curTimeEl = playerWrap.querySelector('.vid-cur');
                    const totTimeEl = playerWrap.querySelector('.vid-tot');
                    const muteBtn = playerWrap.querySelector('.vid-mute-btn');
                    const fsBtn = playerWrap.querySelector('.vid-fs-btn');

                    const syncPlayState = function() {
                        const isPlaying = !vid.paused && !vid.ended;
                        playPauseBtn.innerHTML = isPlaying ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
                        centerBtn.innerHTML = isPlaying ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
                        centerBtn.classList.toggle('playing-hidden', isPlaying);
                    };

                    const togglePlay = function() {
                        if (vid.paused || vid.ended) {
                            vid.play().catch(function() {});
                        } else {
                            vid.pause();
                        }
                    };

                    centerBtn.addEventListener('click', togglePlay);
                    playPauseBtn.addEventListener('click', togglePlay);
                    vid.addEventListener('click', togglePlay);
                    vid.addEventListener('play', syncPlayState);
                    vid.addEventListener('pause', syncPlayState);
                    vid.addEventListener('ended', syncPlayState);

                    vid.addEventListener('loadedmetadata', function() {
                        totTimeEl.textContent = formatDuration(vid.duration);
                    });

                    vid.addEventListener('timeupdate', function() {
                        curTimeEl.textContent = formatDuration(vid.currentTime);
                        if (vid.duration && isFinite(vid.duration)) {
                            slider.value = (vid.currentTime / vid.duration) * 100;
                        }
                    });

                    slider.addEventListener('input', function() {
                        if (vid.duration && isFinite(vid.duration)) {
                            vid.currentTime = (parseFloat(slider.value) / 100) * vid.duration;
                        }
                    });

                    muteBtn.addEventListener('click', function() {
                        vid.muted = !vid.muted;
                        muteBtn.innerHTML = vid.muted ? '<i class="fas fa-volume-mute"></i>' : '<i class="fas fa-volume-up"></i>';
                    });

                    fsBtn.addEventListener('click', function() {
                        if (playerWrap.requestFullscreen) {
                            playerWrap.requestFullscreen().catch(function() {});
                        } else if (vid.webkitEnterFullscreen) {
                            vid.webkitEnterFullscreen();
                        }
                    });

                    vid.play().catch(function() {
                        syncPlayState();
                    });
                }

                mediaViewerOverlay.classList.add('active');
                document.body.style.overflow = 'hidden';
            };

            window.closeMediaViewer = function() {
                mediaViewerOverlay.classList.remove('active');
                const video = mediaViewerContent.querySelector('video');
                if (video) {
                    try { video.pause(); } catch (e) {}
                    video.src = '';
                }
                mediaViewerContent.innerHTML = '';
                document.body.style.overflow = '';
            };

            // ============================================================
            // FAB
            // ============================================================
            const fabEl = document.getElementById('fabContainer');
            const fabBtn = document.getElementById('fabMain');
            if (fabBtn) {
                fabBtn.addEventListener('pointerdown', function(e) {
                    const rect = fabEl.getBoundingClientRect();
                    fabOffset.x = e.clientX - rect.left;
                    fabOffset.y = e.clientY - rect.top;
                    fabStart.x = e.clientX;
                    fabStart.y = e.clientY;
                    fabMoved = false;
                    fabDragging = true;
                    fabEl.style.cursor = 'grabbing';
                    fabEl.style.transition = 'none';
                    fabEl.setPointerCapture(e.pointerId);
                    e.preventDefault();
                });
            }

            document.addEventListener('pointermove', function(e) {
                if (!fabDragging) return;
                const dx = e.clientX - fabStart.x;
                const dy = e.clientY - fabStart.y;
                if (Math.abs(dx) > 5 || Math.abs(dy) > 5) fabMoved = true;
                let x = e.clientX - fabOffset.x;
                let y = e.clientY - fabOffset.y;
                const maxX = window.innerWidth - 70;
                const maxY = window.innerHeight - 70;
                x = Math.max(0, Math.min(maxX, x));
                y = Math.max(0, Math.min(maxY, y));
                fabEl.style.left = x + 'px';
                fabEl.style.right = 'auto';
                fabEl.style.top = y + 'px';
                fabEl.style.bottom = 'auto';
            });

            document.addEventListener('pointerup', function() {
                if (!fabDragging) return;
                fabDragging = false;
                fabEl.style.cursor = 'grab';
                fabEl.style.transition = 'opacity 0.3s';
                if (!fabMoved) window.toggleFabMenu();
                fabMoved = false;
            });

            window.toggleFabMenu = function() { document.getElementById('fabMenu').classList.toggle('active'); };
            window.closeFabMenu = function() { document.getElementById('fabMenu').classList.remove('active'); };

            // ============================================================
            // INIT
            // ============================================================
            document.addEventListener('DOMContentLoaded', function() {
                try { checkAuth(); } catch (e) { setupEmptyLocalMode(); }
                try { resizeCanvas(); } catch (e) {}
                document.addEventListener('click', function(e) {
                    const menu = document.getElementById('fabMenu');
                    if (menu && menu.classList.contains('active') && !e.target.closest('.fab-container') && !e.target.closest('.fab-menu-overlay')) {
                        window.closeFabMenu();
                    }
                });
            });

            try {
                if (window.location.search) {
                    history.replaceState({}, document.title, getSafePathname());
                }
            } catch (e) {}
        })();
