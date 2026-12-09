  (function() {
        'use strict';
        // DOM
        // ============================================================
        const loginForm = document.getElementById('loginForm');
        const registerForm = document.getElementById('registerForm');
        const modeSwitch = document.getElementById('modeSwitch');
        const glider = document.getElementById('glider');
        const authTitle = document.getElementById('authTitle');
        const authSubtitle = document.getElementById('authSubtitle');
        const alertEl = document.getElementById('alert');
        const alertMsg = document.getElementById('alertMsg');
        const authContent = document.getElementById('authContent');
        const successWrap = document.getElementById('successWrap');
        const sessionSplash = document.getElementById('sessionSplash');

        const avatarFrame = document.getElementById('avatarFrame');
        const avatarInner = document.getElementById('avatarInner');
        const avatarIcon = document.getElementById('avatarIcon');
        const avatarInput = document.getElementById('avatarInput');
        const uploadBar = document.getElementById('uploadBar');
        const uploadFill = document.getElementById('uploadFill');
        const uploadLabel = document.getElementById('uploadLabel');

        // Personagem SVG
        const characterStage = document.getElementById('characterStage');
        const characterSvg = document.getElementById('characterSvg');
        const charTuft = document.getElementById('charTuft');
        const charBrowLeft = document.getElementById('charBrowLeft');
        const charBrowRight = document.getElementById('charBrowRight');
        const leftPupilGroup = document.getElementById('leftPupilGroup');
        const rightPupilGroup = document.getElementById('rightPupilGroup');
        const leftPupilScale = document.getElementById('leftPupilScale');
        const rightPupilScale = document.getElementById('rightPupilScale');
        const leftEyelid = document.getElementById('leftEyelid');
        const rightEyelid = document.getElementById('rightEyelid');

        // ============================================================
        // STATE
        // ============================================================
        let currentStep = 1;
        const TOTAL_STEPS = 3;
        let selectedColor = '#2563eb';
        let avatarFile = null;
        let avatarPreviewUrl = null;
        let isRedirecting = false;

        // Estado do personagem interativo
        let eyesClosed = false;
        let activeTextInput = null;
        let currentNx = 0;
        let currentNy = 0;
        let pupilPulseScale = 1;
        let pulseTimeout = null;
        let blinkTimer = null;

        // ============================================================
        // UTILITÁRIOS DE COR DO PERSONAGEM
        // ============================================================
        function hexToRgb(hex) {
            const clean = hex.replace('#', '');
            const full = clean.length === 3
                ? clean.split('').map(c => c + c).join('')
                : clean;
            const num = parseInt(full, 16);
            return {
                r: (num >> 16) & 255,
                g: (num >> 8) & 255,
                b: num & 255
            };
        }

        function mixColor(hex, targetRgb, weight) {
            const src = hexToRgb(hex);
            const r = Math.round(src.r * (1 - weight) + targetRgb.r * weight);
            const g = Math.round(src.g * (1 - weight) + targetRgb.g * weight);
            const b = Math.round(src.b * (1 - weight) + targetRgb.b * weight);
            return `rgb(${r}, ${g}, ${b})`;
        }

        function applyCharacterThemeColor(hexColor) {
            const softBg1 = mixColor(hexColor, { r: 255, g: 255, b: 255 }, 0.88);
            const softBg2 = mixColor(hexColor, { r: 255, g: 255, b: 255 }, 0.74);
            const borderTint = mixColor(hexColor, { r: 255, g: 255, b: 255 }, 0.55);
            const darkStroke = mixColor(hexColor, { r: 15, g: 23, b: 42 }, 0.45);
            const secondaryTuft = mixColor(hexColor, { r: 255, g: 255, b: 255 }, 0.32);

            // Atualiza também as variáveis CSS principais para harmonizar com a cor do perfil
            document.documentElement.style.setProperty('--purple', hexColor);
            document.documentElement.style.setProperty('--purple-2', secondaryTuft);

            document.getElementById('gradStop1').setAttribute('stop-color', softBg1);
            document.getElementById('gradStop2').setAttribute('stop-color', softBg2);
            document.getElementById('tuftStop1').setAttribute('stop-color', hexColor);
            document.getElementById('tuftStop2').setAttribute('stop-color', secondaryTuft);
            document.getElementById('charAntennaStem').setAttribute('stroke', hexColor);
            document.getElementById('charCheekLeft').setAttribute('fill', hexColor);
            document.getElementById('charCheekRight').setAttribute('fill', hexColor);

            document.getElementById('charHeadOutline').setAttribute('stroke', borderTint);
            document.getElementById('leftEyeRing').setAttribute('stroke', borderTint);
            document.getElementById('rightEyeRing').setAttribute('stroke', borderTint);

            document.getElementById('leftIris').setAttribute('fill', hexColor);
            document.getElementById('rightIris').setAttribute('fill', hexColor);

            document.getElementById('charBrowLeft').setAttribute('stroke', darkStroke);
            document.getElementById('charBrowRight').setAttribute('stroke', darkStroke);
            document.getElementById('charMouth').setAttribute('stroke', darkStroke);
            document.getElementById('closedArcLeft').setAttribute('stroke', darkStroke);
            document.getElementById('closedArcRight').setAttribute('stroke', darkStroke);

            leftEyelid.setAttribute('fill', softBg2);
            rightEyelid.setAttribute('fill', softBg2);

            characterStage.style.background = `radial-gradient(circle at 50% 55%, ${softBg2} 0%, ${softBg1} 62%, rgba(255, 255, 255, 0) 85%)`;
            characterSvg.style.filter = `drop-shadow(0 12px 24px ${hexColor}33)`;
        }

        // ============================================================
        // ANIMAÇÃO INTERATIVA DE OLHOS E EXPRESSÕES (SVG)
        // ============================================================
        function clamp(val, min, max) {
            return Math.max(min, Math.min(max, val));
        }

        function updateCharacterPose() {
            const maxOffsetX = 8.0;
            const maxOffsetY = 8.0;
            const moveX = currentNx * maxOffsetX;
            const moveY = currentNy * maxOffsetY;

            const pupilTransform = `translate(${moveX.toFixed(2)}px, ${moveY.toFixed(2)}px)`;
            leftPupilGroup.style.transform = pupilTransform;
            rightPupilGroup.style.transform = pupilTransform;

            // A escala da pupila é aplicada em um grupo interno com transform-origin centralizado no olho,
            // evitando qualquer desvio de posição ao clicar
            const scaleTransform = `scale(${pupilPulseScale})`;
            leftPupilScale.style.transform = scaleTransform;
            rightPupilScale.style.transform = scaleTransform;

            // Sobrancelhas articuladas
            const pulseLift = pupilPulseScale > 1 ? -3.0 : 0;
            const browY = eyesClosed ? 4 : (currentNy * -3.5 + pulseLift);
            const browTilt = eyesClosed ? 0 : (currentNx * 6.0);

            charBrowLeft.style.transform = `translateY(${browY.toFixed(2)}px) rotate(${(-browTilt).toFixed(2)}deg)`;
            charBrowRight.style.transform = `translateY(${browY.toFixed(2)}px) rotate(${browTilt.toFixed(2)}deg)`;

            // Antena superior
            const tuftX = currentNx * 3.5;
            const tuftRot = currentNx * 9;
            charTuft.style.transform = `translateX(${tuftX.toFixed(2)}px) rotate(${tuftRot.toFixed(2)}deg)`;
        }

        function setEyesClosed(closed) {
            eyesClosed = closed;
            characterStage.classList.toggle('eyes-closed', closed);
            updateCharacterPose();
        }

        function trackPointer(clientX, clientY) {
            if (eyesClosed || activeTextInput) return;
            const rect = characterSvg.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const range = Math.max(160, window.innerWidth * 0.45);

            currentNx = clamp((clientX - centerX) / range, -1, 1);
            currentNy = clamp((clientY - centerY) / range, -1, 1);
            updateCharacterPose();
        }

        function trackTyping(inputEl) {
            if (eyesClosed) return;
            const len = (inputEl.value || '').length;
            currentNx = clamp((len / 24) * 1.6 - 0.8, -1, 1);
            currentNy = 0.42;
            updateCharacterPose();
        }

        // Rastreamento de mouse e toque
        window.addEventListener('mousemove', (e) => trackPointer(e.clientX, e.clientY), { passive: true });
        window.addEventListener('touchmove', (e) => {
            if (e.touches && e.touches[0]) {
                trackPointer(e.touches[0].clientX, e.touches[0].clientY);
            }
        }, { passive: true });

        // Foco imediato ao clicar na área externa da caixa .field-input (sem interferir no clique direto do input)
        document.querySelectorAll('.field-input').forEach(box => {
            box.addEventListener('click', (e) => {
                if (e.target.tagName === 'INPUT' || e.target.closest('button')) return;
                const inp = box.querySelector('input');
                if (inp) {
                    inp.focus();
                }
            });
        });

        // Reação a cliques (onda visual + leve dilatação/reação das sobrancelhas)
        document.addEventListener('click', (e) => {
            const isFormControl = e.target.closest('input, button, label, a, .field-input, .color-dot, .avatar-frame');

            if (!isFormControl) {
                // Atualiza imediatamente a direção do olhar para o ponto clicado
                if (!activeTextInput) {
                    trackPointer(e.clientX, e.clientY);
                }

                const ripple = document.createElement('span');
                ripple.className = 'click-ripple';
                ripple.style.left = `${e.clientX}px`;
                ripple.style.top = `${e.clientY}px`;
                ripple.style.borderColor = selectedColor;
                document.body.appendChild(ripple);
                ripple.addEventListener('animationend', () => ripple.remove());
            }

            if (!eyesClosed) {
                pupilPulseScale = 1.15;
                updateCharacterPose();
                clearTimeout(pulseTimeout);
                pulseTimeout = setTimeout(() => {
                    pupilPulseScale = 1;
                    updateCharacterPose();
                }, 320);
            }
        }, { passive: true });

        // Vincula comportamento aos inputs (texto vs senha)
        function bindFieldReactions() {
            const inputs = document.querySelectorAll('#authContent input');
            inputs.forEach(input => {
                if (input.type === 'checkbox' || input.type === 'file') return;

                input.addEventListener('focus', () => {
                    if (input.dataset.isPassword === 'true' || input.type === 'password') {
                        activeTextInput = null;
                        setEyesClosed(true);
                    } else {
                        setEyesClosed(false);
                        activeTextInput = input;
                        trackTyping(input);
                    }
                });

                input.addEventListener('input', () => {
                    if (input.dataset.isPassword === 'true' || input.type === 'password') {
                        setEyesClosed(true);
                    } else {
                        activeTextInput = input;
                        trackTyping(input);
                    }
                });

                input.addEventListener('blur', () => {
                    // Limpa imediatamente o input ativo para que o clique no próximo campo não seja bloqueado
                    if (activeTextInput === input) {
                        activeTextInput = null;
                    }
                    requestAnimationFrame(() => {
                        const active = document.activeElement;
                        const isAnyPwFocused = active && (active.dataset.isPassword === 'true' || active.type === 'password');
                        if (!isAnyPwFocused) {
                            setEyesClosed(false);
                        }
                    });
                });
            });

            ['loginPassword', 'regPassword', 'regConfirm'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.dataset.isPassword = 'true';
            });
        }

        // Piscar natural automático periódico
        function scheduleNaturalBlink() {
            const delay = 2500 + Math.random() * 2500;
            blinkTimer = setTimeout(() => {
                if (!eyesClosed) {
                    leftEyelid.style.transform = 'scaleY(1)';
                    rightEyelid.style.transform = 'scaleY(1)';
                    setTimeout(() => {
                        leftEyelid.style.transform = 'scaleY(0)';
                        rightEyelid.style.transform = 'scaleY(0)';
                    }, 135);
                }
                scheduleNaturalBlink();
            }, delay);
        }

        // ============================================================
        // MODE SWITCH
        // ============================================================
        function positionGlider() {
            const activeBtn = modeSwitch.querySelector('button.active');
            if (!activeBtn) return;
            const btnRect = activeBtn.getBoundingClientRect();
            const switchRect = modeSwitch.getBoundingClientRect();
            glider.style.width = btnRect.width + 'px';
            glider.style.transform = `translateX(${btnRect.left - switchRect.left}px)`;
        }

        window.setMode = function(mode) {
            const buttons = modeSwitch.querySelectorAll('button');
            buttons.forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
            positionGlider();

            document.querySelectorAll('.form').forEach(f => f.classList.remove('active'));
            hideAlert();
            setEyesClosed(false);

            if (mode === 'login') {
                loginForm.classList.add('active');
                authTitle.textContent = 'Bem-vindo de volta';
                authSubtitle.textContent = 'Entre na sua conta para continuar.';
            } else {
                registerForm.classList.add('active');
                authTitle.textContent = 'Crie sua conta';
                authSubtitle.textContent = 'Leva menos de um minuto.';
                resetSteps();
            }
        };

        modeSwitch.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', () => setMode(btn.dataset.mode));
        });

        window.addEventListener('load', positionGlider);
        window.addEventListener('resize', positionGlider);
        setTimeout(positionGlider, 100);

        // ============================================================
        // ALERT
        // ============================================================
        function showAlert(msg, type = 'error') {
            alertEl.className = `alert ${type} visible`;
            alertMsg.textContent = msg;
        }

        function hideAlert() {
            alertEl.className = 'alert';
        }

        // ============================================================
        // TOGGLE PASSWORD
        // ============================================================
        window.togglePw = function(id) {
            const input = document.getElementById(id);
            const icon = input.parentElement.querySelector('.toggle-pw i');
            if (input.type === 'password') {
                input.type = 'text';
                icon.className = 'fas fa-eye-slash';
            } else {
                input.type = 'password';
                icon.className = 'fas fa-eye';
            }
            if (document.activeElement === input) {
                setEyesClosed(true);
            }
        };

        // ============================================================
        // ESQUECEU A SENHA
        // ============================================================
        document.getElementById('forgotPasswordLink').addEventListener('click', async (e) => {
            e.preventDefault();
            hideAlert();
            clearErrors();

            const email = document.getElementById('loginEmail').value.trim();
            if (!isEmail(email)) {
                setError('loginEmail', 'loginEmailError');
                showAlert('Digite seu email acima para enviarmos o link de redefinição.', 'error');
                document.getElementById('loginEmail').focus();
                return;
            }

            try {
                const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
                    redirectTo: window.location.origin + window.location.pathname
                });
                if (error) throw error;
                showAlert('Enviamos um link de recuperação de senha para ' + email + '.', 'success');
            } catch (err) {
                showAlert(err.message || 'Não foi possível enviar o email de recuperação.', 'error');
            }
        });

        // ============================================================
        // FIELD ERRORS
        // ============================================================
        function setError(inputId, errorId) {
            const input = document.getElementById(inputId);
            if (input) input.parentElement.classList.add('error');
            const err = document.getElementById(errorId);
            if (err) err.classList.add('visible');
        }

        function clearErrors() {
            document.querySelectorAll('.field-input').forEach(el => el.classList.remove('error'));
            document.querySelectorAll('.error-text').forEach(el => el.classList.remove('visible'));
        }

        function isEmail(v) {
            return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
        }

        // ============================================================
        // AVATAR & COR DO PERSONAGEM
        // ============================================================
        function extractDominantColorFromImage(imgEl) {
            try {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                canvas.width = 24;
                canvas.height = 24;
                ctx.drawImage(imgEl, 0, 0, 24, 24);
                const data = ctx.getImageData(0, 0, 24, 24).data;
                let r = 0, g = 0, b = 0, count = 0;
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] < 128) continue;
                    r += data[i];
                    g += data[i + 1];
                    b += data[i + 2];
                    count++;
                }
                if (count > 0) {
                    const hex = `#${[Math.round(r / count), Math.round(g / count), Math.round(b / count)]
                        .map(v => v.toString(16).padStart(2, '0')).join('')}`;
                    selectedColor = hex;
                    applyCharacterThemeColor(selectedColor);
                }
            } catch (_) {
                // Mantém a cor selecionada caso a extração não esteja disponível
            }
        }

        avatarFrame.addEventListener('click', (e) => {
            e.stopPropagation();
            avatarInput.value = '';
            avatarInput.click();
        });

        avatarInput.addEventListener('change', function(e) {
            const file = e.target.files[0];
            if (!file) return;

            if (!file.type.startsWith('image/')) {
                showAlert('Selecione uma imagem válida.', 'error');
                return;
            }
            if (file.size > 2 * 1024 * 1024) {
                showAlert('A imagem deve ter no máximo 2MB.', 'error');
                return;
            }

            avatarFile = file;
            const reader = new FileReader();
            reader.onload = function(ev) {
                avatarPreviewUrl = ev.target.result;
                avatarIcon.style.display = 'none';
                const oldImg = avatarInner.querySelector('img');
                if (oldImg) oldImg.remove();
                const img = document.createElement('img');
                img.src = ev.target.result;
                img.alt = 'Avatar';
                img.onload = () => extractDominantColorFromImage(img);
                avatarInner.appendChild(img);
                document.getElementById('revAvatar').textContent = '📷 Foto';
            };
            reader.readAsDataURL(file);
        });

        avatarIcon.style.color = selectedColor;
        avatarInner.style.background = selectedColor + '18';
        avatarInner.style.borderColor = selectedColor + '66';
        applyCharacterThemeColor(selectedColor);

        document.querySelectorAll('.color-dot').forEach(dot => {
            dot.addEventListener('click', function() {
                document.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
                this.classList.add('active');
                selectedColor = this.dataset.color;
                applyCharacterThemeColor(selectedColor);

                avatarFile = null;
                avatarPreviewUrl = null;
                const img = avatarInner.querySelector('img');
                if (img) img.remove();
                avatarIcon.style.display = 'block';
                avatarIcon.style.color = selectedColor;
                avatarInner.style.background = selectedColor + '18';
                avatarInner.style.borderColor = selectedColor + '66';
                document.getElementById('revAvatar').textContent = '🎨 Cor';
            });
        });

        function getAvatarData() {
            if (avatarFile) return { type: 'image', file: avatarFile };
            return { type: 'color', color: selectedColor };
        }

        // ============================================================
        // UPLOAD AVATAR
        // ============================================================
        async function uploadAvatar(userId, file) {
            uploadBar.classList.add('visible');
            uploadFill.style.width = '30%';
            uploadLabel.textContent = 'Enviando... 30%';

            const ext = file.name.split('.').pop();
            const fileName = `${userId}-${Date.now()}.${ext}`;

            uploadFill.style.width = '60%';
            uploadLabel.textContent = 'Enviando... 60%';

            const { error } = await supabaseClient.storage
                .from('avatars')
                .upload(fileName, file, { cacheControl: '3600', upsert: false });

            if (error) {
                uploadBar.classList.remove('visible');
                throw error;
            }

            uploadFill.style.width = '100%';
            uploadLabel.textContent = '✅ Concluído!';

            const { data } = supabaseClient.storage
                .from('avatars')
                .getPublicUrl(fileName);

            setTimeout(() => {
                uploadBar.classList.remove('visible');
                uploadFill.style.width = '0%';
            }, 1500);

            return data.publicUrl;
        }

        // ============================================================
        // STEPS
        // ============================================================
        function updateSteps() {
            document.querySelectorAll('.step-pane').forEach(p => {
                p.classList.toggle('active', +p.dataset.pane === currentStep);
            });

            document.querySelectorAll('.seg').forEach(s => {
                const n = +s.dataset.seg;
                s.classList.toggle('active', n === currentStep);
                s.classList.toggle('done', n < currentStep);
            });

            const btnPrev = document.getElementById('btnPrev');
            const btnNext = document.getElementById('btnNext');
            const btnFinal = document.getElementById('btnFinal');

            btnPrev.disabled = currentStep === 1;

            if (currentStep === TOTAL_STEPS) {
                btnNext.style.display = 'none';
                btnFinal.style.display = 'flex';
                updateReview();
            } else {
                btnNext.style.display = 'flex';
                btnFinal.style.display = 'none';
            }

            const formPanel = document.querySelector('.form-panel');
            if (formPanel && window.innerWidth <= 900) {
                formPanel.scrollTo({ top: 0, behavior: 'smooth' });
            }
        }

        function validateStep(step) {
            let ok = true;

            if (step === 1) {
                const name = document.getElementById('regName').value.trim();
                const user = document.getElementById('regUsername').value.trim();

                if (!name || name.length < 2) {
                    setError('regName', 'regNameError');
                    ok = false;
                }
                if (!user || user.length < 3 || !/^[a-zA-Z0-9_]/.test(user)) {
                    setError('regUsername', 'regUsernameError');
                    ok = false;
                }
            }

            if (step === 2) {
                const email = document.getElementById('regEmail').value.trim();
                const pw = document.getElementById('regPassword').value;
                const cf = document.getElementById('regConfirm').value;

                if (!isEmail(email)) {
                    setError('regEmail', 'regEmailError');
                    ok = false;
                }
                if (pw.length < 6) {
                    setError('regPassword', 'regPasswordError');
                    ok = false;
                }
                if (pw !== cf) {
                    setError('regConfirm', 'regConfirmError');
                    ok = false;
                }
            }

            return ok;
        }

        function updateReview() {
            document.getElementById('revName').textContent = document.getElementById('regName').value || '-';
            document.getElementById('revUsername').textContent = '@' + (document.getElementById('regUsername').value || '-');
            document.getElementById('revEmail').textContent = document.getElementById('regEmail').value || '-';

            const bd = document.getElementById('regBirthdate').value;
            if (bd) {
                const p = bd.split('-');
                document.getElementById('revBirthdate').textContent = `${p[2]}/${p[1]}/${p[0]}`;
            } else {
                document.getElementById('revBirthdate').textContent = '-';
            }
        }

        function resetSteps() {
            currentStep = 1;
            clearErrors();
            updateSteps();
        }

        document.getElementById('btnNext').addEventListener('click', () => {
            if (currentStep < TOTAL_STEPS) {
                clearErrors();
                if (validateStep(currentStep)) {
                    currentStep++;
                    updateSteps();
                }
            }
        });

        document.getElementById('btnPrev').addEventListener('click', () => {
            if (currentStep > 1) {
                currentStep--;
                updateSteps();
            }
        });

        // ============================================================
        // PASSWORD STRENGTH
        // ============================================================
        document.getElementById('regPassword').addEventListener('input', function() {
            const box = document.getElementById('strengthBox');
            const fill = document.getElementById('strengthFill');
            const label = document.getElementById('strengthLabel');
            const v = this.value;

            if (!v) { box.classList.remove('visible'); return; }
            box.classList.add('visible');

            let score = 0;
            if (v.length >= 6) score++;
            if (v.length >= 10) score++;
            if (/[A-Z]/.test(v)) score++;
            if (/[0-9]/.test(v)) score++;
            if (/[^A-Za-z0-9]/.test(v)) score++;

            const levels = [
                { l: 'Muito fraca', c: '#dc2626', w: '20%' },
                { l: 'Fraca', c: '#ea580c', w: '40%' },
                { l: 'Média', c: '#ca8a04', w: '60%' },
                { l: 'Forte', c: '#16a34a', w: '80%' },
                { l: 'Muito forte', c: '#15803d', w: '100%' }
            ];
            const lv = levels[Math.min(score, 4)];
            fill.style.width = lv.w;
            fill.style.background = lv.c;
            label.textContent = lv.l;
            label.style.color = lv.c;
        });

        // ============================================================
        // LOGIN SUBMIT
        // ============================================================
        loginForm.addEventListener('submit', async function(e) {
            e.preventDefault();
            hideAlert();
            clearErrors();

            const email = document.getElementById('loginEmail').value.trim();
            const password = document.getElementById('loginPassword').value;
            const remember = document.getElementById('rememberMe').checked;

            let ok = true;
            if (!isEmail(email)) { setError('loginEmail', 'loginEmailError'); ok = false; }
            if (password.length < 6) { setError('loginPassword', 'loginPasswordError'); ok = false; }
            if (!ok) return;

            const btn = document.getElementById('loginBtn');
            const spinner = document.getElementById('loginSpinner');
            const label = document.getElementById('loginLabel');
            btn.disabled = true;
            spinner.classList.add('active');
            label.classList.add('hidden');

            try {
                const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
                if (error) throw error;

                showAlert('Login realizado! Redirecionando...', 'success');

                if (remember) {
                    localStorage.setItem('session', JSON.stringify(data.session));
                } else {
                    localStorage.removeItem('session');
                }

                isRedirecting = true;
                setTimeout(() => {
                    window.location.replace('feed.html');
                }, 1200);

            } catch (err) {
                showAlert(err.message || 'Erro ao entrar.');
                btn.disabled = false;
                spinner.classList.remove('active');
                label.classList.remove('hidden');
            }
        });

        // ============================================================
        // REGISTER SUBMIT
        // ============================================================
        registerForm.addEventListener('submit', async function(e) {
            e.preventDefault();
            hideAlert();

            if (!validateStep(2)) return;

            const name = document.getElementById('regName').value.trim();
            const username = document.getElementById('regUsername').value.trim();
            const email = document.getElementById('regEmail').value.trim();
            const password = document.getElementById('regPassword').value;
            const birthdate = document.getElementById('regBirthdate').value;
            const avatarData = getAvatarData();

            const btn = document.getElementById('btnFinal');
            const spinner = document.getElementById('regSpinner');
            const label = document.getElementById('regFinalLabel');
            btn.disabled = true;
            spinner.classList.add('active');
            label.style.display = 'none';

            try {
                const { data, error } = await supabaseClient.auth.signUp({
                    email,
                    password,
                    options: {
                        data: {
                            full_name: name,
                            username: username,
                            birthdate: birthdate,
                            avatar_color: avatarData.type === 'color' ? avatarData.color : null
                        }
                    }
                });

                if (error) throw error;

                const userId = data.user.id;
                let avatarUrl = null;

                if (avatarData.type === 'image' && avatarData.file) {
                    try { avatarUrl = await uploadAvatar(userId, avatarData.file); }
                    catch (upErr) { console.warn('Upload falhou:', upErr); }
                }

                if (avatarUrl || avatarData.color) {
                    const upd = {};
                    if (avatarUrl) upd.avatar_url = avatarUrl;
                    if (avatarData.type === 'color') upd.avatar_color = avatarData.color;
                    if (birthdate) upd.birthdate = birthdate;
                    if (name) upd.full_name = name;
                    if (username) upd.username = username;

                    await supabaseClient.from('profiles').update(upd).eq('id', userId);
                }

                authContent.style.display = 'none';
                successWrap.classList.add('visible');

            } catch (err) {
                console.error(err);
                showAlert(err.message || 'Erro ao criar conta.');
                btn.disabled = false;
                spinner.classList.remove('active');
                label.style.display = 'inline';
            }
        });

        // ============================================================
        // VOLTAR AO LOGIN
        // ============================================================
        window.backToLogin = function() {
            successWrap.classList.remove('visible');
            authContent.style.display = 'block';
            setMode('login');
            hideAlert();
        };

        // ============================================================
        // SESSION CHECK
        // ============================================================
        async function checkSession() {
            try {
                const { data: { session }, error } = await supabaseClient.auth.getSession();

                if (!error && session) {
                    redirectToFeed();
                    return;
                }

                const saved = localStorage.getItem('session');
                if (saved) {
                    try {
                        const parsed = JSON.parse(saved);
                        const { data, error: setErr } = await supabaseClient.auth.setSession(parsed);

                        if (!setErr && data.session) {
                            redirectToFeed();
                            return;
                        }
                    } catch (parseErr) {
                        localStorage.removeItem('session');
                    }
                }

                releaseUI();

            } catch (e) {
                console.warn('Erro ao verificar sessão:', e);
                releaseUI();
            }
        }

        function redirectToFeed() {
            isRedirecting = true;
            sessionSplash.classList.add('visible');
            window.location.replace('feed.html');
        }

        function releaseUI() {
            sessionSplash.classList.remove('visible');
        }

        // ============================================================
        // LISTENER
        // ============================================================
        supabaseClient.auth.onAuthStateChange((event, session) => {
            if (event === 'SIGNED_IN' && session && !isRedirecting) {
                if (!window.location.pathname.includes('feed.html')) {
                    redirectToFeed();
                }
            }
            if (event === 'SIGNED_OUT') {
                localStorage.removeItem('session');
            }
        });

        // ============================================================
        // INIT
        // ============================================================
        bindFieldReactions();
        scheduleNaturalBlink();
        updateSteps();
        sessionSplash.classList.add('visible');
        checkSession();

    })();
