(function () {
  'use strict';

  const STORAGE_KEY = 'kronos_lab_v1';
  const DEFAULTS = window.KRONOS_DEFAULTS;
  const REST_OPTIONS = [60, 90, 120, 180];
  const EQUIPMENT_OPTIONS = ['Barra', 'Mancuernas', 'Máquina', 'Polea', 'Kettlebell', 'Saco', 'Peso corporal', 'Otro'];
  const INJURY_OPTIONS = ['Ninguna', 'Hombros', 'Espalda baja', 'Rodillas', 'Muñecas'];

  // ---------- Root Multi-Profile Store ----------
  let rootStore = loadRootStore();
  let currentTab = 'train';
  let selectedMuscleFilter = 'Todos';
  let selectedDisciplineFilter = 'Todas';
  let exerciseSearchQuery = '';
  let calendarDate = new Date();
  let selectedCalendarDayKey = null;
  let selectedProgressExerciseId = null;

  let activeDurationInterval = null;
  let restTimerState = {
    active: false,
    durationSec: 90,
    endTime: 0,
    intervalId: null
  };
  let audioCtx = null;
  let deferredInstallPrompt = null;

  function cloneSafe(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function createProfileData(name, age, weightKg, goal, daysPerWeek, injuries) {
    return {
      profile: {
        name: String(name || 'Atleta').slice(0, 40),
        age: Math.max(14, Math.min(99, Number(age) || 28)),
        weightKg: Math.max(35, Math.min(250, Number(weightKg) || 75)),
        goal: goal || 'recomp', // 'cut' | 'recomp' | 'bulk'
        daysPerWeek: Math.max(1, Math.min(7, Number(daysPerWeek) || 4)),
        injuries: Array.isArray(injuries) ? injuries : []
      },
      context: {
        space: 'gym',
        disciplines: ['Fuerza']
      },
      exercises: cloneSafe(DEFAULTS.INITIAL_EXERCISES),
      routines: [],
      workouts: [],
      activeWorkout: null,
      nutrition: {
        adherenceDays: [], // ['YYYY-MM-DD']
        calorieAdjustment: 0
      },
      checkins: [], // [{ id, date, weightKg, energy, notes }]
      settings: {
        defaultRestSec: 90,
        soundEnabled: true,
        vibrateEnabled: true
      },
      lastBackupAt: null
    };
  }

  function loadRootStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.profiles && parsed.activeProfileId && parsed.profiles[parsed.activeProfileId]) {
          return parsed;
        }
      }
    } catch (err) {
      console.error('Error leyendo kronos_lab_v1:', err);
    }
    const defaultId = 'prof-main';
    return {
      version: 1,
      activeProfileId: defaultId,
      profiles: {
        [defaultId]: createProfileData('Atleta Principal', 28, 76, 'recomp', 4, [])
      }
    };
  }

  function getActiveData() {
    return rootStore.profiles[rootStore.activeProfileId];
  }

  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rootStore));
    } catch (err) {
      console.error('Error guardando kronos_lab_v1:', err);
      showToast('No se pudo guardar en almacenamiento local');
    }
  }

  // ---------- Security & Escaping ----------
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeText(str, maxLen) {
    return String(str ?? '').trim().slice(0, maxLen || 80);
  }

  // ---------- Formatting ----------
  function formatDurationClock(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }

  function formatRestClock(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatDurationHuman(totalSec) {
    const mins = Math.round(totalSec / 60);
    if (mins < 60) return `${Math.max(1, mins)} min`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  function formatNumber(n) {
    return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(n);
  }

  function toDayKey(dateInput) {
    const d = new Date(dateInput);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatDateShort(iso) {
    return new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  function formatDateTime(iso) {
    return new Date(iso).toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function getExerciseById(id) {
    return getActiveData().exercises.find((e) => e.id === id) || null;
  }

  function estimate1RM(kg, reps) {
    const w = Number(kg) || 0;
    const r = Number(reps) || 0;
    if (w <= 0 || r <= 0) return 0;
    if (r === 1) return w;
    return +(w * (1 + r / 30)).toFixed(1);
  }

  function getExerciseHistoryStats(exerciseId) {
    const data = getActiveData();
    let bestWeight = 0;
    let best1RM = 0;
    let totalSets = 0;
    const sessions = [];

    const chronological = [...data.workouts].sort((a, b) => new Date(a.finishedAt) - new Date(b.finishedAt));
    for (const w of chronological) {
      const exEntry = (w.exercises || []).find((ex) => ex.exerciseId === exerciseId);
      if (!exEntry) continue;
      const done = (exEntry.sets || []).filter((s) => s.completed);
      if (!done.length) continue;

      let sMaxW = 0;
      let sMaxRM = 0;
      for (const s of done) {
        const kg = Number(s.kg) || 0;
        const reps = Number(s.reps) || 0;
        const rm = estimate1RM(kg, reps);
        if (kg > bestWeight) bestWeight = kg;
        if (rm > best1RM) best1RM = rm;
        if (kg > sMaxW) sMaxW = kg;
        if (rm > sMaxRM) sMaxRM = rm;
        totalSets += 1;
      }
      sessions.push({ workoutId: w.id, date: w.finishedAt, maxWeight: sMaxW, max1RM: sMaxRM, sets: done });
    }
    return { bestWeight, best1RM, totalSets, sessions };
  }

  function getPreviousSetsForExercise(exerciseId) {
    for (const w of getActiveData().workouts) {
      const exEntry = (w.exercises || []).find((ex) => ex.exerciseId === exerciseId);
      if (exEntry) {
        const done = (exEntry.sets || []).filter((s) => s.completed);
        if (done.length) return done;
      }
    }
    return [];
  }

  // ---------- Toast ----------
  function showToast(message, variant) {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${variant === 'success' ? 'toast--success' : variant === 'gold' ? 'toast--gold' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 2800);
  }

  // ---------- Audio & Vibration ----------
  function unlockAudio() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) {}
  }

  function playRestFinishedBeep() {
    if (!getActiveData().settings.soundEnabled) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      [880, 1046.5, 1318.5].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.14);
        gain.gain.setValueAtTime(0.001, now + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.22, now + i * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.13);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.14);
      });
    } catch (_) {}
  }

  function triggerRestVibration() {
    if (!getActiveData().settings.vibrateEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([220, 100, 220, 100, 260]);
      } catch (_) {}
    }
  }

  // ---------- Rest Timer with Animated Ring & Real Mobile Notifications ----------
  let lastNotifSecond = -1;
  let notifPermissionAsked = false;

  function requestRestNotificationPermission() {
    if (notifPermissionAsked) return;
    notifPermissionAsked = true;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        Notification.requestPermission().catch(() => {});
      } catch (_) {}
    }
  }

  function getNextExerciseLabel() {
    const w = getActiveData().activeWorkout;
    if (!w || !w.exercises.length) return '';
    for (const exItem of w.exercises) {
      if (exItem.sets.some((s) => !s.completed)) {
        const info = getExerciseById(exItem.exerciseId);
        return info ? info.name : '';
      }
    }
    return '';
  }

  function sendRestNotification(title, body, isFinished) {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (!reg || typeof reg.showNotification !== 'function') return;
        return reg.showNotification(title, {
          body,
          tag: 'kronos-rest-timer',
          renotify: Boolean(isFinished),
          silent: !isFinished,
          icon: './icons/icon-192.png',
          badge: './icons/icon-192.png'
        });
      })
      .catch(() => {});
  }

  function startRestTimer(seconds) {
    const sec = Math.max(5, Number(seconds) || getActiveData().settings.defaultRestSec || 90);
    unlockAudio();
    requestRestNotificationPermission();
    if (restTimerState.intervalId) clearInterval(restTimerState.intervalId);
    restTimerState.active = true;
    restTimerState.durationSec = sec;
    restTimerState.endTime = Date.now() + sec * 1000;
    lastNotifSecond = -1;
    updateBgFxState();
    renderRestTimer();

    restTimerState.intervalId = setInterval(() => {
      if (restTimerState.endTime - Date.now() <= 0) {
        finishRestTimer(true);
      } else {
        renderRestTimer();
      }
    }, 250);
  }

  function adjustRestTimer(deltaSec) {
    if (!restTimerState.active) return;
    const remainingMs = restTimerState.endTime - Date.now() + deltaSec * 1000;
    if (remainingMs <= 0) {
      finishRestTimer(false);
      return;
    }
    restTimerState.endTime = Date.now() + remainingMs;
    const newRemainingSec = Math.ceil(remainingMs / 1000);
    if (newRemainingSec > restTimerState.durationSec) {
      restTimerState.durationSec = newRemainingSec;
    }
    lastNotifSecond = -1;
    renderRestTimer();
  }

  function finishRestTimer(notify) {
    if (restTimerState.intervalId) {
      clearInterval(restTimerState.intervalId);
      restTimerState.intervalId = null;
    }
    restTimerState.active = false;
    document.getElementById('restTimerBar').classList.add('hidden');
    document.title = 'KRONOS LAB — Entrenamiento Híbrido, Nutrición y Coach IA';
    updateBgFxState();
    if (notify) {
      playRestFinishedBeep();
      triggerRestVibration();
      sendRestNotification('KRONOS LAB · ¡Tiempo cumplido!', 'A por la siguiente serie 💪', true);
      showToast('⏱️ ¡Descanso terminado! Siguiente serie', 'success');
    }
  }

  function renderRestTimer() {
    const bar = document.getElementById('restTimerBar');
    if (!restTimerState.active) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    const remainingMs = Math.max(0, restTimerState.endTime - Date.now());
    const remainingSec = Math.ceil(remainingMs / 1000);
    const ratio = Math.max(0, Math.min(1, remainingMs / (restTimerState.durationSec * 1000)));
    const circumference = 113.1;
    const offset = circumference * (1 - ratio);
    const clockStr = formatRestClock(remainingSec);

    document.getElementById('restTimerClock').textContent = clockStr;
    document.getElementById('restRingCircle').style.strokeDashoffset = offset.toFixed(2);
    document.title = `⏱ ${clockStr} · KRONOS LAB`;

    if (lastNotifSecond === -1 || lastNotifSecond - remainingSec >= 5) {
      lastNotifSecond = remainingSec;
      const nextEx = getNextExerciseLabel();
      const body = nextEx
        ? `Quedan ${clockStr} — Siguiente: ${nextEx}`
        : `Quedan ${clockStr} para la siguiente serie`;
      sendRestNotification('Descanso en curso', body, false);
    }

    document.querySelectorAll('.rest-preset-chip').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.preset) === restTimerState.durationSec);
    });
  }

  // ---------- Modal System ----------
  function openModal({ title, bodyHtml, footerHtml, onMount }) {
    const backdrop = document.getElementById('modalBackdrop');
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = bodyHtml;
    const footer = document.getElementById('modalFooter');
    if (footerHtml) {
      footer.innerHTML = footerHtml;
      footer.classList.remove('hidden');
    } else {
      footer.innerHTML = '';
      footer.classList.add('hidden');
    }
    backdrop.classList.remove('hidden');
    if (typeof onMount === 'function') onMount();
  }

  function closeModal() {
    document.getElementById('modalBackdrop').classList.add('hidden');
    document.getElementById('modalBody').innerHTML = '';
    document.getElementById('modalFooter').innerHTML = '';
  }

  function confirmAction({ title, message, confirmText, danger, onConfirm }) {
    openModal({
      title,
      bodyHtml: `<p class="card-desc" style="margin:0">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button id="confirmCancelBtn" class="btn btn-secondary" style="flex:1" type="button">Cancelar</button>
        <button id="confirmOkBtn" class="btn ${danger ? 'btn-ghost-danger' : 'btn-primary'}" style="flex:1" type="button">${escapeHtml(confirmText || 'Confirmar')}</button>
      `,
      onMount: () => {
        document.getElementById('confirmCancelBtn').onclick = closeModal;
        document.getElementById('confirmOkBtn').onclick = () => {
          closeModal();
          onConfirm();
        };
      }
    });
  }

  // ---------- Animated SVG Demo Generator ----------
  function renderExerciseDemoSvg(anim) {
    const type = anim || 'press';
    if (type === 'squat') {
      return `<svg class="demo-svg" viewBox="0 0 180 140"><line x1="20" y1="126" x2="160" y2="126" stroke="#334155" stroke-width="4" stroke-linecap="round"/><g class="anim-squat"><circle cx="90" cy="30" r="11" fill="#10B981"/><line x1="90" y1="42" x2="90" y2="78" stroke="#F8FAFC" stroke-width="6" stroke-linecap="round"/><line x1="60" y1="48" x2="120" y2="48" stroke="#06B6D4" stroke-width="6" stroke-linecap="round"/><rect x="48" y="38" width="10" height="20" rx="3" fill="#3B82F6"/><rect x="122" y="38" width="10" height="20" rx="3" fill="#3B82F6"/><line x1="90" y1="78" x2="72" y2="114" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/><line x1="90" y1="78" x2="108" y2="114" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/></g></svg>`;
    }
    if (type === 'pull') {
      return `<svg class="demo-svg" viewBox="0 0 180 140"><line x1="30" y1="18" x2="150" y2="18" stroke="#475569" stroke-width="5" stroke-linecap="round"/><g class="anim-pull"><circle cx="90" cy="46" r="11" fill="#10B981"/><line x1="90" y1="58" x2="90" y2="96" stroke="#F8FAFC" stroke-width="6" stroke-linecap="round"/><line x1="90" y1="62" x2="66" y2="24" stroke="#06B6D4" stroke-width="5" stroke-linecap="round"/><line x1="90" y1="62" x2="114" y2="24" stroke="#06B6D4" stroke-width="5" stroke-linecap="round"/></g></svg>`;
    }
    if (type === 'punch') {
      return `<svg class="demo-svg" viewBox="0 0 180 140"><rect x="132" y="20" width="24" height="86" rx="10" fill="#1E293B" stroke="#10B981" stroke-width="2.5"/><circle cx="58" cy="42" r="12" fill="#06B6D4"/><line x1="58" y1="54" x2="58" y2="98" stroke="#F8FAFC" stroke-width="7" stroke-linecap="round"/><g class="anim-punch"><line x1="58" y1="62" x2="102" y2="58" stroke="#10B981" stroke-width="6" stroke-linecap="round"/><circle cx="106" cy="58" r="8" fill="#10B981"/></g></svg>`;
    }
    if (type === 'swing') {
      return `<svg class="demo-svg" viewBox="0 0 180 140"><circle cx="90" cy="36" r="10" fill="#06B6D4"/><g class="anim-swing"><line x1="90" y1="46" x2="90" y2="100" stroke="#94A3B8" stroke-width="5" stroke-linecap="round"/><circle cx="90" cy="108" r="12" fill="#10B981"/></g></svg>`;
    }
    if (type === 'core') {
      return `<svg class="demo-svg" viewBox="0 0 180 140"><line x1="20" y1="114" x2="160" y2="114" stroke="#334155" stroke-width="4" stroke-linecap="round"/><g class="anim-core"><circle cx="44" cy="88" r="10" fill="#06B6D4"/><line x1="54" y1="92" x2="112" y2="92" stroke="#F8FAFC" stroke-width="7" stroke-linecap="round"/><line x1="112" y1="92" x2="146" y2="106" stroke="#10B981" stroke-width="6" stroke-linecap="round"/></g></svg>`;
    }
    // press default
    return `<svg class="demo-svg" viewBox="0 0 180 140"><rect x="45" y="96" width="90" height="12" rx="5" fill="#334155"/><circle cx="90" cy="76" r="10" fill="#06B6D4"/><g class="anim-press"><line x1="40" y1="54" x2="140" y2="54" stroke="#F8FAFC" stroke-width="6" stroke-linecap="round"/><rect x="28" y="42" width="12" height="24" rx="4" fill="#10B981"/><rect x="140" y="42" width="12" height="24" rx="4" fill="#10B981"/></g></svg>`;
  }

  // ---------- Plate Calculator (20 kg Olympic Bar) ----------
  function openPlateCalculatorModal(initialKg, onApply) {
    let targetKg = Number(initialKg) || 60;
    const plates = [25, 20, 15, 10, 5, 2.5, 1.25];
    const plateColors = {
      25: '#EF4444',
      20: '#3B82F6',
      15: '#F59E0B',
      10: '#10B981',
      5: '#F8FAFC',
      2.5: '#94A3B8',
      1.25: '#64748B'
    };

    function computePlates(total) {
      const bar = 20;
      if (total <= bar) return { perSide: [], remainder: 0, actual: bar };
      let side = (total - bar) / 2;
      const perSide = [];
      for (const p of plates) {
        while (side >= p - 0.001) {
          perSide.push(p);
          side -= p;
        }
      }
      const actual = bar + perSide.reduce((a, b) => a + b, 0) * 2;
      return { perSide, remainder: +(side * 2).toFixed(2), actual };
    }

    function renderCalc() {
      const res = computePlates(targetKg);
      const discsHtml = res.perSide.length
        ? res.perSide
            .map((p) => {
              const h = Math.max(24, Math.min(54, 22 + p * 1.3));
              return `<div class="plate-disc" style="height:${h}px;background:${plateColors[p] || '#94A3B8'}">${p}</div>`;
            })
            .join('')
        : `<span style="font-size:12px;color:var(--text-muted)">Solo barra olímpica (20 kg)</span>`;

      const summary = res.perSide.length
        ? res.perSide.join(' + ') + ' kg por lado'
        : 'Sin discos adicionales';

      openModal({
        title: 'Calculadora de discos (Barra 20 kg)',
        bodyHtml: `
          <div class="form-group">
            <label class="form-label" for="plateTargetInput">Peso total objetivo (kg)</label>
            <input id="plateTargetInput" class="input-field" type="number" inputmode="decimal" step="2.5" min="20" value="${escapeHtml(targetKg)}">
          </div>
          <div class="plates-visual">
            <div class="plate-bar"></div>
            ${discsHtml}
          </div>
          <div style="text-align:center;font-size:13.5px">
            <strong>${escapeHtml(summary)}</strong>
            <div class="section-subtitle">Peso real montado: ${formatNumber(res.actual)} kg</div>
          </div>
        `,
        footerHtml: `
          <button id="plateCloseBtn" class="btn btn-secondary" style="flex:1" type="button">Cerrar</button>
          ${onApply ? `<button id="plateApplyBtn" class="btn btn-primary" style="flex:1.3" type="button">Aplicar ${formatNumber(res.actual)} kg</button>` : ''}
        `,
        onMount: () => {
          const inp = document.getElementById('plateTargetInput');
          inp.oninput = (e) => {
            targetKg = Number(e.target.value) || 20;
            const pos = e.target.selectionStart;
            renderCalc();
            const restored = document.getElementById('plateTargetInput');
            if (restored) {
              restored.focus();
              restored.setSelectionRange(pos, pos);
            }
          };
          document.getElementById('plateCloseBtn').onclick = closeModal;
          const applyBtn = document.getElementById('plateApplyBtn');
          if (applyBtn && onApply) {
            applyBtn.onclick = () => {
              closeModal();
              onApply(res.actual);
            };
          }
        }
      });
    }

    renderCalc();
  }

  // ---------- Navigation ----------
  function switchTab(tab) {
    currentTab = tab;
    const titles = {
      train: 'Entrenar',
      nutrition: 'Dieta & Check-in',
      history: 'Historial',
      exercises: 'Ejercicios',
      profile: 'Perfil'
    };
    document.getElementById('headerTitle').textContent = titles[tab] || 'KRONOS LAB';
    document.getElementById('activeProfileBadge').textContent = getActiveData().profile.name;

    document.querySelectorAll('.tab-view').forEach((el) => {
      const isTarget = el.id === `tab-${tab}`;
      el.classList.toggle('active', isTarget);
      el.hidden = !isTarget;
    });
    document.querySelectorAll('.nav-item').forEach((btn, idx) => {
      const isAct = btn.dataset.tab === tab;
      btn.classList.toggle('active', isAct);
      if (isAct) {
        const slider = document.getElementById('navSlider');
        if (slider) slider.style.transform = `translateX(${idx * 100}%)`;
      }
    });

    if (tab === 'train') renderTrainTab();
    if (tab === 'nutrition') renderNutritionTab();
    if (tab === 'history') renderHistoryTab();
    if (tab === 'exercises') renderExercisesTab();
    if (tab === 'profile') renderProfileTab();
  }

  // ---------- TAB 1: TRAIN & COACH IA ----------
  function renderTrainTab() {
    const data = getActiveData();
    const now = Date.now();
    const weekDone = data.workouts.filter((w) => now - new Date(w.finishedAt).getTime() <= 7 * 86400000).length;
    const goalDays = Math.max(1, Number(data.profile.daysPerWeek) || 4);
    const ratio = Math.min(1, weekDone / goalDays);
    const ring = document.getElementById('hudWeeklyRing');
    if (ring) ring.style.strokeDashoffset = (207.35 * (1 - ratio)).toFixed(2);
    const countEl = document.getElementById('hudWeeklyCount');
    if (countEl) countEl.textContent = `${weekDone}/${goalDays}`;
    const greetEl = document.getElementById('hudAthleteGreeting');
    if (greetEl) greetEl.textContent = `Hola, ${data.profile.name}`;
    const metaEl = document.getElementById('hudAthleteMeta');
    if (metaEl) metaEl.textContent = `${weekDone} ${weekDone === 1 ? 'sesión' : 'sesiones'} esta semana · ${DEFAULTS.SPACES[data.context.space] || 'Gimnasio'}`;

    document.getElementById('selectedSpaceLabel').textContent = DEFAULTS.SPACES[data.context.space] || 'Gimnasio completo';

    document.querySelectorAll('#spaceSelectorGrid .space-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.space === data.context.space);
    });
    document.querySelectorAll('#disciplineSelectorRow .disc-chip').forEach((btn) => {
      btn.classList.toggle('active', data.context.disciplines.includes(btn.dataset.disc));
    });

    const lastCheckin = data.checkins[0];
    const fatigueMsg = lastCheckin && lastCheckin.energy <= 2
      ? 'Fatiga detectada en tu último check-in: volumen moderado.'
      : 'Listo para combinar disciplinas según tu espacio y lesiones.';
    document.getElementById('coachSummaryText').textContent = fatigueMsg;

    renderRoutines();
  }

  function generateCoachWorkout() {
    const data = getActiveData();
    const space = data.context.space || 'gym';
    const disciplines = data.context.disciplines.length ? data.context.disciplines : ['Fuerza'];
    const injuries = data.profile.injuries || [];
    const lastCheckin = data.checkins[0];
    const lowEnergy = lastCheckin && Number(lastCheckin.energy) <= 2;

    const candidates = data.exercises.filter((ex) => {
      const discOk = disciplines.includes(ex.discipline || 'Fuerza');
      const spaceOk = !ex.spaces || ex.spaces.includes(space);
      if (!discOk || !spaceOk) return false;
      if (injuries.includes('Hombros') && ex.muscle === 'Hombro') return false;
      if (injuries.includes('Espalda baja') && /peso muerto|remo con barra|sentadilla con barra/i.test(ex.name)) return false;
      if (injuries.includes('Rodillas') && ex.muscle === 'Pierna' && /salto|sentadilla|zancada/i.test(ex.name)) return false;
      return true;
    });

    const pool = candidates.length >= 4 ? candidates : data.exercises.filter((ex) => !ex.spaces || ex.spaces.includes(space));
    const chosen = [];
    const perDisc = Math.max(2, Math.floor(6 / disciplines.length));

    disciplines.forEach((disc) => {
      const group = pool.filter((e) => (e.discipline || 'Fuerza') === disc);
      const shuffled = [...group].sort(() => Math.random() - 0.5);
      for (const item of shuffled.slice(0, perDisc)) {
        if (!chosen.some((c) => c.id === item.id)) chosen.push(item);
      }
    });

    while (chosen.length < 5 && pool.length > chosen.length) {
      const next = pool[Math.floor(Math.random() * pool.length)];
      if (!chosen.some((c) => c.id === next.id)) chosen.push(next);
    }

    const setsCount = lowEnergy ? 3 : 4;
    const routine = {
      id: null,
      name: `Coach IA · ${disciplines.join(' + ')}`,
      exercises: chosen.map((ex) => ({
        exerciseId: ex.id,
        sets: ex.discipline === 'Combate' ? 3 : setsCount,
        restSec: ex.discipline === 'Combate' ? 60 : data.settings.defaultRestSec || 90
      }))
    };

    startWorkoutFromRoutine(routine);
    showToast(`Sesión generada para ${DEFAULTS.SPACES[space]}`, 'success');
  }

  function renderRoutines() {
    const data = getActiveData();
    const list = document.getElementById('routinesList');
    document.getElementById('routinesCountLabel').textContent = `${data.routines.length} ${data.routines.length === 1 ? 'rutina' : 'rutinas'}`;

    if (!data.routines.length) {
      list.innerHTML = `<div class="empty-state"><strong>Tu espacio está limpio</strong>Crea tu propia rutina, genera una sesión con el Coach IA o explora plantillas opcionales.</div>`;
      return;
    }

    list.innerHTML = data.routines
      .map((rt) => {
        const totalSets = rt.exercises.reduce((acc, ex) => acc + (ex.sets || 3), 0);
        const exPreview = rt.exercises
          .slice(0, 4)
          .map((item) => {
            const ex = getExerciseById(item.exerciseId);
            return `<li><span>${escapeHtml(ex ? ex.name : 'Ejercicio')}</span><span>${item.sets} series</span></li>`;
          })
          .join('');
        const extra = rt.exercises.length > 4 ? `<li style="color:var(--text-muted)"><span>+ ${rt.exercises.length - 4} más</span><span></span></li>` : '';

        return `
          <article class="routine-card">
            <div class="routine-card__top">
              <div>
                <h4 class="routine-card__title">${escapeHtml(rt.name)}</h4>
                <div class="routine-card__meta">${rt.exercises.length} ejercicios · ${totalSets} series${rt.notes ? ` · ${escapeHtml(rt.notes)}` : ''}</div>
              </div>
              <div class="routine-card__menu">
                <button class="icon-btn" data-action="edit-routine" data-id="${escapeHtml(rt.id)}" type="button" aria-label="Editar rutina">✏️</button>
                <button class="icon-btn" data-action="duplicate-routine" data-id="${escapeHtml(rt.id)}" type="button" aria-label="Duplicar rutina">📋</button>
                <button class="icon-btn" data-action="delete-routine" data-id="${escapeHtml(rt.id)}" type="button" aria-label="Eliminar rutina">🗑️</button>
              </div>
            </div>
            <ul class="routine-card__exercises">${exPreview}${extra}</ul>
            <button class="btn btn-primary btn-block" data-action="start-routine" data-id="${escapeHtml(rt.id)}" type="button">
              <span>Iniciar rutina</span>
            </button>
          </article>
        `;
      })
      .join('');
  }

  function openRoutineEditorModal(routineId) {
    const data = getActiveData();
    const existing = routineId ? data.routines.find((r) => r.id === routineId) : null;
    const draft = existing ? cloneSafe(existing) : { id: null, name: '', notes: '', exercises: [] };

    function renderEditor() {
      const exHtml = draft.exercises.length
        ? draft.exercises
            .map((item, idx) => {
              const ex = getExerciseById(item.exerciseId);
              return `
                <div class="routine-edit-ex">
                  <div style="min-width:0;flex:1">
                    <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(ex ? ex.name : 'Ejercicio')}</div>
                    <div style="font-size:11.5px;color:var(--text-secondary)">${escapeHtml(ex ? ex.muscle : '')}</div>
                  </div>
                  <div class="routine-edit-ex__controls">
                    <div class="sets-stepper">
                      <button type="button" data-rt-act="dec-sets" data-idx="${idx}">-</button>
                      <span>${item.sets}</span>
                      <button type="button" data-rt-act="inc-sets" data-idx="${idx}">+</button>
                    </div>
                    <button type="button" class="icon-btn" style="width:30px;height:30px" data-rt-act="remove-ex" data-idx="${idx}">×</button>
                  </div>
                </div>
              `;
            })
            .join('')
        : `<div class="empty-state" style="padding:16px">Añade al menos un ejercicio.</div>`;

      openModal({
        title: existing ? 'Editar rutina' : 'Nueva rutina',
        bodyHtml: `
          <div class="form-group">
            <label class="form-label" for="rtNameInput">Nombre</label>
            <input id="rtNameInput" class="input-field" type="text" placeholder="Ej. Híbrido Fuerza + Saco" value="${escapeHtml(draft.name)}">
          </div>
          <div class="form-group">
            <label class="form-label" for="rtNotesInput">Notas</label>
            <input id="rtNotesInput" class="input-field" type="text" placeholder="Opcional" value="${escapeHtml(draft.notes || '')}">
          </div>
          <div class="section-header compact">
            <span class="form-label" style="margin:0">Ejercicios (${draft.exercises.length})</span>
            <button id="rtAddExBtn" class="btn btn-secondary btn-xs" type="button">+ Añadir</button>
          </div>
          <div id="rtExercisesList" class="card-stack" style="gap:8px">${exHtml}</div>
        `,
        footerHtml: `
          <button id="rtCancelBtn" class="btn btn-secondary" style="flex:1" type="button">Cancelar</button>
          <button id="rtSaveBtn" class="btn btn-primary" style="flex:1.4" type="button">Guardar</button>
        `,
        onMount: () => {
          document.getElementById('rtNameInput').oninput = (e) => { draft.name = e.target.value; };
          document.getElementById('rtNotesInput').oninput = (e) => { draft.notes = e.target.value; };
          document.getElementById('rtAddExBtn').onclick = () => {
            openExercisePickerModal({
              multi: true,
              preselectedIds: draft.exercises.map((x) => x.exerciseId),
              onConfirm: (selectedIds) => {
                const map = new Map(draft.exercises.map((x) => [x.exerciseId, x]));
                draft.exercises = selectedIds.map((id) => map.get(id) || { exerciseId: id, sets: 3, restSec: data.settings.defaultRestSec || 90 });
                renderEditor();
              },
              onCancel: () => renderEditor()
            });
          };
          document.getElementById('rtExercisesList').onclick = (e) => {
            const btn = e.target.closest('[data-rt-act]');
            if (!btn) return;
            const idx = Number(btn.dataset.idx);
            const act = btn.dataset.rtAct;
            if (act === 'dec-sets') draft.exercises[idx].sets = Math.max(1, draft.exercises[idx].sets - 1);
            if (act === 'inc-sets') draft.exercises[idx].sets = Math.min(12, draft.exercises[idx].sets + 1);
            if (act === 'remove-ex') draft.exercises.splice(idx, 1);
            renderEditor();
          };
          document.getElementById('rtCancelBtn').onclick = closeModal;
          document.getElementById('rtSaveBtn').onclick = () => {
            const cleanName = sanitizeText(draft.name, 60);
            if (!cleanName || !draft.exercises.length) {
              showToast('Escribe un nombre y añade al menos un ejercicio');
              return;
            }
            if (existing) {
              const i = data.routines.findIndex((r) => r.id === existing.id);
              data.routines[i] = { id: existing.id, name: cleanName, notes: sanitizeText(draft.notes, 100), exercises: draft.exercises };
            } else {
              data.routines.unshift({ id: uid('rt'), name: cleanName, notes: sanitizeText(draft.notes, 100), exercises: draft.exercises });
            }
            saveStore();
            closeModal();
            renderRoutines();
            showToast('Rutina guardada', 'success');
          };
        }
      });
    }
    renderEditor();
  }

  function openExercisePickerModal({ multi, preselectedIds, onConfirm, onCancel }) {
    let search = '';
    let disc = 'Todas';
    const selected = new Set(preselectedIds || []);

    function renderPicker() {
      const filtered = getActiveData().exercises.filter((ex) => {
        const matchDisc = disc === 'Todas' || (ex.discipline || 'Fuerza') === disc;
        const q = search.trim().toLowerCase();
        const matchQ = !q || ex.name.toLowerCase().includes(q) || ex.muscle.toLowerCase().includes(q);
        return matchDisc && matchQ;
      });

      const pillsHtml = ['Todas', ...DEFAULTS.DISCIPLINES]
        .map((d) => `<button type="button" class="filter-pill ${disc === d ? 'active' : ''}" data-pick-disc="${escapeHtml(d)}">${escapeHtml(d)}</button>`)
        .join('');

      const listHtml = filtered
        .map((ex) => {
          const isSel = selected.has(ex.id);
          return `
            <button type="button" class="picker-item ${isSel ? 'selected' : ''}" data-pick-ex="${escapeHtml(ex.id)}">
              <div style="min-width:0">
                <div style="font-weight:700;font-size:13.5px">${escapeHtml(ex.name)}</div>
                <div style="font-size:11.5px;color:var(--text-secondary)">${escapeHtml(ex.discipline || 'Fuerza')} · ${escapeHtml(ex.muscle)}</div>
              </div>
              <span class="badge ${isSel ? 'badge-blue' : ''}">${isSel ? '✓' : '+'}</span>
            </button>
          `;
        })
        .join('');

      openModal({
        title: multi ? `Elegir ejercicios (${selected.size})` : 'Añadir ejercicio',
        bodyHtml: `
          <div class="search-box">
            <input id="pickerSearchInput" class="search-box__input" style="padding-left:14px" type="search" placeholder="Buscar ejercicio..." value="${escapeHtml(search)}">
          </div>
          <div id="pickerPills" class="pills-scroll">${pillsHtml}</div>
          <div id="pickerList" class="card-stack" style="gap:7px;max-height:45dvh;overflow-y:auto">${listHtml}</div>
        `,
        footerHtml: multi
          ? `<button id="pickerCancelBtn" class="btn btn-secondary" style="flex:1" type="button">Volver</button><button id="pickerDoneBtn" class="btn btn-primary" style="flex:1.4" type="button">Confirmar (${selected.size})</button>`
          : `<button id="pickerCancelBtn" class="btn btn-secondary btn-block" type="button">Cerrar</button>`,
        onMount: () => {
          const inp = document.getElementById('pickerSearchInput');
          inp.oninput = (e) => {
            search = e.target.value;
            const pos = e.target.selectionStart;
            renderPicker();
            const r = document.getElementById('pickerSearchInput');
            if (r) { r.focus(); r.setSelectionRange(pos, pos); }
          };
          document.getElementById('pickerPills').onclick = (e) => {
            const p = e.target.closest('[data-pick-disc]');
            if (!p) return;
            disc = p.dataset.pickDisc;
            renderPicker();
          };
          document.getElementById('pickerList').onclick = (e) => {
            const item = e.target.closest('[data-pick-ex]');
            if (!item) return;
            const id = item.dataset.pickEx;
            if (multi) {
              if (selected.has(id)) selected.delete(id);
              else selected.add(id);
              renderPicker();
            } else {
              closeModal();
              onConfirm([id]);
            }
          };
          document.getElementById('pickerCancelBtn').onclick = () => {
            closeModal();
            if (onCancel) onCancel();
          };
          const doneBtn = document.getElementById('pickerDoneBtn');
          if (doneBtn) {
            doneBtn.onclick = () => {
              closeModal();
              onConfirm(Array.from(selected));
            };
          }
        }
      });
    }
    renderPicker();
  }

  // ---------- ACTIVE WORKOUT ----------
  function startWorkoutFromRoutine(routine) {
    const data = getActiveData();
    if (data.activeWorkout) {
      confirmAction({
        title: 'Entrenamiento en curso',
        message: 'Ya tienes una sesión activa. ¿Quieres empezar una nueva descartando la actual?',
        confirmText: 'Empezar nueva',
        danger: true,
        onConfirm: () => {
          data.activeWorkout = null;
          createAndLaunchWorkout(routine);
        }
      });
      return;
    }
    createAndLaunchWorkout(routine);
  }

  function createAndLaunchWorkout(routine) {
    const data = getActiveData();
    const exercises = routine
      ? routine.exercises
          .map((item) => {
            const ex = getExerciseById(item.exerciseId);
            if (!ex) return null;
            const sets = [];
            for (let i = 0; i < Math.max(1, item.sets || 3); i++) {
              sets.push({ kg: '', reps: '', type: 'N', completed: false });
            }
            return { exerciseId: ex.id, restSec: item.restSec || data.settings.defaultRestSec || 90, sets };
          })
          .filter(Boolean)
      : [];

    data.activeWorkout = {
      id: uid('wk'),
      name: routine ? routine.name : 'Entrenamiento libre',
      routineId: routine ? routine.id : null,
      startedAt: Date.now(),
      paused: false,
      accumulatedSec: 0,
      exercises
    };
    saveStore();
    showActiveWorkoutOverlay();
  }

  function getActiveElapsedSec() {
    const w = getActiveData().activeWorkout;
    if (!w) return 0;
    const base = w.accumulatedSec || 0;
    if (w.paused) return base;
    return base + Math.max(0, Math.floor((Date.now() - w.startedAt) / 1000));
  }

  function showActiveWorkoutOverlay() {
    const w = getActiveData().activeWorkout;
    if (!w) return;
    document.getElementById('minimizedWorkoutBar').classList.add('hidden');
    document.getElementById('activeWorkoutOverlay').classList.remove('hidden');
    document.getElementById('activeWorkoutNameInput').value = w.name;
    document.getElementById('togglePauseWorkoutBtn').textContent = w.paused ? '▶' : '⏸';
    startDurationTicker();
    renderActiveWorkout();
  }

  function minimizeActiveWorkout() {
    const w = getActiveData().activeWorkout;
    if (!w) return;
    document.getElementById('activeWorkoutOverlay').classList.add('hidden');
    document.getElementById('minimizedWorkoutBar').classList.remove('hidden');
    document.getElementById('minimizedWorkoutName').textContent = w.name || 'Entrenamiento';
    updateDurationDisplays();
  }

  function togglePauseWorkout() {
    const w = getActiveData().activeWorkout;
    if (!w) return;
    if (w.paused) {
      w.startedAt = Date.now();
      w.paused = false;
    } else {
      w.accumulatedSec = getActiveElapsedSec();
      w.paused = true;
    }
    saveStore();
    document.getElementById('togglePauseWorkoutBtn').textContent = w.paused ? '▶' : '⏸';
    updateDurationDisplays();
  }

  function startDurationTicker() {
    if (activeDurationInterval) clearInterval(activeDurationInterval);
    updateDurationDisplays();
    activeDurationInterval = setInterval(updateDurationDisplays, 1000);
  }

  function updateDurationDisplays() {
    if (!getActiveData().activeWorkout) return;
    const formatted = formatDurationClock(getActiveElapsedSec());
    const main = document.getElementById('activeDurationVal');
    const mini = document.getElementById('minimizedWorkoutTimer');
    if (main) main.textContent = formatted;
    if (mini) mini.textContent = formatted;
  }

  function computeActiveStats() {
    const w = getActiveData().activeWorkout;
    if (!w) return { volume: 0, completedSets: 0, totalSets: 0, prsCount: 0, prSetMap: new Map() };

    let volume = 0;
    let completedSets = 0;
    let totalSets = 0;
    let prsCount = 0;
    const prSetMap = new Map();

    w.exercises.forEach((exItem, exIdx) => {
      const hist = getExerciseHistoryStats(exItem.exerciseId);
      let maxW = hist.bestWeight;
      let maxRM = hist.best1RM;

      exItem.sets.forEach((s, setIdx) => {
        totalSets += 1;
        if (!s.completed) return;
        const kg = Number(s.kg) || 0;
        const reps = Number(s.reps) || 0;
        completedSets += 1;
        volume += kg * reps;
        const rm = estimate1RM(kg, reps);
        const wPR = kg > 0 && kg > maxW;
        const rPR = rm > 0 && rm > maxRM;
        if (wPR) maxW = kg;
        if (rPR) maxRM = rm;
        if (wPR || rPR) {
          prsCount += 1;
          prSetMap.set(`${exIdx}-${setIdx}`, { weightPR: wPR, rmPR: rPR });
        }
      });
    });

    return { volume, completedSets, totalSets, prsCount, prSetMap };
  }

  function updateActiveMetricsHeader(stats) {
    const s = stats || computeActiveStats();
    document.getElementById('activeVolumeVal').textContent = `${formatNumber(s.volume)} kg`;
    document.getElementById('activeSetsVal').textContent = `${s.completedSets} / ${s.totalSets}`;
  }

  function renderActiveWorkout() {
    const w = getActiveData().activeWorkout;
    if (!w) return;
    const container = document.getElementById('activeExercisesContainer');
    const stats = computeActiveStats();
    updateActiveMetricsHeader(stats);

    if (!w.exercises.length) {
      container.innerHTML = `<div class="empty-state"><strong>Sin ejercicios todavía</strong>Pulsa «Añadir ejercicio» para empezar.</div>`;
      return;
    }

    container.innerHTML = w.exercises
      .map((exItem, exIdx) => {
        const exInfo = getExerciseById(exItem.exerciseId) || { name: 'Ejercicio', muscle: 'General' };
        const prevSets = getPreviousSetsForExercise(exItem.exerciseId);
        const restOptionsHtml = REST_OPTIONS.map(
          (sec) => `<option value="${sec}" ${Number(exItem.restSec) === sec ? 'selected' : ''}>Descanso ${formatRestClock(sec)}</option>`
        ).join('');

        let normalCounter = 0;
        const setsHtml = exItem.sets
          .map((set, setIdx) => {
            const type = set.type || 'N';
            if (type === 'N') normalCounter += 1;
            const badgeText = type === 'W' ? 'W' : type === 'F' ? 'F' : String(normalCounter);
            const prev = prevSets[setIdx] || prevSets[prevSets.length - 1] || null;
            const prevText = prev ? `${prev.kg}×${prev.reps}` : '—';
            const prInfo = stats.prSetMap.get(`${exIdx}-${setIdx}`);

            return `
              <div class="set-row ${set.completed ? 'completed' : ''}">
                <button type="button" class="set-num-btn type-${type}" data-wk-act="cycle-type" data-ex-idx="${exIdx}" data-set-idx="${setIdx}" title="Cambiar tipo: Normal / Calentamiento (W) / Fallo (F)">${badgeText}</button>
                <span class="set-prev ${prev ? 'set-prev--clickable' : ''}" data-wk-act="copy-prev" data-ex-idx="${exIdx}" data-set-idx="${setIdx}" data-prev-kg="${prev ? prev.kg : ''}" data-prev-reps="${prev ? prev.reps : ''}">${escapeHtml(prevText)}</span>
                <div class="kg-cell">
                  <input class="set-input" type="number" inputmode="decimal" step="0.5" min="0" placeholder="${prev ? escapeHtml(String(prev.kg)) : '0'}" value="${escapeHtml(set.kg)}" data-wk-input="kg" data-ex-idx="${exIdx}" data-set-idx="${setIdx}">
                  <button type="button" class="plate-calc-mini" data-wk-act="plate-calc" data-ex-idx="${exIdx}" data-set-idx="${setIdx}" title="Calculadora de discos">⚖️</button>
                </div>
                <input class="set-input" type="number" inputmode="numeric" step="1" min="0" placeholder="${prev ? escapeHtml(String(prev.reps)) : '0'}" value="${escapeHtml(set.reps)}" data-wk-input="reps" data-ex-idx="${exIdx}" data-set-idx="${setIdx}">
                <button type="button" class="set-check-btn" data-wk-act="toggle-set" data-ex-idx="${exIdx}" data-set-idx="${setIdx}" aria-label="Completar serie">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </button>
                ${prInfo ? `<div class="set-pr-strip">${prInfo.weightPR ? '<span class="badge badge-gold">🏆 PR Peso</span>' : ''}${prInfo.rmPR ? '<span class="badge badge-blue">⚡ PR 1RM</span>' : ''}</div>` : ''}
              </div>
            `;
          })
          .join('');

        return `
          <section class="workout-ex-card">
            <div class="workout-ex-card__header">
              <div>
                <button type="button" class="workout-ex-card__title-btn" data-wk-act="show-guide" data-ex-id="${escapeHtml(exItem.exerciseId)}">
                  <span>${escapeHtml(exInfo.name)}</span>
                  <span style="font-size:12px;opacity:0.8">ⓘ</span>
                </button>
                <div class="workout-ex-card__sub">
                  <span>${escapeHtml(exInfo.muscle)}</span>
                  <select class="workout-ex-card__rest-select" data-wk-rest="${exIdx}">${restOptionsHtml}</select>
                </div>
              </div>
              <button type="button" class="icon-btn" style="width:32px;height:32px" data-wk-act="remove-exercise" data-ex-idx="${exIdx}" aria-label="Quitar ejercicio">✕</button>
            </div>
            <div class="sets-table-head"><span>Serie</span><span>Prev</span><span>KG</span><span>Reps</span><span>✓</span></div>
            <div class="sets-list">${setsHtml}</div>
            <div class="ex-sets-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-wk-act="add-set" data-ex-idx="${exIdx}">+ Añadir serie</button>
              ${exItem.sets.length > 1 ? `<button type="button" class="btn btn-secondary btn-xs" data-wk-act="remove-last-set" data-ex-idx="${exIdx}">- Quitar</button>` : ''}
            </div>
          </section>
        `;
      })
      .join('');
  }

  function handleToggleSet(exIdx, setIdx) {
    const data = getActiveData();
    const exItem = data.activeWorkout.exercises[exIdx];
    const set = exItem.sets[setIdx];

    if (!set.completed) {
      const prevSets = getPreviousSetsForExercise(exItem.exerciseId);
      const prev = prevSets[setIdx] || prevSets[prevSets.length - 1] || null;
      if ((set.kg === '' || set.kg === null) && prev) set.kg = String(prev.kg);
      if ((set.reps === '' || set.reps === null) && prev) set.reps = String(prev.reps);
      if (set.kg === '' || set.kg === null) set.kg = '0';
      if (!Number(set.reps) || Number(set.reps) <= 0) {
        showToast('Introduce las repeticiones');
        return;
      }
      set.completed = true;
      saveStore();
      renderActiveWorkout();
      startRestTimer(exItem.restSec || data.settings.defaultRestSec || 90);
    } else {
      set.completed = false;
      saveStore();
      renderActiveWorkout();
    }
  }

  function finishActiveWorkout() {
    const data = getActiveData();
    const w = data.activeWorkout;
    if (!w) return;
    const stats = computeActiveStats();

    if (stats.completedSets === 0) {
      confirmAction({
        title: 'Sin series completadas',
        message: 'No has marcado ninguna serie con ✓. ¿Quieres descartar el entrenamiento?',
        confirmText: 'Descartar',
        danger: true,
        onConfirm: discardActiveWorkout
      });
      return;
    }

    const finishedAt = new Date().toISOString();
    const durationSec = Math.max(1, getActiveElapsedSec());
    const cleanedExercises = [];
    w.exercises.forEach((exItem, exIdx) => {
      const exInfo = getExerciseById(exItem.exerciseId);
      const done = [];
      exItem.sets.forEach((s, setIdx) => {
        if (!s.completed) return;
        const pr = stats.prSetMap.get(`${exIdx}-${setIdx}`) || { weightPR: false, rmPR: false };
        done.push({ kg: Number(s.kg) || 0, reps: Number(s.reps) || 0, type: s.type || 'N', completed: true, isWeightPR: pr.weightPR, is1RMPR: pr.rmPR });
      });
      if (done.length) {
        cleanedExercises.push({ exerciseId: exItem.exerciseId, name: exInfo ? exInfo.name : 'Ejercicio', muscle: exInfo ? exInfo.muscle : 'General', sets: done });
      }
    });

    const record = {
      id: w.id,
      name: sanitizeText(w.name || 'Entrenamiento', 60),
      finishedAt,
      durationSec,
      totalVolume: Math.round(stats.volume * 10) / 10,
      totalSets: stats.completedSets,
      prsCount: stats.prsCount,
      exercises: cleanedExercises
    };

    data.workouts.unshift(record);
    data.activeWorkout = null;
    saveStore();
    if (activeDurationInterval) clearInterval(activeDurationInterval);
    finishRestTimer(false);
    document.getElementById('activeWorkoutOverlay').classList.add('hidden');
    document.getElementById('minimizedWorkoutBar').classList.add('hidden');
    showToast(`¡Sesión guardada! ${record.totalSets} series · ${formatNumber(record.totalVolume)} kg`, 'success');
    if (currentTab === 'history') renderHistoryTab();
  }

  function discardActiveWorkout() {
    getActiveData().activeWorkout = null;
    saveStore();
    if (activeDurationInterval) clearInterval(activeDurationInterval);
    finishRestTimer(false);
    document.getElementById('activeWorkoutOverlay').classList.add('hidden');
    document.getElementById('minimizedWorkoutBar').classList.add('hidden');
    showToast('Entrenamiento descartado');
  }

  // ---------- TAB 2: NUTRITION & CHECK-IN ----------
  function calculateNutritionTargets() {
    const data = getActiveData();
    const p = data.profile;
    const baseBMR = 10 * p.weightKg + 6.25 * 173 - 5 * p.age + 5;
    const activity = 1.2 + (p.daysPerWeek * 0.08);
    let tdee = Math.round(baseBMR * activity);
    if (p.goal === 'cut') tdee -= 400;
    if (p.goal === 'bulk') tdee += 300;
    tdee += Number(data.nutrition.calorieAdjustment || 0);
    tdee = Math.max(1300, tdee);

    const proteinG = Math.round(p.weightKg * 2.0);
    const fatG = Math.round(p.weightKg * 0.9);
    const carbsG = Math.max(50, Math.round((tdee - proteinG * 4 - fatG * 9) / 4));
    return { kcal: tdee, proteinG, fatG, carbsG };
  }

  function renderNutritionTab() {
    const data = getActiveData();
    const targets = calculateNutritionTargets();
    const goalLabels = { cut: 'Definición', recomp: 'Recomposición', bulk: 'Volumen limpio' };
    document.getElementById('nutritionTargetTitle').textContent = `${targets.kcal} kcal / día`;
    document.getElementById('nutritionGoalSubtitle').textContent = `${goalLabels[data.profile.goal] || 'Recomposición'} · ${data.profile.weightKg} kg · ${data.profile.daysPerWeek} días/sem`;

    document.getElementById('macrosGrid').innerHTML = `
      <div class="macro-box"><span class="macro-box__label">Proteína</span><span class="macro-box__val accent-green">${targets.proteinG}g</span></div>
      <div class="macro-box"><span class="macro-box__label">Carbos</span><span class="macro-box__val accent-cyan">${targets.carbsG}g</span></div>
      <div class="macro-box"><span class="macro-box__label">Grasas</span><span class="macro-box__val accent-gold">${targets.fatG}g</span></div>
    `;

    const todayKey = toDayKey(new Date());
    const last7 = new Set();
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      last7.add(toDayKey(d));
    }
    const adherenceCount = (data.nutrition.adherenceDays || []).filter((k) => last7.has(k)).length;
    document.getElementById('adherenceCountLabel').textContent = `${adherenceCount} / 7 días`;
    document.getElementById('adherenceProgressFill').style.width = `${Math.round((adherenceCount / 7) * 100)}%`;

    const doneToday = (data.nutrition.adherenceDays || []).includes(todayKey);
    const adhBtn = document.getElementById('logDietAdherenceBtn');
    adhBtn.textContent = doneToday ? '✓ Cumplido hoy' : 'Marcar hoy';
    adhBtn.className = `btn btn-sm ${doneToday ? 'btn-success' : 'btn-primary'}`;

    const meals = [
      { title: 'Desayuno', desc: `${Math.round(targets.proteinG * 0.25)}g prot · Avena / huevos / fruta` },
      { title: 'Comida principal', desc: `${Math.round(targets.proteinG * 0.35)}g prot · Arroz o patata + carne/pescado` },
      { title: 'Pre/Post Entreno', desc: `${Math.round(targets.carbsG * 0.35)}g carbos · Batido o yogur proteico + plátano` },
      { title: 'Cena', desc: `${Math.round(targets.proteinG * 0.3)}g prot · Verduras + proteína magra + AOVE` }
    ];
    document.getElementById('mealPlanList').innerHTML = meals
      .map((m) => `<div class="meal-row"><div><div class="meal-row__title">${escapeHtml(m.title)}</div><div class="meal-row__desc">${escapeHtml(m.desc)}</div></div></div>`)
      .join('');

    const checkins = data.checkins || [];
    const box = document.getElementById('checkinSummaryBox');
    if (!checkins.length) {
      box.innerHTML = `<div class="empty-state" style="padding:14px">Registra tu primer check-in semanal para que el Coach IA ajuste tus calorías y volumen.</div>`;
    } else {
      const latest = checkins[0];
      const prev = checkins[1];
      const diff = prev ? +(latest.weightKg - prev.weightKg).toFixed(1) : 0;
      const diffText = prev ? `${diff > 0 ? '+' : ''}${diff} kg vs semana anterior` : 'Primer registro';
      box.innerHTML = `
        <div class="mini-stats-row">
          <div class="mini-stat"><span class="mini-stat__label">Peso</span><span class="mini-stat__val">${latest.weightKg} kg</span></div>
          <div class="mini-stat"><span class="mini-stat__label">Energía</span><span class="mini-stat__val accent-cyan">${latest.energy} / 5</span></div>
          <div class="mini-stat"><span class="mini-stat__label">Cambio</span><span class="mini-stat__val">${escapeHtml(diffText)}</span></div>
        </div>
        ${latest.notes ? `<p class="section-subtitle" style="margin:8px 0 0">“${escapeHtml(latest.notes)}”</p>` : ''}
      `;
    }
  }

  function openCheckinModal() {
    const data = getActiveData();
    openModal({
      title: 'Check-in semanal',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="ciWeight">Peso actual (kg)</label>
          <input id="ciWeight" class="input-field" type="number" step="0.1" value="${escapeHtml(data.profile.weightKg)}">
        </div>
        <div class="form-group">
          <label class="form-label" for="ciEnergy">Energía / Recuperación (1 = agotado, 5 = a tope)</label>
          <select id="ciEnergy" class="input-field">
            <option value="5">5 — Excelente</option>
            <option value="4" selected>4 — Buena</option>
            <option value="3">3 — Normal</option>
            <option value="2">2 — Fatiga moderada</option>
            <option value="1">1 — Muy fatigado</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="ciNotes">Sensaciones</label>
          <input id="ciNotes" class="input-field" type="text" placeholder="Ej. Buen descanso, fuerza subiendo">
        </div>
      `,
      footerHtml: `<button id="ciCancelBtn" class="btn btn-secondary" style="flex:1" type="button">Cancelar</button><button id="ciSaveBtn" class="btn btn-primary" style="flex:1.4" type="button">Guardar</button>`,
      onMount: () => {
        document.getElementById('ciCancelBtn').onclick = closeModal;
        document.getElementById('ciSaveBtn').onclick = () => {
          const w = Math.max(35, Math.min(250, Number(document.getElementById('ciWeight').value) || data.profile.weightKg));
          const energy = Number(document.getElementById('ciEnergy').value) || 4;
          const notes = sanitizeText(document.getElementById('ciNotes').value, 140);

          data.profile.weightKg = w;
          data.checkins.unshift({ id: uid('ci'), date: new Date().toISOString(), weightKg: w, energy, notes });
          if (energy <= 2) data.nutrition.calorieAdjustment = 100;
          else if (data.profile.goal === 'cut' && data.checkins.length >= 2 && w >= data.checkins[1].weightKg) {
            data.nutrition.calorieAdjustment = Math.max(-300, (data.nutrition.calorieAdjustment || 0) - 100);
          }
          saveStore();
          closeModal();
          renderNutritionTab();
          showToast('Check-in guardado y plan reajustado', 'success');
        };
      }
    });
  }

  // ---------- TAB 3: HISTORY ----------
  function renderHistoryTab() {
    const data = getActiveData();
    const now = Date.now();
    const weekWorkouts = data.workouts.filter((w) => now - new Date(w.finishedAt).getTime() <= 7 * 86400000).length;
    const totalVol = data.workouts.reduce((s, w) => s + (Number(w.totalVolume) || 0), 0);

    document.getElementById('historySummaryGrid').innerHTML = `
      <div class="stat-box"><span class="stat-box__label">Esta semana</span><span class="stat-box__value accent-green">${weekWorkouts}</span></div>
      <div class="stat-box"><span class="stat-box__label">Volumen total</span><span class="stat-box__value">${totalVol >= 10000 ? `${formatNumber(totalVol / 1000)} t` : `${formatNumber(totalVol)} kg`}</span></div>
    `;

    renderCalendar();
    renderProgressSection();
    renderHistoryList();
  }

  function renderCalendar() {
    const data = getActiveData();
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    document.getElementById('calendarMonthLabel').textContent = new Date(year, month, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

    const trained = new Set();
    let count = 0;
    for (const w of data.workouts) {
      const d = new Date(w.finishedAt);
      trained.add(toDayKey(d));
      if (d.getFullYear() === year && d.getMonth() === month) count += 1;
    }
    document.getElementById('calendarMonthStats').textContent = `${count} ${count === 1 ? 'entrenamiento' : 'entrenamientos'} este mes`;

    const startOffset = (new Date(year, month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayKey = toDayKey(new Date());

    let html = '';
    for (let i = 0; i < startOffset; i++) html += `<div class="cal-day cal-day--empty"></div>`;
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const cls = ['cal-day', key === todayKey ? 'cal-day--today' : '', trained.has(key) ? 'cal-day--trained' : '', key === selectedCalendarDayKey ? 'cal-day--selected' : ''].filter(Boolean).join(' ');
      html += `<button type="button" class="${cls}" data-cal-day="${key}">${day}</button>`;
    }
    document.getElementById('calendarGrid').innerHTML = html;

    const bar = document.getElementById('calendarFilterBar');
    if (selectedCalendarDayKey) {
      bar.classList.remove('hidden');
      document.getElementById('calendarFilterText').textContent = `Día ${selectedCalendarDayKey}`;
    } else {
      bar.classList.add('hidden');
    }
  }

  function renderProgressSection() {
    const data = getActiveData();
    const select = document.getElementById('progressExerciseSelect');
    if (!selectedProgressExerciseId || !getExerciseById(selectedProgressExerciseId)) {
      selectedProgressExerciseId = (data.exercises[0] || {}).id || '';
    }
    select.innerHTML = data.exercises
      .map((ex) => `<option value="${escapeHtml(ex.id)}" ${ex.id === selectedProgressExerciseId ? 'selected' : ''}>${escapeHtml(ex.name)}</option>`)
      .join('');

    const stats = getExerciseHistoryStats(selectedProgressExerciseId);
    const last = stats.sessions[stats.sessions.length - 1];
    document.getElementById('progressStatsRow').innerHTML = `
      <div class="mini-stat"><span class="mini-stat__label">Peso máx.</span><span class="mini-stat__val accent-blue">${stats.bestWeight > 0 ? `${formatNumber(stats.bestWeight)} kg` : '—'}</span></div>
      <div class="mini-stat"><span class="mini-stat__label">1RM est.</span><span class="mini-stat__val accent-gold">${stats.best1RM > 0 ? `${formatNumber(stats.best1RM)} kg` : '—'}</span></div>
      <div class="mini-stat"><span class="mini-stat__label">Último</span><span class="mini-stat__val">${last ? `${formatNumber(last.maxWeight)} kg` : '—'}</span></div>
    `;

    const chart = document.getElementById('progressChartContainer');
    if (!stats.sessions.length) {
      chart.innerHTML = `<div class="chart-empty">Completa un entrenamiento con este ejercicio para ver su gráfica.</div>`;
      return;
    }

    const pts = stats.sessions.slice(-10);
    const W = 340, H = 160, padL = 36, padR = 14, padT = 18, padB = 26;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const weights = pts.map((p) => p.maxWeight);
    let minV = Math.min(...weights), maxV = Math.max(...weights);
    if (minV === maxV) { minV = Math.max(0, minV - 5); maxV += 5; }
    else { const sp = maxV - minV; minV = Math.max(0, minV - sp * 0.15); maxV += sp * 0.15; }

    const coords = pts.map((p, i) => ({
      x: pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW,
      y: padT + plotH - ((p.maxWeight - minV) / (maxV - minV)) * plotH
    }));
    const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const area = coords.length > 1 ? `${coords[0].x.toFixed(1)},${padT + plotH} ${poly} ${coords[coords.length - 1].x.toFixed(1)},${padT + plotH}` : '';

    chart.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="160">
        <defs><linearGradient id="kArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#10B981" stop-opacity="0.38"/><stop offset="100%" stop-color="#10B981" stop-opacity="0.02"/></linearGradient></defs>
        ${area ? `<polygon points="${area}" fill="url(#kArea)"/>` : ''}
        ${coords.length > 1 ? `<polyline fill="none" stroke="#10B981" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" points="${poly}"/>` : ''}
        ${coords.map((c) => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="#06B6D4" stroke="#06080C" stroke-width="2"/>`).join('')}
      </svg>
    `;
  }

  function renderHistoryList() {
    const data = getActiveData();
    const filtered = selectedCalendarDayKey ? data.workouts.filter((w) => toDayKey(w.finishedAt) === selectedCalendarDayKey) : data.workouts;
    document.getElementById('historyCountLabel').textContent = `${filtered.length} ${filtered.length === 1 ? 'entrenamiento' : 'entrenamientos'}`;

    const list = document.getElementById('historyList');
    if (!filtered.length) {
      list.innerHTML = `<div class="empty-state"><strong>Sin sesiones</strong>Completa una rutina para registrar tu historial.</div>`;
      return;
    }

    list.innerHTML = filtered
      .map((w) => `
        <article class="history-card">
          <div class="history-card__top">
            <div>
              <h4 class="history-card__title">${escapeHtml(w.name)}</h4>
              <div class="history-card__date">${escapeHtml(formatDateTime(w.finishedAt))}</div>
            </div>
            ${w.prsCount > 0 ? `<span class="badge badge-gold">🏆 ${w.prsCount} PR</span>` : ''}
          </div>
          <div class="history-card__metrics">
            <span>⏱ <strong>${formatDurationHuman(w.durationSec)}</strong></span>
            <span>🏋️ <strong>${formatNumber(w.totalVolume)} kg</strong></span>
            <span>✓ <strong>${w.totalSets} series</strong></span>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-ghost-danger btn-xs" data-hist-del="${escapeHtml(w.id)}">Eliminar</button>
          </div>
        </article>
      `)
      .join('');
  }

  // ---------- TAB 4: EXERCISES & ANIMATED GUIDE DRAWER ----------
  function renderExercisesTab() {
    const data = getActiveData();
    document.getElementById('disciplineFilterPills').innerHTML = ['Todas', ...DEFAULTS.DISCIPLINES]
      .map((d) => `<button type="button" class="filter-pill ${selectedDisciplineFilter === d ? 'active' : ''}" data-disc-filter="${escapeHtml(d)}">${escapeHtml(d)}</button>`)
      .join('');

    document.getElementById('muscleFilterPills').innerHTML = ['Todos', ...DEFAULTS.MUSCLE_GROUPS]
      .map((m) => `<button type="button" class="filter-pill ${selectedMuscleFilter === m ? 'active' : ''}" data-muscle="${escapeHtml(m)}">${escapeHtml(m)}</button>`)
      .join('');

    const q = exerciseSearchQuery.trim().toLowerCase();
    document.getElementById('clearExerciseSearchBtn').classList.toggle('hidden', !q);

    const filtered = data.exercises.filter((ex) => {
      const mDisc = selectedDisciplineFilter === 'Todas' || (ex.discipline || 'Fuerza') === selectedDisciplineFilter;
      const mMusc = selectedMuscleFilter === 'Todos' || ex.muscle === selectedMuscleFilter;
      const mQ = !q || ex.name.toLowerCase().includes(q) || ex.muscle.toLowerCase().includes(q) || (ex.equipment || '').toLowerCase().includes(q);
      return mDisc && mMusc && mQ;
    });

    document.getElementById('exercisesCountLabel').textContent = `${filtered.length} ejercicios`;
    document.getElementById('exercisesList').innerHTML = filtered.length
      ? filtered
          .map(
            (ex) => `
            <article class="exercise-card" data-ex-id="${escapeHtml(ex.id)}">
              <div class="exercise-card__main">
                <h4 class="exercise-card__name">
                  <span>${escapeHtml(ex.name)}</span>
                  <span class="badge badge-cyan">${escapeHtml(ex.discipline || 'Fuerza')}</span>
                </h4>
                <div class="exercise-card__meta">
                  <span>${escapeHtml(ex.muscle)}</span><span>·</span><span>${escapeHtml(ex.equipment || 'Libre')}</span>
                </div>
              </div>
              <button type="button" class="icon-btn" aria-label="Ver guía">▶</button>
            </article>
          `
          )
          .join('')
      : `<div class="empty-state"><strong>Sin resultados</strong>Prueba otro filtro.</div>`;
  }

  function openExerciseGuideDrawer(exerciseId) {
    const ex = getExerciseById(exerciseId);
    if (!ex) return;
    const steps = ex.steps && ex.steps.length ? ex.steps : [
      'Colócate en postura estable y activa el core.',
      'Ejecuta el recorrido completo de forma controlada.',
      'Respira de manera fluida en cada repetición.'
    ];
    const stats = getExerciseHistoryStats(ex.id);

    openModal({
      title: ex.name,
      bodyHtml: `
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <span class="badge badge-cyan">${escapeHtml(ex.discipline || 'Fuerza')}</span>
          <span class="badge badge-blue">${escapeHtml(ex.muscle)}</span>
          <span class="badge">${escapeHtml(ex.equipment || 'Libre')}</span>
        </div>
        <div class="demo-stage">${renderExerciseDemoSvg(ex.anim)}</div>
        <div>
          <h4 class="form-label" style="margin:0 0 8px">Cómo hacerlo (1 · 2 · 3)</h4>
          <ol class="guide-steps">
            ${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
          </ol>
        </div>
        ${stats.bestWeight > 0 ? `<div class="mini-stat"><span class="mini-stat__label">Tu récord actual</span><span class="mini-stat__val accent-green">${formatNumber(stats.bestWeight)} kg (1RM est. ${formatNumber(stats.best1RM)} kg)</span></div>` : ''}
      `,
      footerHtml: `<button id="guideCloseBtn" class="btn btn-primary btn-block" type="button">Entendido</button>`,
      onMount: () => {
        document.getElementById('guideCloseBtn').onclick = closeModal;
      }
    });
  }

  function openCreateExerciseModal() {
    openModal({
      title: 'Nuevo ejercicio',
      bodyHtml: `
        <div class="form-group"><label class="form-label" for="newExName">Nombre</label><input id="newExName" class="input-field" type="text" placeholder="Ej. Press con banda"></div>
        <div class="form-group"><label class="form-label" for="newExDisc">Disciplina</label><select id="newExDisc" class="input-field">${DEFAULTS.DISCIPLINES.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label" for="newExMuscle">Grupo muscular</label><select id="newExMuscle" class="input-field">${DEFAULTS.MUSCLE_GROUPS.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label" for="newExEquip">Equipamiento</label><select id="newExEquip" class="input-field">${EQUIPMENT_OPTIONS.map((eq) => `<option value="${escapeHtml(eq)}">${escapeHtml(eq)}</option>`).join('')}</select></div>
      `,
      footerHtml: `<button id="cancelNewExBtn" class="btn btn-secondary" style="flex:1" type="button">Cancelar</button><button id="saveNewExBtn" class="btn btn-primary" style="flex:1.4" type="button">Guardar</button>`,
      onMount: () => {
        document.getElementById('cancelNewExBtn').onclick = closeModal;
        document.getElementById('saveNewExBtn').onclick = () => {
          const name = sanitizeText(document.getElementById('newExName').value, 60);
          if (!name) { showToast('Escribe el nombre'); return; }
          getActiveData().exercises.unshift({
            id: uid('ex-c'),
            name,
            discipline: document.getElementById('newExDisc').value,
            muscle: document.getElementById('newExMuscle').value,
            equipment: document.getElementById('newExEquip').value,
            spaces: ['gym', 'box', 'home', 'park'],
            anim: 'press',
            steps: ['Mantén control postural.', 'Realiza rango completo.', 'Respira constante.'],
            custom: true
          });
          saveStore();
          closeModal();
          renderExercisesTab();
          showToast('Ejercicio creado', 'success');
        };
      }
    });
  }

  // ---------- TAB 5: PROFILE, MULTI-PROFILE & SECURE BACKUP ----------
  function renderProfileTab() {
    const data = getActiveData();
    const p = data.profile;
    document.getElementById('profileNameHeading').textContent = p.name;
    document.getElementById('profileSubtitle').textContent = `${p.age} años · ${p.weightKg} kg · ${p.daysPerWeek} días/sem`;
    document.getElementById('profileAvatar').textContent = p.name.slice(0, 2).toUpperCase();

    const profilesHtml = Object.entries(rootStore.profiles)
      .map(([id, profData]) => {
        const isCurrent = id === rootStore.activeProfileId;
        return `
          <button type="button" class="picker-item ${isCurrent ? 'selected' : ''}" data-switch-profile="${escapeHtml(id)}">
            <div>
              <div style="font-weight:700;font-size:13.5px">${escapeHtml(profData.profile.name)}</div>
              <div style="font-size:11.5px;color:var(--text-secondary)">${profData.workouts.length} sesiones · ${profData.profile.weightKg} kg</div>
            </div>
            <span class="badge ${isCurrent ? 'badge-green' : ''}">${isCurrent ? 'Activo' : 'Cambiar'}</span>
          </button>
        `;
      })
      .join('');
    document.getElementById('profilesSwitcherList').innerHTML = profilesHtml;

    const totalW = data.workouts.length;
    const totalVol = data.workouts.reduce((s, w) => s + (Number(w.totalVolume) || 0), 0);
    document.getElementById('profileStatsGrid').innerHTML = `
      <div class="stat-box"><span class="stat-box__label">Entrenamientos</span><span class="stat-box__value accent-blue">${totalW}</span></div>
      <div class="stat-box"><span class="stat-box__label">Volumen total</span><span class="stat-box__value">${totalVol >= 10000 ? `${formatNumber(totalVol / 1000)} t` : `${formatNumber(totalVol)} kg`}</span></div>
    `;

    document.querySelectorAll('#defaultRestPresets .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.rest) === Number(data.settings.defaultRestSec));
    });
    document.getElementById('settingSoundToggle').checked = Boolean(data.settings.soundEnabled);
    document.getElementById('settingVibrateToggle').checked = Boolean(data.settings.vibrateEnabled);
    document.getElementById('backupMetaText').textContent = data.lastBackupAt ? `Última copia: ${formatDateTime(data.lastBackupAt)}` : 'Sin copias exportadas todavía.';
  }

  function openProfileEditorModal(isNew) {
    const p = isNew ? { name: '', age: 28, weightKg: 75, goal: 'recomp', daysPerWeek: 4, injuries: [] } : getActiveData().profile;
    openModal({
      title: isNew ? 'Crear perfil local' : 'Editar perfil',
      bodyHtml: `
        <div class="form-group"><label class="form-label" for="profName">Nombre</label><input id="profName" class="input-field" type="text" value="${escapeHtml(p.name)}" placeholder="Ej. Laura"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="form-group"><label class="form-label" for="profAge">Edad (años)</label><input id="profAge" class="input-field" type="number" min="14" max="99" value="${escapeHtml(p.age)}"></div>
          <div class="form-group"><label class="form-label" for="profWeight">Peso (kg)</label><input id="profWeight" class="input-field" type="number" step="0.5" min="35" max="250" value="${escapeHtml(p.weightKg)}"></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="form-group"><label class="form-label" for="profGoal">Objetivo</label>
            <select id="profGoal" class="input-field">
              <option value="cut" ${p.goal === 'cut' ? 'selected' : ''}>Perder grasa</option>
              <option value="recomp" ${p.goal === 'recomp' ? 'selected' : ''}>Recomposición</option>
              <option value="bulk" ${p.goal === 'bulk' ? 'selected' : ''}>Ganar músculo</option>
            </select>
          </div>
          <div class="form-group"><label class="form-label" for="profDays">Días/semana</label><input id="profDays" class="input-field" type="number" min="1" max="7" value="${escapeHtml(p.daysPerWeek)}"></div>
        </div>
        <div class="form-group">
          <label class="form-label" for="profInjury">Zona sensible / lesión</label>
          <select id="profInjury" class="input-field">
            ${INJURY_OPTIONS.map((inj) => `<option value="${escapeHtml(inj)}" ${(p.injuries || [])[0] === inj ? 'selected' : ''}>${escapeHtml(inj)}</option>`).join('')}
          </select>
        </div>
      `,
      footerHtml: `<button id="profCancelBtn" class="btn btn-secondary" style="flex:1" type="button">Cancelar</button><button id="profSaveBtn" class="btn btn-primary" style="flex:1.4" type="button">Guardar</button>`,
      onMount: () => {
        document.getElementById('profCancelBtn').onclick = closeModal;
        document.getElementById('profSaveBtn').onclick = () => {
          const name = sanitizeText(document.getElementById('profName').value, 40);
          if (!name) { showToast('Escribe un nombre'); return; }
          const age = Math.max(14, Math.min(99, Number(document.getElementById('profAge').value) || 28));
          const weightKg = Math.max(35, Math.min(250, Number(document.getElementById('profWeight').value) || 75));
          const goal = document.getElementById('profGoal').value;
          const daysPerWeek = Math.max(1, Math.min(7, Number(document.getElementById('profDays').value) || 4));
          const inj = document.getElementById('profInjury').value;
          const injuries = inj === 'Ninguna' ? [] : [inj];

          if (isNew) {
            const id = uid('prof');
            rootStore.profiles[id] = createProfileData(name, age, weightKg, goal, daysPerWeek, injuries);
            rootStore.activeProfileId = id;
          } else {
            Object.assign(getActiveData().profile, { name, age, weightKg, goal, daysPerWeek, injuries });
          }
          saveStore();
          closeModal();
          switchTab('profile');
          showToast(isNew ? 'Perfil creado' : 'Perfil actualizado', 'success');
        };
      }
    });
  }

  function exportBackupJson() {
    const data = getActiveData();
    const payload = { app: 'KRONOS_LAB', version: 1, exportedAt: new Date().toISOString(), rootStore };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kronos-lab-backup-${toDayKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    data.lastBackupAt = payload.exportedAt;
    saveStore();
    renderProfileTab();
    showToast('Copia de seguridad exportada', 'success');
  }

  function handleImportBackupFile(file) {
    if (!file || file.size > 5 * 1024 * 1024) {
      showToast('Archivo inválido o demasiado grande (máx 5MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!parsed || parsed.app !== 'KRONOS_LAB' || !parsed.rootStore || !parsed.rootStore.profiles || !parsed.rootStore.activeProfileId) {
          showToast('Formato de copia no válido para KRONOS LAB');
          return;
        }
        const profCount = Object.keys(parsed.rootStore.profiles).length;
        if (profCount < 1 || profCount > 20) {
          showToast('Número de perfiles fuera de rango');
          return;
        }
        confirmAction({
          title: 'Importar copia KRONOS LAB',
          message: `Se restaurarán ${profCount} perfiles locales. Esto reemplazará los datos actuales.`,
          confirmText: 'Restaurar',
          onConfirm: () => {
            rootStore = parsed.rootStore;
            saveStore();
            switchTab('profile');
            showToast('Copia importada con éxito', 'success');
          }
        });
      } catch (_) {
        showToast('Error al leer el archivo JSON');
      }
    };
    reader.readAsText(file);
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Space & Disciplines
    document.getElementById('spaceSelectorGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-space]');
      if (!btn) return;
      getActiveData().context.space = btn.dataset.space;
      saveStore();
      renderTrainTab();
    });
    document.getElementById('disciplineSelectorRow').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-disc]');
      if (!btn) return;
      const d = btn.dataset.disc;
      const list = getActiveData().context.disciplines;
      if (list.includes(d)) {
        if (list.length > 1) getActiveData().context.disciplines = list.filter((x) => x !== d);
      } else {
        list.push(d);
      }
      saveStore();
      renderTrainTab();
    });

    document.getElementById('generateCoachWorkoutBtn').addEventListener('click', generateCoachWorkout);
    document.getElementById('startEmptyWorkoutBtn').addEventListener('click', () => startWorkoutFromRoutine(null));
    document.getElementById('exploreTemplatesBtn').addEventListener('click', openTemplatesModal);
    document.getElementById('newRoutineBtn').addEventListener('click', () => openRoutineEditorModal(null));
    document.getElementById('routinesList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const act = btn.dataset.action;
      const data = getActiveData();
      if (act === 'start-routine') {
        const rt = data.routines.find((r) => r.id === id);
        if (rt) startWorkoutFromRoutine(rt);
      } else if (act === 'edit-routine') {
        openRoutineEditorModal(id);
      } else if (act === 'duplicate-routine') {
        const rt = data.routines.find((r) => r.id === id);
        if (rt) {
          const copy = cloneSafe(rt);
          copy.id = uid('rt');
          copy.name = `${rt.name} (Copia)`;
          data.routines.unshift(copy);
          saveStore();
          renderRoutines();
          showToast('Rutina duplicada', 'success');
        }
      } else if (act === 'delete-routine') {
        confirmAction({
          title: 'Eliminar rutina',
          message: '¿Seguro que quieres eliminar esta rutina?',
          confirmText: 'Eliminar',
          danger: true,
          onConfirm: () => {
            data.routines = data.routines.filter((r) => r.id !== id);
            saveStore();
            renderRoutines();
          }
        });
      }
    });

    // Nutrition & Check-in
    document.getElementById('logDietAdherenceBtn').addEventListener('click', () => {
      const data = getActiveData();
      const key = toDayKey(new Date());
      if (data.nutrition.adherenceDays.includes(key)) {
        data.nutrition.adherenceDays = data.nutrition.adherenceDays.filter((k) => k !== key);
      } else {
        data.nutrition.adherenceDays.push(key);
        showToast('¡Día cumplido registrado!', 'success');
      }
      saveStore();
      renderNutritionTab();
    });
    document.getElementById('openCheckinModalBtn').addEventListener('click', openCheckinModal);

    // Active Workout
    document.getElementById('resumeWorkoutBarBtn').addEventListener('click', showActiveWorkoutOverlay);
    document.getElementById('minimizeWorkoutBtn').addEventListener('click', minimizeActiveWorkout);
    document.getElementById('togglePauseWorkoutBtn').addEventListener('click', togglePauseWorkout);
    document.getElementById('openRestTimerHeaderBtn').addEventListener('click', () => {
      if (restTimerState.active) finishRestTimer(false);
      else startRestTimer(getActiveData().settings.defaultRestSec || 90);
    });
    document.getElementById('finishWorkoutBtn').addEventListener('click', finishActiveWorkout);
    document.getElementById('discardWorkoutBtn').addEventListener('click', () => {
      confirmAction({ title: 'Descartar sesión', message: 'Se perderán las series no guardadas.', confirmText: 'Descartar', danger: true, onConfirm: discardActiveWorkout });
    });
    document.getElementById('activeWorkoutNameInput').addEventListener('input', (e) => {
      if (getActiveData().activeWorkout) {
        getActiveData().activeWorkout.name = e.target.value;
        saveStore();
      }
    });
    document.getElementById('addExerciseToWorkoutBtn').addEventListener('click', () => {
      openExercisePickerModal({
        multi: false,
        onConfirm: ([exId]) => {
          const data = getActiveData();
          if (!data.activeWorkout || !exId) return;
          data.activeWorkout.exercises.push({ exerciseId: exId, restSec: data.settings.defaultRestSec || 90, sets: [{ kg: '', reps: '', type: 'N', completed: false }] });
          saveStore();
          renderActiveWorkout();
        }
      });
    });

    const activeContainer = document.getElementById('activeExercisesContainer');
    activeContainer.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-wk-input]');
      const w = getActiveData().activeWorkout;
      if (!inp || !w) return;
      const set = w.exercises[Number(inp.dataset.exIdx)]?.sets[Number(inp.dataset.setIdx)];
      if (!set) return;
      set[inp.dataset.wkInput] = inp.value;
      saveStore();
      if (set.completed) updateActiveMetricsHeader();
    });
    activeContainer.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-wk-rest]');
      const w = getActiveData().activeWorkout;
      if (!sel || !w) return;
      w.exercises[Number(sel.dataset.wkRest)].restSec = Number(sel.value);
      saveStore();
    });
    activeContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wk-act]');
      const w = getActiveData().activeWorkout;
      if (!btn || !w) return;
      const act = btn.dataset.wkAct;
      if (act === 'show-guide') {
        openExerciseGuideDrawer(btn.dataset.exId);
        return;
      }
      const exIdx = Number(btn.dataset.exIdx);
      const setIdx = Number(btn.dataset.setIdx);
      const exItem = w.exercises[exIdx];
      if (!exItem) return;

      if (act === 'toggle-set') handleToggleSet(exIdx, setIdx);
      else if (act === 'cycle-type') {
        const order = ['N', 'W', 'F'];
        const cur = exItem.sets[setIdx].type || 'N';
        exItem.sets[setIdx].type = order[(order.indexOf(cur) + 1) % order.length];
        saveStore();
        renderActiveWorkout();
      } else if (act === 'plate-calc') {
        openPlateCalculatorModal(exItem.sets[setIdx].kg, (val) => {
          exItem.sets[setIdx].kg = String(val);
          saveStore();
          renderActiveWorkout();
        });
      } else if (act === 'copy-prev') {
        if (btn.dataset.prevKg !== '' || btn.dataset.prevReps !== '') {
          exItem.sets[setIdx].kg = btn.dataset.prevKg;
          exItem.sets[setIdx].reps = btn.dataset.prevReps;
          saveStore();
          renderActiveWorkout();
        }
      } else if (act === 'add-set') {
        const last = exItem.sets[exItem.sets.length - 1];
        exItem.sets.push({ kg: last ? last.kg : '', reps: last ? last.reps : '', type: 'N', completed: false });
        saveStore();
        renderActiveWorkout();
      } else if (act === 'remove-last-set' && exItem.sets.length > 1) {
        exItem.sets.pop();
        saveStore();
        renderActiveWorkout();
      } else if (act === 'remove-exercise') {
        w.exercises.splice(exIdx, 1);
        saveStore();
        renderActiveWorkout();
      }
    });

    // Rest Timer
    document.getElementById('restMinus15Btn').addEventListener('click', () => adjustRestTimer(-15));
    document.getElementById('restPlus15Btn').addEventListener('click', () => adjustRestTimer(15));
    document.getElementById('restSkipBtn').addEventListener('click', () => finishRestTimer(false));
    document.querySelectorAll('.rest-preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => startRestTimer(Number(btn.dataset.preset)));
    });

    // History
    document.getElementById('calPrevBtn').addEventListener('click', () => {
      calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1);
      renderCalendar();
    });
    document.getElementById('calNextBtn').addEventListener('click', () => {
      calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1);
      renderCalendar();
    });
    document.getElementById('calendarGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cal-day]');
      if (!btn) return;
      selectedCalendarDayKey = selectedCalendarDayKey === btn.dataset.calDay ? null : btn.dataset.calDay;
      renderCalendar();
      renderHistoryList();
    });
    document.getElementById('clearDateFilterBtn').addEventListener('click', () => {
      selectedCalendarDayKey = null;
      renderCalendar();
      renderHistoryList();
    });
    document.getElementById('progressExerciseSelect').addEventListener('change', (e) => {
      selectedProgressExerciseId = e.target.value;
      renderProgressSection();
    });
    document.getElementById('historyList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-hist-del]');
      if (!btn) return;
      const id = btn.dataset.histDel;
      confirmAction({
        title: 'Eliminar sesión',
        message: '¿Seguro que quieres borrar este entrenamiento?',
        confirmText: 'Eliminar',
        danger: true,
        onConfirm: () => {
          const data = getActiveData();
          data.workouts = data.workouts.filter((w) => w.id !== id);
          saveStore();
          renderHistoryTab();
        }
      });
    });

    // Exercises
    document.getElementById('exerciseSearchInput').addEventListener('input', (e) => {
      exerciseSearchQuery = e.target.value;
      renderExercisesTab();
    });
    document.getElementById('clearExerciseSearchBtn').addEventListener('click', () => {
      exerciseSearchQuery = '';
      document.getElementById('exerciseSearchInput').value = '';
      renderExercisesTab();
    });
    document.getElementById('disciplineFilterPills').addEventListener('click', (e) => {
      const p = e.target.closest('[data-disc-filter]');
      if (!p) return;
      selectedDisciplineFilter = p.dataset.discFilter;
      renderExercisesTab();
    });
    document.getElementById('muscleFilterPills').addEventListener('click', (e) => {
      const p = e.target.closest('[data-muscle]');
      if (!p) return;
      selectedMuscleFilter = p.dataset.muscle;
      renderExercisesTab();
    });
    document.getElementById('createExerciseBtn').addEventListener('click', openCreateExerciseModal);
    document.getElementById('exercisesList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-ex-id]');
      if (card) openExerciseGuideDrawer(card.dataset.exId);
    });

    // Profile
    document.getElementById('editProfileBtn').addEventListener('click', () => openProfileEditorModal(false));
    document.getElementById('newProfileBtn').addEventListener('click', () => openProfileEditorModal(true));
    document.getElementById('profilesSwitcherList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-switch-profile]');
      if (!btn) return;
      rootStore.activeProfileId = btn.dataset.switchProfile;
      saveStore();
      switchTab('profile');
      showToast(`Perfil activo: ${getActiveData().profile.name}`, 'success');
    });
    document.getElementById('defaultRestPresets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rest]');
      if (!btn) return;
      getActiveData().settings.defaultRestSec = Number(btn.dataset.rest);
      saveStore();
      renderProfileTab();
    });
    document.getElementById('settingSoundToggle').addEventListener('change', (e) => {
      getActiveData().settings.soundEnabled = e.target.checked;
      saveStore();
      if (e.target.checked) unlockAudio();
    });
    document.getElementById('settingVibrateToggle').addEventListener('change', (e) => {
      getActiveData().settings.vibrateEnabled = e.target.checked;
      saveStore();
    });
    document.getElementById('exportBackupBtn').addEventListener('click', exportBackupJson);
    document.getElementById('importBackupBtn').addEventListener('click', () => document.getElementById('importBackupInput').click());
    document.getElementById('importBackupInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      handleImportBackupFile(file);
    });

    // Modal & PWA
    document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') closeModal();
    });
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      document.getElementById('installPwaBtn').classList.remove('hidden');
    });
    document.getElementById('installPwaBtn').addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      document.getElementById('installPwaBtn').classList.add('hidden');
    });
  }

  function openTemplatesModal() {
    const listHtml = DEFAULTS.INITIAL_ROUTINES.map(
      (rt) => `
        <div class="picker-item">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:14px">${escapeHtml(rt.name)}</div>
            <div style="font-size:12px;color:var(--text-secondary)">${rt.exercises.length} ejercicios · ${escapeHtml(rt.notes || '')}</div>
          </div>
          <button type="button" class="btn btn-primary btn-xs" data-import-tpl="${escapeHtml(rt.id)}">Añadir</button>
        </div>
      `
    ).join('');

    openModal({
      title: 'Plantillas de entrenamiento',
      bodyHtml: `<div class="card-stack" style="gap:8px">${listHtml}</div>`,
      footerHtml: `<button id="tplCloseBtn" class="btn btn-secondary btn-block" type="button">Cerrar</button>`,
      onMount: () => {
        document.getElementById('tplCloseBtn').onclick = closeModal;
        document.getElementById('modalBody').onclick = (e) => {
          const btn = e.target.closest('[data-import-tpl]');
          if (!btn) return;
          const tpl = DEFAULTS.INITIAL_ROUTINES.find((r) => r.id === btn.dataset.importTpl);
          if (!tpl) return;
          const copy = cloneSafe(tpl);
          copy.id = uid('rt');
          getActiveData().routines.unshift(copy);
          saveStore();
          closeModal();
          renderRoutines();
          showToast(`Plantilla "${copy.name}" añadida`, 'success');
        };
      }
    });
  }

  function updateBgFxState() {
    const fx = document.querySelector('.bg-fx');
    if (!fx) return;
    const hasActive = Boolean(getActiveData().activeWorkout);
    fx.classList.toggle('is-active', hasActive);
    fx.classList.toggle('is-resting', Boolean(restTimerState.active));
  }

  function initInteractiveBackground() {
    const canvas = document.getElementById('bgParticlesCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let pointerX = -1000;
    let pointerY = -1000;
    let pointerActive = false;
    let scrollOffset = 0;
    let rafId = null;
    let tick = 0;
    const ripples = [];

    const nodes = Array.from({ length: 30 }, (_, i) => ({
      x: Math.random() * 400,
      y: Math.random() * 850,
      px: 0,
      py: 0,
      r: 1.8 + (i % 3) * 0.85,
      vx: (Math.random() - 0.5) * 0.65,
      vy: (Math.random() - 0.5) * 0.65,
      tone: i % 3 === 0 ? '16, 185, 129' : i % 3 === 1 ? '0, 240, 255' : '59, 130, 246'
    }));

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes.forEach((n) => {
        if (!n.x || n.x > width) n.x = Math.random() * width;
        if (!n.y || n.y > height) n.y = Math.random() * height;
        n.px = n.x;
        n.py = n.y;
      });
    }

    function drawAuroraWave(baseY, amp, freq, phase, color1, color2, lineW) {
      const grad = ctx.createLinearGradient(0, baseY - amp, width, baseY + amp);
      grad.addColorStop(0, color1);
      grad.addColorStop(0.5, color2);
      grad.addColorStop(1, color1);

      ctx.beginPath();
      ctx.moveTo(0, baseY);
      for (let x = 0; x <= width; x += 32) {
        const y = baseY + Math.sin(x * freq + phase) * amp + Math.cos(x * freq * 0.6 - phase * 0.8) * (amp * 0.5);
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle = grad;
      ctx.lineWidth = lineW;
      ctx.stroke();
    }

    function drawPerspectiveGrid(pulse, isUrgent) {
      const horizon = height * 0.54;
      const bottom = height;
      const centerX = width * 0.5 + (pointerActive ? (pointerX - width * 0.5) * 0.06 : 0);
      const gridAlpha = 0.07 + pulse * 0.06;
      ctx.strokeStyle = isUrgent ? `rgba(239, 68, 68, ${gridAlpha})` : `rgba(0, 240, 255, ${gridAlpha})`;
      ctx.lineWidth = 1;

      for (let i = -6; i <= 6; i++) {
        ctx.beginPath();
        ctx.moveTo(centerX + i * (width * 0.04), horizon);
        ctx.lineTo(centerX + i * (width * 0.22), bottom);
        ctx.stroke();
      }
      for (let r = 0; r < 7; r++) {
        const t = ((r / 7) + (tick * 0.12) % (1 / 7));
        const y = horizon + (bottom - horizon) * (t * t);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
    }

    function draw() {
      if (document.hidden) {
        rafId = null;
        return;
      }
      tick += 0.022;
      ctx.clearRect(0, 0, width, height);

      const isResting = restTimerState.active;
      const remainingSec = isResting ? Math.ceil((restTimerState.endTime - Date.now()) / 1000) : 0;
      const isUrgent = isResting && remainingSec <= 10;
      const isTraining = Boolean(getActiveData().activeWorkout);
      const speedMult = isTraining ? 1.75 : 1.1;
      const pulse = (Math.sin(tick * (isUrgent ? 4.5 : 2)) + 1) * 0.5;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Vibrant radial nebula glows
      const neb1 = ctx.createRadialGradient(
        width * (0.22 + Math.sin(tick * 0.4) * 0.08),
        height * (0.2 + Math.cos(tick * 0.35) * 0.06),
        10,
        width * 0.25,
        height * 0.22,
        width * 0.65
      );
      neb1.addColorStop(0, isUrgent ? 'rgba(239, 68, 68, 0.26)' : 'rgba(16, 185, 129, 0.26)');
      neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const neb2 = ctx.createRadialGradient(
        width * (0.78 + Math.cos(tick * 0.3) * 0.08),
        height * (0.55 + Math.sin(tick * 0.45) * 0.08),
        10,
        width * 0.78,
        height * 0.55,
        width * 0.65
      );
      neb2.addColorStop(0, isUrgent ? 'rgba(245, 158, 11, 0.22)' : 'rgba(0, 240, 255, 0.22)');
      neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, width, height);

      // 3D Perspective Grid
      drawPerspectiveGrid(pulse, isUrgent);

      // Kinetic Aurora Waves
      const scrollShift = (scrollOffset * 0.06) % 80;
      drawAuroraWave(height * 0.22 - scrollShift, 28, 0.014, tick * speedMult, 'rgba(16, 185, 129, 0.45)', 'rgba(0, 240, 255, 0.55)', 2.4);
      drawAuroraWave(height * 0.34 - scrollShift, 22, 0.011, -tick * speedMult * 0.8, 'rgba(59, 130, 246, 0.38)', 'rgba(16, 185, 129, 0.45)', 2.0);
      if (isTraining || isResting) {
        drawAuroraWave(height * 0.46 - scrollShift, 18, 0.016, tick * 1.4, isUrgent ? 'rgba(239, 68, 68, 0.55)' : 'rgba(0, 240, 255, 0.48)', 'rgba(245, 158, 11, 0.4)', 1.8);
      }

      // Rest timer synchronized energy ring
      if (isResting) {
        const ringR = 54 + pulse * 16;
        ctx.beginPath();
        ctx.arc(width * 0.5, height * 0.42, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = isUrgent ? `rgba(239, 68, 68, ${0.28 + pulse * 0.35})` : `rgba(0, 240, 255, ${0.22 + pulse * 0.28})`;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // Constellation nodes with trails & attraction
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        n.px = n.x;
        n.py = n.y;
        n.x += n.vx * speedMult;
        n.y += n.vy * speedMult;

        if (pointerActive) {
          const dx = pointerX - n.x;
          const dy = pointerY - n.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 160 && dist > 4) {
            n.x += (dx / dist) * 1.35;
            n.y += (dy / dist) * 1.35;
          }
        }

        if (n.x < 0) { n.x = width; n.px = width; }
        if (n.x > width) { n.x = 0; n.px = 0; }
        if (n.y < 0) { n.y = height; n.py = height; }
        if (n.y > height) { n.y = 0; n.py = 0; }

        for (let j = i + 1; j < nodes.length; j++) {
          const m = nodes[j];
          const d = Math.hypot(n.x - m.x, n.y - m.y);
          if (d < 120) {
            const alpha = (1 - d / 120) * (isTraining ? 0.36 : 0.24);
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(m.x, m.y);
            ctx.strokeStyle = isUrgent ? `rgba(239, 68, 68, ${alpha})` : `rgba(0, 240, 255, ${alpha})`;
            ctx.lineWidth = 1.1;
            ctx.stroke();
          }
        }

        // Soft trail
        ctx.beginPath();
        ctx.moveTo(n.px, n.py);
        ctx.lineTo(n.x, n.y);
        ctx.strokeStyle = `rgba(${n.tone}, 0.45)`;
        ctx.lineWidth = n.r;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = isUrgent ? 'rgba(245, 158, 11, 0.85)' : `rgba(${n.tone}, 0.85)`;
        ctx.fill();
      }

      // Pointer glow
      if (pointerActive) {
        const pGlow = ctx.createRadialGradient(pointerX, pointerY, 2, pointerX, pointerY, 70);
        pGlow.addColorStop(0, 'rgba(0, 240, 255, 0.32)');
        pGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = pGlow;
        ctx.beginPath();
        ctx.arc(pointerX, pointerY, 70, 0, Math.PI * 2);
        ctx.fill();
      }

      // Double-ring shockwave ripples
      for (let r = ripples.length - 1; r >= 0; r--) {
        const rp = ripples[r];
        rp.radius += 4.2;
        rp.alpha *= 0.93;
        if (rp.alpha < 0.02) {
          ripples.splice(r, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(0, 240, 255, ${rp.alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (rp.radius > 14) {
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, rp.radius * 0.65, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(16, 185, 129, ${rp.alpha * 0.8})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    }

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointerdown', (e) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerActive = true;
      ripples.push({ x: e.clientX, y: e.clientY, radius: 6, alpha: 0.75 });
    }, { passive: true });
    window.addEventListener('pointermove', (e) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      pointerActive = true;
    }, { passive: true });
    window.addEventListener('pointerup', () => { pointerActive = false; }, { passive: true });
    window.addEventListener('scroll', () => { scrollOffset = window.scrollY || 0; }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !rafId) rafId = requestAnimationFrame(draw);
    });

    resize();
    rafId = requestAnimationFrame(draw);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js').catch(() => {});
      });
    }
  }

  function init() {
    bindEvents();
    registerServiceWorker();
    initInteractiveBackground();
    updateBgFxState();
    switchTab('train');
    if (getActiveData().activeWorkout) showActiveWorkoutOverlay();
  }

  init();
})();
