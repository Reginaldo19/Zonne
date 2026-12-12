      (function() {
            'use strict';
            
            let currentUser = null;
            let currentProfile = null;
            let selectedAvatarFile = null;
            let previewAvatarDataUrl = null;
            let photoRemoved = false;
            let selectedColor = '#2563eb';
            let screenStack = ['screen-main'];
            const DEVICE_SESSION_STORAGE_KEY = 'zonne_device_session_id';

            function isVerifiedProfile(profile) {
                if (!profile) return false;
                const value = profile.is_verified ?? profile.verified ?? profile.isVerified;
                return value === true || value === 1 ||
                    String(value).toLowerCase() === 'true' || String(value) === '1';
            }

            function getVerifiedBadgeHtml(profile) {
                if (!isVerifiedProfile(profile)) return '';
                const rawColor = String(profile.verified_color || '#2563eb');
                const color = /^#[0-9a-f]{3,8}$/i.test(rawColor) ? rawColor : '#2563eb';
                return `<span class="verified-badge" title="Conta verificada" aria-label="Conta verificada" style="--verified-color:${color}">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="currentColor" d="M12 1.8l2.55 1.52 2.96-.18 1.35 2.64 2.64 1.35-.18 2.96L22.8 12l-1.48 2.55.18 2.96-2.64 1.35-1.35 2.64-2.96-.18L12 22.8l-2.55-1.48-2.96.18-1.35-2.64-2.64-1.35.18-2.96L1.2 12l1.48-2.55-.18-2.96 2.64-1.35 1.35-2.64 2.96.18L12 1.8z"/>
                        <path d="m7.7 12.1 2.8 2.8 5.9-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                </span>`;
            }


            // ============================================================
            // ABAS DE EDITAR PERFIL & DETECÇÃO DE ALTERAÇÕES
            // ============================================================
            window.switchProfileTab = function(tabName) {
                closePhotoMenu();
                document.querySelectorAll('.profile-tab-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.tab === tabName);
                });
                document.querySelectorAll('.profile-tab-panel').forEach(panel => {
                    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
                });
            };

            function closePhotoMenu() {
                const menu = document.getElementById('photoOptionsMenu');
                if (menu) menu.classList.remove('open');
            }

            window.togglePhotoMenu = function(e) {
                if (e) e.stopPropagation();
                const menu = document.getElementById('photoOptionsMenu');
                if (!menu) return;
                menu.classList.toggle('open');
            };

            window.triggerChangePhoto = function() {
                closePhotoMenu();
                document.getElementById('avatarInput').click();
            };

            document.addEventListener('click', function(e) {
                const menu = document.getElementById('photoOptionsMenu');
                const plusBtn = document.getElementById('photoPlusBtn');
                if (!menu || !menu.classList.contains('open')) return;
                if (!menu.contains(e.target) && (!plusBtn || !plusBtn.contains(e.target))) {
                    closePhotoMenu();
                }
            });

            function hasProfileChanges() {
                if (!currentProfile) return false;

                const fullName = document.getElementById('fullName').value.trim();
                const username = document.getElementById('username').value.trim();
                const bio = document.getElementById('bio').value.trim();

                const origName = currentProfile.full_name || '';
                const origUser = currentProfile.username || '';
                const origBio = currentProfile.bio || '';
                const origColor = currentProfile.avatar_color || '#2563eb';
                const origHasPhoto = Boolean(currentProfile.avatar_url);

                const infoChanged = fullName !== origName || username !== origUser || bio !== origBio;
                const photoChanged = Boolean(selectedAvatarFile) || (photoRemoved && origHasPhoto);
                const colorChanged = !hasActivePhoto() && selectedColor !== origColor;

                return infoChanged || photoChanged || colorChanged;
            }

            function syncSaveButtonVisibility() {
                const btn = document.getElementById('saveProfileBtn');
                if (!btn) return;
                btn.style.display = hasProfileChanges() ? 'flex' : 'none';
            }

            function hasActivePhoto() {
                if (photoRemoved) return false;
                if (selectedAvatarFile || previewAvatarDataUrl) return true;
                return Boolean(currentProfile && currentProfile.avatar_url);
            }

            function syncPhotoAndColorState() {
                const activePhoto = hasActivePhoto();
                const removeBtn = document.getElementById('removePhotoBtn');
                const changeLabel = document.getElementById('changePhotoBtnLabel');
                const statusLabel = document.getElementById('photoStatusLabel');
                const lockedNotice = document.getElementById('colorLockedNotice');

                if (removeBtn) {
                    removeBtn.disabled = !activePhoto;
                }
                if (changeLabel) {
                    changeLabel.textContent = activePhoto ? 'Trocar foto' : 'Adicionar foto';
                }
                if (statusLabel) {
                    if (photoRemoved) {
                        statusLabel.textContent = 'Foto marcada para remoção ao salvar';
                    } else if (selectedAvatarFile) {
                        statusLabel.textContent = `Nova foto selecionada: ${selectedAvatarFile.name}`;
                    } else if (currentProfile && currentProfile.avatar_url) {
                        statusLabel.textContent = 'Foto de perfil ativa';
                    } else {
                        statusLabel.textContent = 'Nenhuma foto de perfil ativa';
                    }
                }

                if (lockedNotice) {
                    lockedNotice.style.display = activePhoto ? 'flex' : 'none';
                }

                document.querySelectorAll('#colorPicker .color-swatch').forEach(swatch => {
                    swatch.disabled = activePhoto;
                });

                updateAvatarPreview();
                syncSaveButtonVisibility();
            }

            window.removeProfilePhoto = async function() {
                closePhotoMenu();
                if (!hasActivePhoto()) return;

                const result = await Swal.fire({
                    title: 'Remover foto de perfil?',
                    text: 'Deseja realmente remover a foto de perfil?',
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonColor: '#e11d48',
                    cancelButtonColor: '#64748b',
                    confirmButtonText: 'Sim, remover',
                    cancelButtonText: 'Cancelar'
                });

                if (!result.isConfirmed) return;

                selectedAvatarFile = null;
                previewAvatarDataUrl = null;
                photoRemoved = true;
                document.getElementById('avatarInput').value = '';
                syncPhotoAndColorState();
            };

            // ============================================================
            // NAVEGAÇÃO ENTRE TELAS
            // ============================================================
            window.openScreen = function(screenId) {
                const currentId = screenStack[screenStack.length - 1];
                const currentEl = document.getElementById(currentId);
                const nextEl = document.getElementById(screenId);

                if (!nextEl || currentId === screenId) return;

                currentEl.classList.remove('active');
                nextEl.classList.add('active');
                screenStack.push(screenId);
                window.scrollTo({ top: 0, behavior: 'smooth' });

                if (screenId === 'screen-profile') {
                    fillForm();
                    switchProfileTab('name');
                    syncPhotoAndColorState();
                }
                if (screenId === 'screen-delete') resetDeleteFlow();
                if (screenId === 'screen-verify-password') {
                    const input = document.getElementById('currentPassword');
                    if (input) input.value = '';
                }
                if (screenId === 'screen-change-password') {
                    document.getElementById('newPassword').value = '';
                    document.getElementById('confirmPassword').value = '';
                }
                if (screenId === 'screen-devices') {
                    loadConnectedDevices();
                }
            };

            window.closeScreen = function(screenId) {
                if (screenStack.length <= 1) return;

                const currentEl = document.getElementById(screenId);
                screenStack.pop();

                const prevId = screenStack[screenStack.length - 1];
                const prevEl = document.getElementById(prevId);

                currentEl.classList.remove('active');
                prevEl.classList.add('active');
                window.scrollTo({ top: 0, behavior: 'smooth' });
            };

            // ============================================================
            // INICIALIZAÇÃO E CARREGAMENTO DE DADOS
            // ============================================================
            async function init() {
                try {
                    const { data, error } = await supabase.auth.getSession();
                    if (error || !data.session) {
                        window.location.href = 'index.html';
                        return;
                    }
                    currentUser = data.session.user;

                    await loadProfile();
                    await loadNotifications();
                    await registerCurrentDeviceSession();
                } catch (err) {
                    console.error('Erro na inicialização:', err);
                }
            }

            // ============================================================
            // DISPOSITIVOS CONECTADOS E ATIVOS
            // ============================================================
            function getOrCreateLocalDeviceId() {
                try {
                    let id = localStorage.getItem(DEVICE_SESSION_STORAGE_KEY);
                    if (!id) {
                        id = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
                        localStorage.setItem(DEVICE_SESSION_STORAGE_KEY, id);
                    }
                    return id;
                } catch (_) {
                    return 'dev-session-' + (currentUser ? currentUser.id.slice(0, 8) : 'local');
                }
            }

            function detectDeviceModelName(ua) {
                if (/iPhone/i.test(ua)) return 'iPhone (Apple)';
                if (/iPad/i.test(ua)) return 'iPad (Apple)';
                if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac Computador';

                const androidMatch = ua.match(/Android[^;)]*;\s*([^;)]+)\s+Build\//i);
                if (androidMatch && androidMatch[1]) {
                    return androidMatch[1].trim();
                }

                if (/Android/i.test(ua)) return 'Dispositivo Android';
                if (/Windows NT/i.test(ua)) return 'PC Windows';
                if (/CrOS/i.test(ua)) return 'Chromebook';
                if (/Linux/i.test(ua)) return 'Computador Linux';
                return 'Dispositivo Web';
            }

            function parseCurrentDeviceInfo() {
                const ua = navigator.userAgent || '';
                const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
                const isTablet = /iPad|Tablet/i.test(ua);

                let os = 'Sistema desconhecido';
                if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10/11';
                else if (/Windows NT/i.test(ua)) os = 'Windows';
                else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
                else if (/Android/i.test(ua)) {
                    const ver = ua.match(/Android\s+([\d.]+)/i);
                    os = ver ? `Android ${ver[1]}` : 'Android';
                } else if (/iPhone OS|iOS/i.test(ua)) {
                    const ver = ua.match(/OS\s+([\d_]+)/i);
                    os = ver ? `iOS ${ver[1].replace(/_/g, '.')}` : 'iOS';
                } else if (/Linux/i.test(ua)) os = 'Linux';

                let browser = 'Navegador';
                if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
                else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
                else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Google Chrome';
                else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
                else if (/Firefox\//i.test(ua)) browser = 'Firefox';

                const deviceName = detectDeviceModelName(ua);
                const type = isTablet ? 'tablet' : (isMobile ? 'mobile' : 'desktop');
                const label = `${deviceName} • ${browser}`;
                const screenSize = (window.screen && window.screen.width && window.screen.height)
                    ? `${window.screen.width}×${window.screen.height}`
                    : 'Tela padrão';
                const locale = navigator.language || 'pt-BR';
                const onlineStatus = navigator.onLine ? 'Online' : 'Offline';

                return {
                    deviceName,
                    label,
                    type,
                    os,
                    browser,
                    screenSize,
                    locale,
                    onlineStatus
                };
            }

            function formatRelativeTime(isoString) {
                if (!isoString) return 'Agora mesmo';
                const diffMs = Date.now() - new Date(isoString).getTime();
                const diffMin = Math.floor(diffMs / 60000);
                if (diffMin < 1) return 'Ativo agora';
                if (diffMin < 60) return `Ativo há ${diffMin} min`;
                const diffHours = Math.floor(diffMin / 60);
                if (diffHours < 24) return `Ativo há ${diffHours} h`;
                const diffDays = Math.floor(diffHours / 24);
                return `Ativo há ${diffDays} ${diffDays === 1 ? 'dia' : 'dias'}`;
            }

            async function registerCurrentDeviceSession() {
                if (!currentUser) return;
                const deviceId = getOrCreateLocalDeviceId();
                const info = parseCurrentDeviceInfo();
                const nowIso = new Date().toISOString();

                try {
                    await supabase
                        .from('user_sessions')
                        .upsert({
                            user_id: currentUser.id,
                            device_id: deviceId,
                            device_name: info.deviceName,
                            device_label: info.label,
                            device_type: info.type,
                            os_info: info.os,
                            browser_info: info.browser,
                            screen_info: info.screenSize,
                            locale_info: info.locale,
                            user_agent: (navigator.userAgent || '').slice(0, 200),
                            last_active_at: nowIso
                        }, { onConflict: 'user_id,device_id' });
                } catch (_) {
                    // Fallback silencioso caso a tabela user_sessions ainda não exista no projeto
                }
            }

            async function loadConnectedDevices() {
                const container = document.getElementById('devicesListContainer');
                const signOutOthersBtn = document.getElementById('signOutOtherDevicesBtn');
                if (!container) return;

                const currentDeviceId = getOrCreateLocalDeviceId();
                const currentInfo = parseCurrentDeviceInfo();

                let devices = [{
                    device_id: currentDeviceId,
                    device_name: currentInfo.deviceName,
                    device_label: currentInfo.label,
                    device_type: currentInfo.type,
                    os_info: currentInfo.os,
                    browser_info: currentInfo.browser,
                    screen_info: currentInfo.screenSize,
                    locale_info: currentInfo.locale,
                    online_status: currentInfo.onlineStatus,
                    last_active_at: new Date().toISOString(),
                    isCurrent: true
                }];

                if (currentUser) {
                    try {
                        const { data, error } = await supabase
                            .from('user_sessions')
                            .select('*')
                            .eq('user_id', currentUser.id)
                            .order('last_active_at', { ascending: false });

                        if (!error && Array.isArray(data) && data.length > 0) {
                            const mapped = data.map(row => ({
                                id: row.id,
                                device_id: row.device_id,
                                device_name: row.device_name || row.device_label || 'Dispositivo conectado',
                                device_label: row.device_label || row.device_name || 'Dispositivo conectado',
                                device_type: row.device_type || 'desktop',
                                os_info: row.os_info || 'Sistema não informado',
                                browser_info: row.browser_info || 'Navegador',
                                screen_info: row.screen_info || null,
                                locale_info: row.locale_info || null,
                                online_status: row.device_id === currentDeviceId ? currentInfo.onlineStatus : 'Sessão ativa',
                                last_active_at: row.last_active_at,
                                isCurrent: row.device_id === currentDeviceId
                            }));

                            if (!mapped.some(d => d.isCurrent)) {
                                mapped.unshift(devices[0]);
                            }
                            devices = mapped;
                        }
                    } catch (_) {
                        // Mantém a sessão atual se a tabela não estiver configurada
                    }
                }

                const hasOtherDevices = devices.some(d => !d.isCurrent);
                if (signOutOthersBtn) {
                    signOutOthersBtn.style.display = hasOtherDevices ? 'flex' : 'none';
                }

                container.innerHTML = devices.map(dev => {
                    const iconClass = dev.device_type === 'mobile'
                        ? 'fa-mobile-screen-button'
                        : (dev.device_type === 'tablet' ? 'fa-tablet-screen-button' : 'fa-desktop');

                    const statusBadge = dev.isCurrent
                        ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">Este dispositivo</span>`
                        : `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-slate-600 border border-blue-200/70">Ativo</span>`;

                    const actionBtn = dev.isCurrent
                        ? `<button type="button" onclick="confirmLogout()" class="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors shrink-0">Sair</button>`
                        : `<button type="button" onclick="revokeDeviceSession('${encodeURIComponent(dev.device_id)}')" class="px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 bg-rose-50/70 hover:bg-rose-100 transition-colors shrink-0">Encerrar</button>`;

                    const extraPills = [
                        `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-medium"><i class="fas fa-microchip text-[10px] text-slate-400"></i>${dev.os_info}</span>`,
                        `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-medium"><i class="fas fa-globe text-[10px] text-slate-400"></i>${dev.browser_info}</span>`,
                        dev.screen_info ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-medium"><i class="fas fa-display text-[10px] text-slate-400"></i>${dev.screen_info}</span>` : '',
                        dev.locale_info ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-medium"><i class="fas fa-language text-[10px] text-slate-400"></i>${dev.locale_info}</span>` : ''
                    ].filter(Boolean).join('');

                    return `
                        <div class="glass-panel rounded-3xl p-4 space-y-3">
                            <div class="flex items-start gap-3.5">
                                <div class="w-12 h-12 rounded-2xl ${dev.isCurrent ? 'bg-blue-500/15 text-zonne-600' : 'bg-slate-100 text-slate-600'} flex items-center justify-center text-xl shrink-0">
                                    <i class="fas ${iconClass}"></i>
                                </div>
                                <div class="flex-1 min-w-0">
                                    <div class="flex items-center gap-2 flex-wrap">
                                        <span class="font-bold text-sm text-slate-900 truncate">${dev.device_name}</span>
                                        ${statusBadge}
                                    </div>
                                    <p class="text-xs text-slate-500 mt-0.5">
                                        ${formatRelativeTime(dev.last_active_at)}${dev.online_status ? ` • ${dev.online_status}` : ''}
                                    </p>
                                </div>
                                ${actionBtn}
                            </div>
                            <div class="flex flex-wrap gap-1.5 pl-0 sm:pl-15">
                                ${extraPills}
                            </div>
                        </div>
                    `;
                }).join('');
            }

            window.refreshConnectedDevices = async function() {
                const icon = document.getElementById('refreshDevicesIcon');
                if (icon) icon.classList.add('fa-spin');
                await registerCurrentDeviceSession();
                await loadConnectedDevices();
                if (icon) setTimeout(() => icon.classList.remove('fa-spin'), 300);
            };

            window.revokeDeviceSession = async function(encodedDeviceId) {
                const deviceId = decodeURIComponent(encodedDeviceId);
                const result = await Swal.fire({
                    title: 'Encerrar sessão?',
                    text: 'Este dispositivo será desconectado da sua conta.',
                    icon: 'warning',
                    showCancelButton: true,
                    confirmButtonColor: '#e11d48',
                    cancelButtonColor: '#64748b',
                    confirmButtonText: 'Encerrar',
                    cancelButtonText: 'Cancelar'
                });

                if (!result.isConfirmed) return;

                try {
                    if (currentUser) {
                        await supabase
                            .from('user_sessions')
                            .delete()
                            .eq('user_id', currentUser.id)
                            .eq('device_id', deviceId);
                    }
                    await loadConnectedDevices();
                    Swal.fire({
                        icon: 'success',
                        title: 'Sessão encerrada',
                        timer: 1400,
                        showConfirmButton: false
                    });
                } catch (err) {
                    Swal.fire('Erro', 'Não foi possível encerrar a sessão: ' + err.message, 'error');
                }
            };

            window.signOutOtherDevices = async function() {
                const result = await Swal.fire({
                    title: 'Encerrar outros dispositivos?',
                    text: 'Todas as outras sessões ativas serão desconectadas.',
                    icon: 'warning',
                    showCancelButton: true,
                    confirmButtonColor: '#e11d48',
                    cancelButtonColor: '#64748b',
                    confirmButtonText: 'Encerrar todos',
                    cancelButtonText: 'Cancelar'
                });

                if (!result.isConfirmed) return;

                const currentDeviceId = getOrCreateLocalDeviceId();
                try {
                    if (currentUser) {
                        await supabase
                            .from('user_sessions')
                            .delete()
                            .eq('user_id', currentUser.id)
                            .neq('device_id', currentDeviceId);
                    }
                    await loadConnectedDevices();
                    Swal.fire({
                        icon: 'success',
                        title: 'Outros dispositivos desconectados',
                        timer: 1500,
                        showConfirmButton: false
                    });
                } catch (err) {
                    Swal.fire('Erro', 'Não foi possível encerrar as outras sessões: ' + err.message, 'error');
                }
            };

            async function loadProfile() {
                const { data } = await supabase.from('profiles').select('*').eq('id', currentUser.id).single();
                if (!data) return;

                currentProfile = data;
                fillForm();
                updateUI();
                checkDeletionStatus();
            }

            function fillForm() {
                if (!currentProfile) return;

                selectedAvatarFile = null;
                previewAvatarDataUrl = null;
                photoRemoved = false;
                document.getElementById('avatarInput').value = '';

                document.getElementById('fullName').value = currentProfile.full_name || '';
                document.getElementById('username').value = currentProfile.username || '';
                document.getElementById('bio').value = currentProfile.bio || '';
                document.getElementById('bioCount').textContent = (currentProfile.bio || '').length;
                document.getElementById('email').value = currentUser.email || '';

                selectedColor = currentProfile.avatar_color || '#2563eb';
                document.querySelectorAll('.color-swatch').forEach(el => {
                    const isMatch = el.dataset.color === selectedColor;
                    el.classList.toggle('active', isMatch);
                    el.innerHTML = isMatch ? '<i class="fas fa-check"></i>' : '';
                });

                syncPhotoAndColorState();
            }

            function updateUI() {
                if (!currentProfile) return;

                const avatarEl = document.getElementById('userAvatar');
                const profileSummary = document.getElementById('profileSummary');

                let avatarHtml = '';
                if (currentProfile.avatar_url) {
                    avatarHtml = `<img src="${currentProfile.avatar_url}" alt="Avatar" class="w-full h-full object-cover">`;
                } else {
                    const color = currentProfile.avatar_color || '#2563eb';
                    const initial = (currentProfile.full_name || 'U')[0].toUpperCase();
                    avatarHtml = `<div class="w-full h-full flex items-center justify-center font-bold text-white" style="background:${color};">${initial}</div>`;
                }

                avatarEl.innerHTML = avatarHtml;

                if (profileSummary) {
                    profileSummary.innerHTML = `
                        <div class="w-16 h-16 rounded-full overflow-hidden ring-2 ring-blue-200 shrink-0 text-2xl">
                            ${avatarHtml}
                        </div>
                        <div class="flex-1 min-w-0">
                            <div class="profile-summary-name">
                                <span class="profile-name-text font-bold text-lg text-slate-900">${currentProfile.full_name || 'Usuário Zonne'}</span>
                                ${getVerifiedBadgeHtml(currentProfile)}
                            </div>
                            <div class="text-sm text-slate-500 truncate">@${currentProfile.username || 'usuario'}</div>
                            ${currentProfile.bio ? `<p class="text-xs text-slate-400 mt-1 line-clamp-1">${currentProfile.bio}</p>` : ''}
                        </div>
                        <button onclick="openScreen('screen-profile')" class="px-3.5 py-2 rounded-xl bg-blue-50 text-zonne-600 hover:bg-zonne-500 hover:text-white text-xs font-semibold transition-colors shrink-0">
                            Editar
                        </button>
                    `;
                }
            }

            function updateAvatarPreview() {
                const preview = document.getElementById('avatarPreview');
                if (!preview) return;

                if (!photoRemoved && previewAvatarDataUrl) {
                    preview.innerHTML = `<img src="${previewAvatarDataUrl}" alt="Avatar" class="w-full h-full object-cover">`;
                    return;
                }

                if (!photoRemoved && currentProfile && currentProfile.avatar_url) {
                    preview.innerHTML = `<img src="${currentProfile.avatar_url}" alt="Avatar" class="w-full h-full object-cover">`;
                    return;
                }

                const initial = ((currentProfile && currentProfile.full_name) || 'U')[0].toUpperCase();
                preview.innerHTML = `<div class="w-full h-full flex items-center justify-center" style="background:${selectedColor};">${initial}</div>`;
            }

            // ============================================================
            // UPLOAD DE AVATAR & CORES
            // ============================================================
            document.getElementById('avatarInput').addEventListener('change', function(e) {
                const file = e.target.files[0];
                if (!file) return;

                if (file.size > 5 * 1024 * 1024) {
                    Swal.fire('Arquivo muito grande', 'A imagem deve ter no máximo 5MB.', 'error');
                    return;
                }

                selectedAvatarFile = file;
                photoRemoved = false;
                const reader = new FileReader();
                reader.onload = function(ev) {
                    previewAvatarDataUrl = ev.target.result;
                    syncPhotoAndColorState();
                };
                reader.readAsDataURL(file);
            });

            document.querySelectorAll('.color-swatch').forEach(el => {
                el.onclick = function() {
                    if (hasActivePhoto()) return;
                    document.querySelectorAll('.color-swatch').forEach(c => {
                        c.classList.remove('active');
                        c.innerHTML = '';
                    });
                    this.classList.add('active');
                    this.innerHTML = '<i class="fas fa-check"></i>';
                    selectedColor = this.dataset.color;
                    updateAvatarPreview();
                    syncSaveButtonVisibility();
                };
            });

            document.getElementById('fullName').addEventListener('input', syncSaveButtonVisibility);
            document.getElementById('username').addEventListener('input', syncSaveButtonVisibility);

            document.getElementById('bio').addEventListener('input', function() {
                document.getElementById('bioCount').textContent = this.value.length;
                syncSaveButtonVisibility();
            });

            // ============================================================
            // SALVAR PERFIL
            // ============================================================
            window.saveProfile = async function() {
                const fullName = document.getElementById('fullName').value.trim();
                const username = document.getElementById('username').value.trim();
                const bio = document.getElementById('bio').value.trim();

                if (!fullName) {
                    Swal.fire('Atenção', 'O nome completo é obrigatório.', 'warning');
                    return;
                }
                if (!username || !/^[a-zA-Z0-9_]+$/.test(username)) {
                    Swal.fire('Atenção', 'Informe um nome de usuário válido (letras, números e _).', 'warning');
                    return;
                }

                const confirmSave = await Swal.fire({
                    title: 'Salvar alterações?',
                    text: 'Deseja salvar mesmo as alterações feitas no seu perfil?',
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonColor: '#2563eb',
                    cancelButtonColor: '#64748b',
                    confirmButtonText: 'Sim, salvar',
                    cancelButtonText: 'Não salvar'
                });

                if (!confirmSave.isConfirmed) return;

                const btn = document.getElementById('saveProfileBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...';

                try {
                    let avatarUrl = photoRemoved ? null : currentProfile.avatar_url;

                    if (selectedAvatarFile) {
                        const fileExt = selectedAvatarFile.name.split('.').pop();
                        const fileName = `${currentUser.id}-avatar-${Date.now()}.${fileExt}`;

                        const { error: uploadError } = await supabase.storage
                            .from('avatars')
                            .upload(fileName, selectedAvatarFile, { cacheControl: '3600' });

                        if (uploadError) throw uploadError;

                        const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(fileName);
                        avatarUrl = urlData.publicUrl;
                    }

                    const colorToSave = avatarUrl ? currentProfile.avatar_color : selectedColor;

                    const { error } = await supabase
                        .from('profiles')
                        .update({
                            full_name: fullName,
                            username: username,
                            bio: bio,
                            avatar_url: avatarUrl,
                            avatar_color: colorToSave
                        })
                        .eq('id', currentUser.id);

                    if (error) throw error;

                    currentProfile = { ...currentProfile, full_name: fullName, username, bio, avatar_url: avatarUrl, avatar_color: colorToSave };
                    selectedAvatarFile = null;
                    previewAvatarDataUrl = null;
                    photoRemoved = false;
                    syncPhotoAndColorState();
                    updateUI();

                    Swal.fire({
                        icon: 'success',
                        title: 'Perfil atualizado!',
                        timer: 1500,
                        showConfirmButton: false
                    });
                } catch (error) {
                    Swal.fire('Erro', 'Não foi possível salvar: ' + error.message, 'error');
                }

                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Salvar alterações';
            };

            // ============================================================
            // SEGURANÇA E ALTERAÇÃO DE SENHA
            // ============================================================
            window.verifyCurrentPassword = async function() {
                const pwd = document.getElementById('currentPassword').value;
                if (!pwd) {
                    Swal.fire('Atenção', 'Digite sua senha atual.', 'warning');
                    return;
                }

                const btn = document.getElementById('verifyPasswordBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Verificando...';

                try {
                    const { error } = await supabase.auth.signInWithPassword({
                        email: currentUser.email,
                        password: pwd
                    });

                    if (error) {
                        Swal.fire('Senha incorreta', 'A senha informada está errada.', 'error');
                        btn.disabled = false;
                        btn.innerHTML = '<i class="fas fa-arrow-right"></i> Continuar';
                        return;
                    }

                    document.getElementById('currentPassword').value = '';
                    openScreen('screen-change-password');
                } catch (err) {
                    Swal.fire('Erro', err.message, 'error');
                }

                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-arrow-right"></i> Continuar';
            };

            window.changePassword = async function() {
                const newPass = document.getElementById('newPassword').value;
                const confirmPass = document.getElementById('confirmPassword').value;

                if (!newPass || newPass.length < 6) {
                    Swal.fire('Atenção', 'A nova senha deve ter pelo menos 6 caracteres.', 'warning');
                    return;
                }
                if (newPass !== confirmPass) {
                    Swal.fire('Atenção', 'As senhas não coincidem.', 'warning');
                    return;
                }

                const btn = document.getElementById('changePasswordBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Atualizando...';

                try {
                    const { error } = await supabase.auth.updateUser({ password: newPass });
                    if (error) throw error;

                    Swal.fire({
                        icon: 'success',
                        title: 'Senha alterada com sucesso!',
                        timer: 1500,
                        showConfirmButton: false
                    });

                    closeScreen('screen-change-password');
                    closeScreen('screen-verify-password');
                } catch (error) {
                    Swal.fire('Erro', error.message, 'error');
                }

                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Atualizar senha';
            };

            // ============================================================
            // LOGOUT & EXCLUSÃO DE CONTA
            // ============================================================
            window.confirmLogout = function() {
                Swal.fire({
                    title: 'Sair da conta?',
                    text: 'Você precisará entrar novamente para acessar seu perfil.',
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonColor: '#2563eb',
                    cancelButtonColor: '#64748b',
                    confirmButtonText: 'Sim, sair',
                    cancelButtonText: 'Cancelar'
                }).then(async (result) => {
                    if (result.isConfirmed) {
                        await supabase.auth.signOut();
                        window.location.href = 'index.html';
                    }
                });
            };

            window.showTermsModal = function(title) {
                const content = title === 'Termos de Uso'
                    ? '• Todos os seus dados (posts, mensagens e fotos) serão removidos permanentemente após 15 dias.<br><br>• Após esse prazo, a conta não poderá ser recuperada.<br><br>• Você pode cancelar a solicitação a qualquer momento durante os 15 dias de carência.'
                    : '• Seus dados nunca são vendidos ou compartilhados com terceiros.<br><br>• Backups criptografados são purgados em até 30 dias adicionais.<br><br>• Dúvidas: privacidade@zonne.app';

                Swal.fire({
                    title: title,
                    html: `<div class="text-left text-xs leading-relaxed text-slate-600">${content}</div>`,
                    confirmButtonColor: '#2563eb',
                    confirmButtonText: 'Entendi'
                });
            };

            function resetDeleteFlow() {
                if (currentProfile && currentProfile.delete_requested_at) return;
                deleteGoToStep(1);
                document.getElementById('termsAccepted').checked = false;
                document.getElementById('termsContinueBtn').disabled = true;
                document.getElementById('deleteReason').value = '';
                document.getElementById('deleteDetails').value = '';
                document.getElementById('deletePassword').value = '';
            }

            window.deleteGoToStep = function(step) {
                if (step === 3 && !document.getElementById('termsAccepted').checked) {
                    Swal.fire('Atenção', 'Aceite os termos para prosseguir.', 'warning');
                    return;
                }

                document.querySelectorAll('.delete-step').forEach(el => {
                    el.classList.toggle('active', el.dataset.step === String(step));
                });

                document.querySelectorAll('.step-dot').forEach(el => {
                    const s = parseInt(el.dataset.step, 10);
                    el.className = 'step-dot h-2 rounded-full transition-all ' + 
                        (s === step ? 'w-8 bg-zonne-500' : (s < step ? 'w-2 bg-zonne-500/60' : 'w-2 bg-blue-200'));
                });
            };

            document.getElementById('termsAccepted').addEventListener('change', function() {
                document.getElementById('termsContinueBtn').disabled = !this.checked;
            });

            async function checkDeletionStatus() {
                const statusBox = document.getElementById('deleteStatus');
                const flow = document.getElementById('deleteFlow');

                if (!currentProfile || !currentProfile.delete_requested_at) {
                    flow.style.display = 'block';
                    statusBox.style.display = 'none';
                    return;
                }

                const requestedDate = new Date(currentProfile.delete_requested_at);
                const diffDays = Math.floor((new Date() - requestedDate) / (1000 * 60 * 60 * 24));
                const remaining = Math.max(0, 15 - diffDays);

                flow.style.display = 'none';
                statusBox.style.display = 'block';
                document.getElementById('deleteCountdown').textContent = remaining + (remaining === 1 ? ' dia' : ' dias');
            }

            window.requestAccountDeletion = async function() {
                const pwd = document.getElementById('deletePassword').value;
                if (!pwd) {
                    Swal.fire('Atenção', 'Digite sua senha para confirmar.', 'warning');
                    return;
                }

                const btn = document.getElementById('confirmDeleteBtn');
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processando...';

                try {
                    const { error: authError } = await supabase.auth.signInWithPassword({
                        email: currentUser.email,
                        password: pwd
                    });

                    if (authError) {
                        Swal.fire('Senha incorreta', 'Verifique sua senha e tente novamente.', 'error');
                        btn.disabled = false;
                        btn.innerHTML = '<i class="fas fa-trash-can"></i> Confirmar exclusão da conta';
                        return;
                    }

                    const result = await Swal.fire({
                        title: 'Confirmar exclusão?',
                        text: 'Sua conta entrará em período de carência de 15 dias.',
                        icon: 'warning',
                        showCancelButton: true,
                        confirmButtonColor: '#e11d48',
                        cancelButtonColor: '#64748b',
                        confirmButtonText: 'Sim, excluir',
                        cancelButtonText: 'Cancelar'
                    });

                    if (!result.isConfirmed) {
                        btn.disabled = false;
                        btn.innerHTML = '<i class="fas fa-trash-can"></i> Confirmar exclusão da conta';
                        return;
                    }

                    const now = new Date().toISOString();
                    const { error } = await supabase
                        .from('profiles')
                        .update({
                            delete_requested_at: now,
                            delete_reason: document.getElementById('deleteReason').value || 'Não informado',
                            delete_details: document.getElementById('deleteDetails').value.trim() || null
                        })
                        .eq('id', currentUser.id);

                    if (error) throw error;

                    currentProfile.delete_requested_at = now;
                    await checkDeletionStatus();

                    Swal.fire({
                        icon: 'success',
                        title: 'Solicitação registrada',
                        timer: 1800,
                        showConfirmButton: false
                    });
                } catch (error) {
                    Swal.fire('Erro', error.message, 'error');
                }

                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-trash-can"></i> Confirmar exclusão da conta';
            };

            window.cancelDeletion = async function() {
                const result = await Swal.fire({
                    title: 'Cancelar exclusão?',
                    text: 'Sua conta voltará ao normal imediatamente.',
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonColor: '#059669',
                    cancelButtonColor: '#64748b',
                    confirmButtonText: 'Sim, manter conta',
                    cancelButtonText: 'Voltar'
                });

                if (!result.isConfirmed) return;

                try {
                    const { error } = await supabase
                        .from('profiles')
                        .update({
                            delete_requested_at: null,
                            delete_reason: null,
                            delete_details: null
                        })
                        .eq('id', currentUser.id);

                    if (error) throw error;

                    currentProfile.delete_requested_at = null;
                    await checkDeletionStatus();
                    resetDeleteFlow();

                    Swal.fire({
                        icon: 'success',
                        title: 'Exclusão cancelada!',
                        timer: 1500,
                        showConfirmButton: false
                    });
                } catch (error) {
                    Swal.fire('Erro', error.message, 'error');
                }
            };

            async function loadNotifications() {
                const { data } = await supabase.from('notifications').select('id').eq('user_id', currentUser.id).eq('read', false);
                const badge = document.getElementById('notifBadge');
                if (data && data.length > 0) {
                    badge.style.display = 'flex';
                    badge.textContent = data.length > 9 ? '9+' : data.length;
                }
            }
            
                        // ============================================================
            // NOTIFICAÇÕES PUSH (PERMISSÃO DO NAVEGADOR)
            // ============================================================
            const PUSH_PREF_STORAGE_KEY = 'zonne_push_enabled';
            
            function isPushSupported() {
                return typeof window !== 'undefined' &&
                    'Notification' in window &&
                    'serviceWorker' in navigator;
            }
            
            function getPushPreference() {
                try {
                    return localStorage.getItem(PUSH_PREF_STORAGE_KEY) === 'true';
                } catch (_) {
                    return false;
                }
            }
            
            function setPushPreference(value) {
                try {
                    localStorage.setItem(PUSH_PREF_STORAGE_KEY, value ? 'true' : 'false');
                } catch (_) { /* silencioso */ }
            }
            
            function updatePushNotifUI() {
                const item = document.getElementById('pushNotifItem');
                const status = document.getElementById('pushNotifStatus');
                if (!item || !status) return;
                
                const supported = isPushSupported();
                
                if (!supported) {
                    item.classList.remove('push-active');
                    item.style.opacity = '0.55';
                    item.style.pointerEvents = 'none';
                    status.textContent = 'Notificações não suportadas neste navegador';
                    status.classList.remove('text-emerald-600');
                    status.classList.add('text-slate-500');
                    return;
                }
                
                item.style.opacity = '';
                item.style.pointerEvents = '';
                
                const permission = Notification.permission;
                const prefEnabled = getPushPreference();
                const isActive = permission === 'granted' && prefEnabled;
                
                item.classList.toggle('push-active', isActive);
                
                if (permission === 'denied') {
                    status.textContent = 'Notificações bloqueadas — ative nas configurações do navegador';
                    status.classList.remove('text-emerald-600');
                    status.classList.add('text-rose-500');
                } else if (isActive) {
                    status.textContent = 'Notificações ativadas neste dispositivo';
                    status.classList.remove('text-slate-500');
                    status.classList.add('text-emerald-600');
                } else if (permission === 'granted' && !prefEnabled) {
                    status.textContent = 'Permissão concedida — toque para ativar';
                    status.classList.remove('text-emerald-600');
                    status.classList.add('text-slate-500');
                } else {
                    status.textContent = 'Toque para ativar notificações neste dispositivo';
                    status.classList.remove('text-emerald-600', 'text-rose-500');
                    status.classList.add('text-slate-500');
                }
            }

window.togglePushNotifications = async function() {
    try {
        // Chama a função do ficheiro push.js que criaste
        const ativou = await window.ZonnePush.toggle();
        
        const item = document.getElementById('pushNotifItem');
        const status = document.getElementById('pushNotifStatus');
        
        if (ativou) {
            item.classList.add('push-active');
            status.textContent = 'Notificações ativadas neste dispositivo';
            status.classList.add('text-emerald-600');
            status.classList.remove('text-slate-500');
        } else {
            item.classList.remove('push-active');
            status.textContent = 'Toque para ativar notificações neste dispositivo';
            status.classList.remove('text-emerald-600');
            status.classList.add('text-slate-500');
        }
    } catch (e) {
        if (e.message === 'BLOQUEADO') {
            Swal.fire('Bloqueado', 'Permita notificações nas configurações do seu navegador.', 'warning');
        } else {
            Swal.fire('Aviso', 'Permissão não concedida.', 'info');
        }
    }
};

            // Sincroniza a UI ao carregar a página
            document.addEventListener('DOMContentLoaded', updatePushNotifUI);
            
            // (Opcional) Re-sincroniza quando o usuário voltar à aba
            document.addEventListener('visibilitychange', function() {
                if (document.visibilityState === 'visible') updatePushNotifUI();
            });

            document.addEventListener('DOMContentLoaded', init);
        })();
