(function () {
  'use strict';

  const DEFAULTS = window.KRONOS_DEFAULTS;
  const authScreen = document.getElementById('authScreen');
  const appRoot = document.getElementById('app');
  if (authScreen) authScreen.classList.remove('hidden');
  if (appRoot) appRoot.classList.add('hidden');
  const clientPromise = loadSupabaseClient();
  const state = {
    client: null,
    user: null,
    profile: null,
    measurements: null,
    routines: [],
    logs: [],
    exercises: DEFAULTS && DEFAULTS.INITIAL_EXERCISES ? DEFAULTS.INITIAL_EXERCISES : [],
    activeTab: 'home',
    selectedInjuries: new Set(),
    selectedDisciplines: new Set(),
    routineDraft: null,
    workoutStartedAt: null
  };

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`No se pudo cargar ${src}`));
      document.head.appendChild(script);
    });
  }

  async function loadSupabaseClient() {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');
    }
    if (!window.kronosSupabase) {
      await loadScript('./supabase-config.js');
    }
    if (!window.kronosSupabase) throw new Error('No se pudo inicializar el cliente de Supabase.');
    return window.kronosSupabase;
  }

  function showToast(message, variant) {
    const container = $('#toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast${variant === 'success' ? ' toast--success' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    window.setTimeout(() => toast.remove(), 3600);
  }

  function showAuthFeedback(message, isError) {
    const feedback = $('#authFeedback');
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.remove('hidden');
    feedback.classList.toggle('is-error', Boolean(isError));
  }

  function clearAuthFeedback() {
    const feedback = $('#authFeedback');
    if (feedback) {
      feedback.textContent = '';
      feedback.classList.add('hidden');
      feedback.classList.remove('is-error');
    }
  }

  function errorMessage(error) {
    return error && error.message ? error.message : 'Ha ocurrido un error inesperado.';
  }

  function readOptionalNumber(selector) {
    const rawValue = $(selector).value.trim();
    if (!rawValue) return null;
    const value = Number(rawValue);
    return Number.isFinite(value) ? value : null;
  }

  function setAuthMode(mode) {
    const login = mode === 'login';
    $('#loginForm').classList.toggle('hidden', !login);
    $('#registerForm').classList.toggle('hidden', login);
    $('#authTabLogin').classList.toggle('active', login);
    $('#authTabRegister').classList.toggle('active', !login);
    $('#authTabLogin').setAttribute('aria-selected', String(login));
    $('#authTabRegister').setAttribute('aria-selected', String(!login));
    clearAuthFeedback();
  }

  function showSignedOut(message, isError) {
    state.user = null;
    state.profile = null;
    state.measurements = null;
    state.routines = [];
    state.logs = [];
    state.activeTab = 'home';
    state.selectedInjuries.clear();
    state.selectedDisciplines.clear();
    state.routineDraft = null;
    state.workoutStartedAt = null;
    if (appRoot) appRoot.classList.add('hidden');
    if (authScreen) authScreen.classList.remove('hidden');
    ['#loginForm', '#registerForm'].forEach((selector) => {
      const form = $(selector);
      if (form) form.reset();
    });
    $$('#regInjuriesChips [data-injury]').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.injury === 'Ninguna');
    });
    $$('#regDisciplineChips [data-disc]').forEach((chip) => chip.classList.remove('active'));
    $$('.coach-preset-btn').forEach((button) => {
      button.classList.toggle('active', button.dataset.coach === $('#regCoachName').value);
    });
    setAuthMode('login');
    if (message) showAuthFeedback(message, isError);
  }

  function readRegistration() {
    const chips = $$('#regInjuriesChips [data-injury].active')
      .map((chip) => chip.dataset.injury)
      .filter((injury) => injury !== 'Ninguna');
    const extraInjury = $('#regInjuriesNote').value.trim();
    if (extraInjury) chips.push(extraInjury.slice(0, 120));

    return {
      username: $('#regUsername').value.trim(),
      age: readOptionalNumber('#regAge'),
      weight_kg: readOptionalNumber('#regWeight'),
      height_cm: readOptionalNumber('#regHeight'),
      hip_cm: readOptionalNumber('#regHip'),
      waist_cm: readOptionalNumber('#regWaist'),
      chest_cm: readOptionalNumber('#regChest'),
      arm_cm: readOptionalNumber('#regArm'),
      thigh_cm: readOptionalNumber('#regThigh'),
      days_per_week: readOptionalNumber('#regDays'),
      injuries: chips,
      diet_goal: $('#regDietGoal').value,
      discipline: $$('#regDisciplineChips [data-disc].active').map((chip) => chip.dataset.disc),
      coach_name: $('#regCoachName').value.trim(),
      coach_study_frequency: readOptionalNumber('#regCoachFreq')
    };
  }

  function validateRegistration(data) {
    const numericFields = [
      ['Edad', 'regAge', data.age, 14, 99],
      ['Peso', 'regWeight', data.weight_kg, 35, 250],
      ['Altura', 'regHeight', data.height_cm, 120, 235],
      ['Cadera', 'regHip', data.hip_cm, 40, 200],
      ['Cintura', 'regWaist', data.waist_cm, 40, 200],
      ['Pecho', 'regChest', data.chest_cm, 50, 200],
      ['Brazo', 'regArm', data.arm_cm, 15, 80],
      ['Muslo', 'regThigh', data.thigh_cm, 30, 120],
      ['Días objetivo', 'regDays', data.days_per_week, 2, 7]
    ];
    const invalidNumber = numericFields.find(([, , value, min, max]) =>
      value === null || value < min || value > max);
    const invalidCoachFrequency = ![5, 8, 10].includes(data.coach_study_frequency);
    if (!data.username || !data.coach_name || invalidNumber || invalidCoachFrequency) {
      showAuthFeedback(
        invalidNumber
          ? `${invalidNumber[0]}: introduce un valor válido dentro del rango permitido.`
          : invalidCoachFrequency
            ? 'Selecciona una frecuencia de estudio válida para el Coach.'
            : 'Completa tu nombre de usuario y el nombre de tu Coach.',
        true
      );
      const field = invalidNumber
        ? document.getElementById(invalidNumber[1])
        : invalidCoachFrequency
          ? document.getElementById('regCoachFreq')
          : document.getElementById(!data.username ? 'regUsername' : 'regCoachName');
      if (field) field.focus();
      return false;
    }
    return true;
  }

  function profilePayload(user, data) {
    return {
      id: user.id,
      username: data.username,
      age: data.age,
      days_per_week: data.days_per_week,
      injuries: data.injuries,
      diet_goal: data.diet_goal,
      discipline: data.discipline,
      coach_name: data.coach_name,
      coach_study_frequency: data.coach_study_frequency
    };
  }

  function measurementPayload(user, data) {
    return {
      user_id: user.id,
      weight_kg: data.weight_kg,
      height_cm: data.height_cm,
      hip_cm: data.hip_cm,
      waist_cm: data.waist_cm,
      chest_cm: data.chest_cm,
      arm_cm: data.arm_cm,
      thigh_cm: data.thigh_cm,
      measured_at: new Date().toISOString()
    };
  }

  async function saveRegistration(user, data) {
    const profileResult = await state.client.from('profiles')
      .upsert(profilePayload(user, data), { onConflict: 'id' });
    if (profileResult.error) throw profileResult.error;
    const measurementResult = await state.client.from('body_measurements')
      .insert(measurementPayload(user, data));
    if (measurementResult.error) throw measurementResult.error;
  }

  function metadataProfile(user) {
    const metadata = user.user_metadata || {};
    return {
      username: metadata.username || (user.email ? user.email.split('@')[0] : 'Atleta'),
      age: Number(metadata.age) || null,
      weight_kg: Number(metadata.weight_kg) || null,
      height_cm: Number(metadata.height_cm) || null,
      hip_cm: Number(metadata.hip_cm) || null,
      waist_cm: Number(metadata.waist_cm) || null,
      chest_cm: Number(metadata.chest_cm) || null,
      arm_cm: Number(metadata.arm_cm) || null,
      thigh_cm: Number(metadata.thigh_cm) || null,
      days_per_week: Number(metadata.days_per_week) || 4,
      injuries: Array.isArray(metadata.injuries) ? metadata.injuries : [],
      diet_goal: metadata.diet_goal || 'recomp',
      discipline: Array.isArray(metadata.discipline) ? metadata.discipline : [],
      coach_name: metadata.coach_name || 'Coach Vega',
      coach_study_frequency: Number(metadata.coach_study_frequency) || 5
    };
  }

  async function hydrateProfile(user) {
    const result = await state.client.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (result.error) throw result.error;
    let profile = result.data;
    if (!profile) {
      const data = metadataProfile(user);
      const saved = await state.client.from('profiles')
        .upsert(profilePayload(user, data), { onConflict: 'id' })
        .select('*').single();
      if (saved.error) throw saved.error;
      profile = saved.data;
    }
    state.profile = Object.assign(metadataProfile(user), profile);

    const measurementResult = await state.client.from('body_measurements')
      .select('*').eq('user_id', user.id);
    if (measurementResult.error) throw measurementResult.error;
    const rows = measurementResult.data || [];
    rows.sort((a, b) => new Date(b.measured_at || b.created_at || 0) - new Date(a.measured_at || a.created_at || 0));
    if (!rows.length && state.profile.weight_kg) {
      const initialMeasurement = await state.client.from('body_measurements')
        .insert(measurementPayload(user, state.profile)).select('*').single();
      if (initialMeasurement.error) throw initialMeasurement.error;
      rows.push(initialMeasurement.data);
    }
    state.measurements = rows[0] || null;
  }

  function parseRoutine(row) {
    const stored = Array.isArray(row.exercises) ? row.exercises : [];
    const first = stored[0] || {};
    return {
      id: row.id,
      name: row.name || 'Rutina',
      exercises: stored.map((item) => ({
        exerciseId: item.exerciseId || item.exercise_id || item.id,
        name: item.name || '',
        sets: Number(item.sets) || 3,
        reps: Number(item.reps) || 10,
        restSec: Number(item.restSec || item.rest_sec) || 90
      })),
      environment: first.environment || row.environment || 'gym',
      disciplines: first.disciplines || row.disciplines || []
    };
  }

  function routinePayload(routine) {
    const exercises = routine.exercises.map((exercise, index) => {
      const item = {
        exerciseId: exercise.exerciseId,
        name: exercise.name,
        sets: exercise.sets,
        reps: exercise.reps,
        restSec: exercise.restSec
      };
      if (index === 0) {
        item.environment = routine.environment;
        item.disciplines = routine.disciplines;
      }
      return item;
    });
    return { user_id: state.user.id, name: routine.name, exercises };
  }

  async function loadCloudData() {
    const [routinesResult, logsResult] = await Promise.all([
      state.client.from('routines').select('*').eq('user_id', state.user.id),
      state.client.from('workout_logs').select('*').eq('user_id', state.user.id)
    ]);
    if (routinesResult.error) throw routinesResult.error;
    if (logsResult.error) throw logsResult.error;
    state.routines = (routinesResult.data || []).map(parseRoutine);
    state.logs = (logsResult.data || []).sort((a, b) =>
      new Date(b.completed_at || b.finished_at || b.created_at || 0) -
      new Date(a.completed_at || a.finished_at || a.created_at || 0));
  }

  function configureNavigation() {
    const nav = $('.bottom-nav');
    if (!nav) return;
    const buttons = $$('.nav-item', nav);
    const byTab = {};
    buttons.forEach((button) => { byTab[button.dataset.tab] = button; });
    const home = byTab.train;
    const diet = byTab.nutrition;
    const workouts = byTab.history;
    const profile = byTab.profile;
    if (!home || !diet || !workouts || !profile) return;
    home.dataset.tab = 'home';
    home.querySelector('span').textContent = 'Inicio';
    workouts.dataset.tab = 'workouts';
    workouts.querySelector('span').textContent = 'Entrenos';
    [home, workouts, diet, profile].forEach((button) => nav.appendChild(button));
    buttons.filter((button) => button.dataset.tab === 'exercises').forEach((button) => button.remove());
    nav.style.gridTemplateColumns = 'repeat(4, 1fr)';
    const slider = $('#navSlider');
    if (slider) slider.style.width = 'calc((100% - 8px) / 4)';
  }

  function renderTabs(tab) {
    const labels = { home: 'Inicio', workouts: 'Entrenos', nutrition: 'Dieta', profile: 'Perfil' };
    $$('.tab-view').forEach((view) => {
      const visible = view.id === `tab-${tab}`;
      view.classList.toggle('active', visible);
      view.hidden = !visible;
    });
    ['tab-history', 'tab-exercises'].forEach((id) => {
      const view = document.getElementById(id);
      if (view) view.hidden = true;
    });
    $('#headerTitle').textContent = labels[tab] || 'KRONOS LAB';
    $('#activeProfileBadge').textContent = state.profile.username || 'Atleta';
    $$('.nav-item').forEach((button, index) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle('active', active);
      if (active && $('#navSlider')) $('#navSlider').style.transform = `translateX(${index * 100}%)`;
    });
    state.activeTab = tab;
    if (tab === 'home') renderHome();
    if (tab === 'workouts') renderWorkouts();
    if (tab === 'nutrition') renderNutrition();
    if (tab === 'profile') renderProfile();
  }

  function getWeeklyLogs() {
    const now = Date.now();
    return state.logs.filter((log) => {
      const time = new Date(log.completed_at || log.finished_at || log.created_at || 0).getTime();
      return time > now - 7 * 86400000 && time <= now;
    });
  }

  function renderHome() {
    const profile = state.profile;
    const target = Math.max(1, Number(profile.days_per_week) || 4);
    const week = getWeeklyLogs();
    $('#homeWeeklyCount').textContent = `${week.length}/${target}`;
    $('#homeWeeklyRing').style.strokeDashoffset = String(207.35 * (1 - Math.min(1, week.length / target)));
    $('#homeAthleteGreeting').textContent = `Hola, ${profile.username || 'Atleta'}`;
    const days = new Set(state.logs.map((log) => new Date(log.completed_at || log.finished_at || log.created_at || 0).toDateString()));
    let streak = 0;
    const cursor = new Date();
    if (!days.has(cursor.toDateString())) cursor.setDate(cursor.getDate() - 1);
    while (days.has(cursor.toDateString())) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    $('#homeStreakBadge').textContent = `🔥 ${streak} ${streak === 1 ? 'día' : 'días'} de racha`;
    const latestPr = findLatestPr();
    $('#homeLatestPrBadge').textContent = latestPr ? `🏆 PR · ${latestPr.exercise}` : '🏆 Sin PR todavía';
    $('#coachPulseName').textContent = profile.coach_name || 'Coach Vega';
    const mood = localStorage.getItem(`kronos_mood_${state.user.id}_${new Date().toDateString()}`) || 'normal';
    setCoachMood(mood, false);
    const list = $('#homeRoutinesSection');
    if (!state.routines.length) {
      list.innerHTML = `<article class="routine-card"><div class="routine-card__top"><div><h4 class="routine-card__title">Aún no tienes rutinas</h4><div class="routine-card__meta">Crea tu primer plan para empezar.</div></div></div><button class="btn btn-primary btn-block" type="button" data-action="create-routine">+ Crear mi primera rutina</button></article>`;
    } else {
      list.innerHTML = state.routines.slice(0, 3).map((routine) => `
        <article class="routine-card">
          <div class="routine-card__top"><div><h4 class="routine-card__title">${escapeHtml(routine.name)}</h4><div class="routine-card__meta">${routine.exercises.length} ejercicios</div></div></div>
          <button class="btn btn-primary btn-block" type="button" data-action="start-routine" data-id="${escapeHtml(routine.id)}">Empezar</button>
        </article>`).join('');
    }
    $('#homeRoutinesSubtitle').textContent = `${state.routines.length} ${state.routines.length === 1 ? 'rutina guardada' : 'rutinas guardadas'} en la nube`;
  }

  function setCoachMood(mood, persist) {
    const card = $('#coachPulseCard');
    const copy = {
      high: ['Energía a tope', 'Aprovecha el impulso: mantén la técnica y busca progresar con control.', 'pulse-glow-high'],
      normal: ['Buen equilibrio', 'Entrena con intención y ajusta el esfuerzo a tus sensaciones.', 'pulse-glow-normal'],
      low: ['Hoy toca escuchar al cuerpo', 'Baja un punto la intensidad, prioriza la técnica y descansa si lo necesitas.', 'pulse-glow-low']
    }[mood] || null;
    if (!copy) return;
    card.classList.remove('pulse-glow-high', 'pulse-glow-normal', 'pulse-glow-low');
    card.classList.add(copy[2]);
    $('#coachPulseGreeting').textContent = copy[0];
    $('#coachPulseMessage').textContent = copy[1];
    $$('#coachMoodRow [data-mood]').forEach((button) => button.classList.toggle('active', button.dataset.mood === mood));
    if (persist) localStorage.setItem(`kronos_mood_${state.user.id}_${new Date().toDateString()}`, mood);
  }

  function workoutSets(log) {
    const entries = Array.isArray(log.exercises) ? log.exercises : [];
    return entries.flatMap((entry) => Array.isArray(entry.sets)
      ? entry.sets.map((set) => Object.assign({}, set, {
        exercise_id: set.exercise_id || set.exerciseId || entry.exercise_id || entry.exerciseId,
        exercise_name: entry.name || set.exercise_name
      }))
      : [entry]);
  }

  function findLatestPr() {
    const chronological = state.logs.slice().sort((a, b) =>
      new Date(a.completed_at || a.finished_at || a.created_at || 0) -
      new Date(b.completed_at || b.finished_at || b.created_at || 0));
    const bestByExercise = new Map();
    let latest = null;
    chronological.forEach((log) => {
      workoutSets(log).forEach((set) => {
        const exerciseId = set.exercise_id || set.exerciseId;
        const weight = Number(set.weight_kg || set.kg) || 0;
        if (!exerciseId || weight <= 0) return;
        if (weight > (bestByExercise.get(exerciseId) || 0)) {
          latest = { exercise: set.exercise_name || exerciseName(exerciseId), log };
          bestByExercise.set(exerciseId, weight);
        }
      });
    });
    return latest;
  }

  function renderWorkouts() {
    const list = $('#routinesList');
    $('#workoutsRoutinesCount').textContent = `${state.routines.length} ${state.routines.length === 1 ? 'rutina' : 'rutinas'}`;
    if (!state.routines.length) {
      list.innerHTML = `<div class="empty-state"><strong>Tu espacio está limpio</strong>Crea tu primera rutina para guardarla en la nube.</div>`;
    } else {
      list.innerHTML = state.routines.map((routine) => `
        <article class="routine-card">
          <div class="routine-card__top">
            <div><h4 class="routine-card__title">${escapeHtml(routine.name)}</h4><div class="routine-card__meta">${routine.exercises.length} ejercicios · ${escapeHtml(environmentLabel(routine.environment))} · ${escapeHtml(routine.disciplines.join(' + '))}</div></div>
            <div class="routine-card__menu">
              <button class="icon-btn" type="button" data-action="edit-routine" data-id="${escapeHtml(routine.id)}" aria-label="Editar">✏️</button>
              <button class="icon-btn" type="button" data-action="duplicate-routine" data-id="${escapeHtml(routine.id)}" aria-label="Duplicar">📋</button>
              <button class="icon-btn" type="button" data-action="delete-routine" data-id="${escapeHtml(routine.id)}" aria-label="Eliminar">🗑️</button>
            </div>
          </div>
          <ul class="routine-card__exercises">${routine.exercises.slice(0, 5).map((item) => `<li><span>${escapeHtml(exerciseName(item.exerciseId))}</span><span>${item.sets} series</span></li>`).join('')}</ul>
          <button class="btn btn-primary btn-block" type="button" data-action="start-routine" data-id="${escapeHtml(routine.id)}">Empezar</button>
        </article>`).join('');
    }
    $('#workoutLogsCountLabel').textContent = `${state.logs.length} sesiones registradas`;
    $('#workoutLogsList').innerHTML = state.logs.length ? state.logs.map((log) => {
      const date = log.completed_at || log.finished_at || log.created_at;
      return `<article class="routine-card"><div class="routine-card__top"><div><h4 class="routine-card__title">${escapeHtml(log.name || log.routine_name || 'Entrenamiento')}</h4><div class="routine-card__meta">${date ? new Date(date).toLocaleString('es-ES') : 'Sesión'} · ${Number(log.total_sets || log.sets_completed || 0)} series</div></div></div></article>`;
    }).join('') : `<div class="empty-state">Tus entrenamientos completados aparecerán aquí.</div>`;
  }

  function environmentLabel(value) {
    return (DEFAULTS.SPACES[value] || value || 'Gimnasio');
  }

  function exerciseName(id) {
    const exercise = state.exercises.find((item) => item.id === id);
    return exercise ? exercise.name : id || 'Ejercicio';
  }

  function renderNutrition() {
    const section = $('#tab-nutrition');
    const diet = {
      fat_loss: 'Pérdida de grasa',
      muscle_gain: 'Ganancia muscular',
      recomp: 'Recomposición corporal',
      maintenance: 'Mantenimiento / Rendimiento'
    }[state.profile.diet_goal] || 'Objetivo nutricional';
    section.innerHTML = `<div class="glass-card"><span class="eyebrow">Enfoque nutricional</span><h2 class="card-title">${escapeHtml(diet)}</h2><p class="card-desc">Tu objetivo de dieta está vinculado a tu perfil de KRONOS LAB.</p></div>`;
  }

  function renderProfile() {
    const section = $('#tab-profile');
    const profile = state.profile;
    const measurement = state.measurements || {};
    const measures = [
      ['Peso', measurement.weight_kg, 'kg'], ['Altura', measurement.height_cm, 'cm'],
      ['Cadera', measurement.hip_cm, 'cm'], ['Cintura', measurement.waist_cm, 'cm'],
      ['Pecho', measurement.chest_cm, 'cm'], ['Brazo', measurement.arm_cm, 'cm'],
      ['Muslo', measurement.thigh_cm, 'cm']
    ];
    const measureCards = measures.map(([label, value, unit]) => {
      const displayValue = value == null ? '—' : `${escapeHtml(value)} ${unit}`;
      return `<div class="mini-stat"><span class="mini-stat__label">${label}</span><span class="mini-stat__val">${displayValue}</span></div>`;
    }).join('');
    section.innerHTML = `
      <div class="glass-card">
        <div class="profile-hero">
          <div class="profile-avatar">${escapeHtml((profile.username || 'KL').slice(0, 2).toUpperCase())}</div>
          <div class="profile-hero__info">
            <h2>${escapeHtml(profile.username || 'Atleta')}</h2>
            <p>${escapeHtml(state.user.email || '')}</p>
          </div>
        </div>
        <div class="stats-grid">${measureCards}</div>
        <p class="card-desc">Edad: ${escapeHtml(profile.age || '—')} · Objetivo: ${escapeHtml(profile.days_per_week || 4)} días/semana · Coach: ${escapeHtml(profile.coach_name || 'Coach Vega')} (cada ${escapeHtml(profile.coach_study_frequency || 5)} sesiones)</p>
        <button id="signOutBtn" class="btn btn-secondary btn-block" type="button">Cerrar sesión</button>
      </div>`;
    $('#signOutBtn').addEventListener('click', signOut);
  }

  function openModal(title, bodyHtml, footerHtml, onMount) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    $('#modalFooter').innerHTML = footerHtml || '';
    $('#modalFooter').classList.toggle('hidden', !footerHtml);
    $('#modalBackdrop').classList.remove('hidden');
    if (onMount) onMount();
  }

  function closeModal() {
    $('#modalBackdrop').classList.add('hidden');
  }

  function filteredExercises(query, discipline, injuries, applyInjuries) {
    const normalized = query.trim().toLowerCase();
    return state.exercises.filter((exercise) => {
      const matchesDiscipline = !discipline || exercise.discipline === discipline ||
        (discipline === 'Fuerza / Hipertrofia' && exercise.discipline === 'Fuerza');
      const searchable = `${exercise.name} ${exercise.muscle} ${exercise.equipment} ${exercise.discipline}`.toLowerCase();
      return matchesDiscipline && (!normalized || searchable.includes(normalized)) &&
        (applyInjuries === false || !isInjuryRestricted(exercise, injuries));
    });
  }

  function isInjuryRestricted(exercise, injuries) {
    const text = `${exercise.name} ${exercise.muscle}`.toLowerCase();
    return injuries.some((injury) => {
      if (/hombro/i.test(injury)) return /hombro|press militar|elevaci[oó]n lateral/i.test(text);
      if (/espalda baja/i.test(injury)) return /peso muerto|remo con barra|sentadilla/i.test(text);
      if (/rodilla/i.test(injury)) return /sentadilla|zancada|salto|cu[aá]driceps/i.test(text);
      if (/muñeca/i.test(injury)) return /flexi[oó]n|press|golpe|barra/i.test(text);
      return false;
    });
  }

  function openRoutineEditor(routine) {
    const draft = routine ? JSON.parse(JSON.stringify(routine)) : {
      id: null, name: '', exercises: [], environment: 'gym', disciplines: []
    };
    state.routineDraft = draft;
    let mode = 'manual';
    let search = '';
    let disciplineFilter = '';
    let selectedInjuries = Array.isArray(state.profile.injuries) ? state.profile.injuries : [];

    function renderEditor() {
      const selected = new Set(draft.exercises.map((item) => item.exerciseId));
      const recommendations = filteredExercises(search, disciplineFilter, selectedInjuries);
      const catalog = filteredExercises(search, disciplineFilter, [], false);
      const recommendedHtml = recommendations.slice(0, 6).map((exercise) => exerciseRow(exercise, selected)).join('');
      const allHtml = catalog.map((exercise) => exerciseRow(exercise, selected)).join('');
      const disciplines = DEFAULTS.DISCIPLINES.map((discipline) =>
        `<label class="picker-item"><input type="checkbox" data-discipline value="${escapeHtml(discipline)}" ${draft.disciplines.includes(discipline) ? 'checked' : ''}><span>${escapeHtml(discipline)}</span></label>`
      ).join('');
      openModal(routine ? 'Editar rutina' : 'Crear rutina', `
        <div class="form-group"><label class="form-label" for="routineName">Nombre de la rutina</label><input id="routineName" class="input-field" maxlength="60" value="${escapeHtml(draft.name)}" placeholder="Ej. Fuerza + Combate"></div>
        <div class="form-group"><label class="form-label" for="routineEnvironment">Entorno</label><select id="routineEnvironment" class="input-field select-field">${Object.keys(DEFAULTS.SPACES).map((key) => `<option value="${key}" ${draft.environment === key ? 'selected' : ''}>${escapeHtml(DEFAULTS.SPACES[key])}</option>`).join('')}</select></div>
        <div class="form-group"><span class="form-label">Disciplinas (puedes combinar)</span><div class="card-stack">${disciplines}</div></div>
        <div class="chip-select-group"><button class="select-chip ${mode === 'ai' ? 'active' : ''}" type="button" data-builder-mode="ai">Generar con Coach IA</button><button class="select-chip ${mode === 'manual' ? 'active' : ''}" type="button" data-builder-mode="manual">Crear manualmente</button></div>
        <p class="card-desc">${mode === 'ai' ? 'El Coach propone ejercicios compatibles con tu entorno y filtra las restricciones indicadas en tu perfil.' : 'Las recomendaciones aparecen primero; debajo tienes el catálogo completo para elegir.'}</p>
        ${mode === 'ai' ? '<button id="generateRoutineBtn" class="btn btn-secondary btn-block" type="button">Generar propuesta</button>' : ''}
        <div class="form-group"><label class="form-label" for="exerciseSearch">Catálogo de ejercicios</label><input id="exerciseSearch" class="input-field" type="search" value="${escapeHtml(search)}" placeholder="Buscar por ejercicio, grupo o equipo"></div>
        <div class="pills-scroll">${['', ...DEFAULTS.DISCIPLINES].map((item) => `<button class="filter-pill ${disciplineFilter === item ? 'active' : ''}" type="button" data-exercise-discipline="${escapeHtml(item)}">${escapeHtml(item || 'Todas')}</button>`).join('')}</div>
        <h4 class="section-title">Recomendados para ti</h4><div class="card-stack">${recommendedHtml || '<div class="empty-state">No hay ejercicios recomendados con estos filtros.</div>'}</div>
        <details style="margin-top:12px"><summary class="form-label">Catálogo completo (${catalog.length})</summary><div class="card-stack">${allHtml || '<div class="empty-state">No hay resultados.</div>'}</div></details>
        <h4 class="section-title">Seleccionados (${draft.exercises.length})</h4>
        <div class="card-stack">${draft.exercises.map((item) => `<div class="picker-item"><span>${escapeHtml(exerciseName(item.exerciseId))}</span><button class="icon-btn" type="button" data-remove-exercise="${escapeHtml(item.exerciseId)}" aria-label="Quitar">×</button></div>`).join('') || '<div class="empty-state">Añade ejercicios para guardar la rutina.</div>'}
      `, `<button id="cancelRoutineBtn" class="btn btn-secondary" type="button">Cancelar</button><button id="saveRoutineBtn" class="btn btn-primary" type="button">Guardar rutina</button>`, () => {
        $('#routineName').addEventListener('input', (event) => { draft.name = event.target.value; });
        $('#routineEnvironment').addEventListener('change', (event) => { draft.environment = event.target.value; });
        $$('[data-discipline]').forEach((input) => input.addEventListener('change', () => {
          draft.disciplines = $$('[data-discipline]:checked').map((item) => item.value);
        }));
        $$('[data-builder-mode]').forEach((button) => button.addEventListener('click', () => {
          mode = button.dataset.builderMode;
          renderEditor();
        }));
        $$('[data-exercise-discipline]').forEach((button) => button.addEventListener('click', () => {
          disciplineFilter = button.dataset.exerciseDiscipline;
          renderEditor();
        }));
        $('#exerciseSearch').addEventListener('input', (event) => {
          search = event.target.value;
          const position = event.target.selectionStart;
          renderEditor();
          $('#exerciseSearch').focus();
          $('#exerciseSearch').setSelectionRange(position, position);
        });
        $$('#modalBody [data-add-exercise]').forEach((button) => button.addEventListener('click', () => {
          const exercise = state.exercises.find((item) => item.id === button.dataset.addExercise);
          if (exercise && !draft.exercises.some((item) => item.exerciseId === exercise.id)) {
            draft.exercises.push({ exerciseId: exercise.id, name: exercise.name, sets: 3, reps: 10, restSec: 90 });
            renderEditor();
          }
        }));
        $$('#modalBody [data-remove-exercise]').forEach((button) => button.addEventListener('click', () => {
          draft.exercises = draft.exercises.filter((item) => item.exerciseId !== button.dataset.removeExercise);
          renderEditor();
        }));
        const generate = $('#generateRoutineBtn');
        if (generate) generate.addEventListener('click', () => {
          const wantedDisciplines = draft.disciplines.length ? draft.disciplines : DEFAULTS.DISCIPLINES;
          const pool = state.exercises.filter((exercise) =>
            wantedDisciplines.some((discipline) => exercise.discipline === discipline ||
              (discipline === 'Fuerza / Hipertrofia' && exercise.discipline === 'Fuerza')) &&
            (!exercise.spaces || exercise.spaces.includes(draft.environment)) &&
            !isInjuryRestricted(exercise, selectedInjuries));
          const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, 6);
          if (!shuffled.length) {
            showToast('No hay ejercicios compatibles con las lesiones y disciplinas seleccionadas.');
            return;
          }
          draft.exercises = shuffled.map((exercise) => ({
            exerciseId: exercise.id, name: exercise.name,
            sets: exercise.discipline === 'Combate' ? 3 : 4, reps: 10, restSec: 90
          }));
          mode = 'manual';
          renderEditor();
          showToast('Propuesta lista. Revísala antes de guardar.', 'success');
        });
        $('#cancelRoutineBtn').addEventListener('click', closeModal);
        $('#saveRoutineBtn').addEventListener('click', async () => {
          draft.name = draft.name.trim();
          if (!draft.name || !draft.exercises.length) {
            showToast('Añade un nombre y al menos un ejercicio.');
            return;
          }
          const button = $('#saveRoutineBtn');
          button.disabled = true;
          try {
            const payload = routinePayload(draft);
            const result = draft.id
              ? await state.client.from('routines').update(payload).eq('id', draft.id).eq('user_id', state.user.id).select('*').single()
              : await state.client.from('routines').insert(payload).select('*').single();
            if (result.error) throw result.error;
            const saved = parseRoutine(result.data);
            const index = state.routines.findIndex((item) => item.id === saved.id);
            if (index >= 0) state.routines[index] = saved;
            else state.routines.unshift(saved);
            closeModal();
            renderWorkouts();
            renderHome();
            showToast('Rutina guardada en Supabase.', 'success');
          } catch (error) {
            button.disabled = false;
            showToast(`No se pudo guardar la rutina: ${errorMessage(error)}`);
          }
        });
      });
    }
    renderEditor();
  }

  function exerciseRow(exercise, selected) {
    return `<button class="picker-item ${selected.has(exercise.id) ? 'selected' : ''}" type="button" data-add-exercise="${escapeHtml(exercise.id)}"><span>${escapeHtml(exercise.name)}<small style="display:block;color:var(--text-secondary)">${escapeHtml(exercise.discipline)} · ${escapeHtml(exercise.muscle)}</small></span><span>${selected.has(exercise.id) ? '✓' : '+'}</span></button>`;
  }

  function startWorkout(routine) {
    const startedAt = new Date().toISOString();
    state.workoutStartedAt = startedAt;
    const exercises = routine.exercises.map((item, index) => `
      <div class="glass-card" style="padding:12px">
        <strong>${escapeHtml(exerciseName(item.exerciseId))}</strong>
        ${Array.from({ length: item.sets }, (_, setIndex) => `<div class="form-grid-2" style="margin-top:8px"><label class="form-label">Serie ${setIndex + 1}<input class="input-field" type="number" min="0" step="0.5" data-weight="${index}-${setIndex}" placeholder="kg"></label><label class="form-label">Repeticiones<input class="input-field" type="number" min="0" step="1" data-reps="${index}-${setIndex}" value="${item.reps}"></label></div>`).join('')}
      </div>`).join('');
    openModal(`Entrenamiento · ${routine.name}`, `<div class="card-stack">${exercises}</div>`,
      `<button id="cancelWorkoutBtn" class="btn btn-secondary" type="button">Cancelar</button><button id="finishWorkoutBtn" class="btn btn-primary" type="button">Finalizar sesión</button>`, () => {
        $('#cancelWorkoutBtn').addEventListener('click', closeModal);
        $('#finishWorkoutBtn').addEventListener('click', async () => {
          const button = $('#finishWorkoutBtn');
          button.disabled = true;
          const sets = [];
          let totalVolume = 0;
          $$('[data-reps]').forEach((input) => {
            const [exerciseIndex, setIndex] = input.dataset.reps.split('-').map(Number);
            const weight = Number($(`[data-weight="${exerciseIndex}-${setIndex}"]`).value) || 0;
            const reps = Number(input.value) || 0;
            if (reps > 0) {
              sets.push({ exercise_id: routine.exercises[exerciseIndex].exerciseId, set_number: setIndex + 1, weight_kg: weight, reps });
              totalVolume += weight * reps;
            }
          });
          if (!sets.length) {
            button.disabled = false;
            showToast('Registra al menos una serie antes de finalizar.');
            return;
          }
          const completedAt = new Date().toISOString();
          const log = {
            user_id: state.user.id,
            routine_id: routine.id || null,
            name: routine.name,
            started_at: startedAt,
            completed_at: completedAt,
            duration_seconds: Math.max(1, Math.round((Date.parse(completedAt) - Date.parse(startedAt)) / 1000)),
            exercises: sets,
            total_sets: sets.length,
            total_volume: Math.round(totalVolume * 10) / 10
          };
          try {
            const result = await state.client.from('workout_logs').insert(log).select('*').single();
            if (result.error) throw result.error;
            state.logs.unshift(result.data);
            closeModal();
            renderWorkouts();
            renderHome();
            showToast('Sesión guardada en el historial.', 'success');
          } catch (error) {
            button.disabled = false;
            showToast(`No se pudo guardar la sesión: ${errorMessage(error)}`);
          }
        });
      });
  }

  async function duplicateRoutine(routine) {
    const copy = Object.assign({}, routine, { id: null, name: `${routine.name} (Copia)` });
    const result = await state.client.from('routines').insert(routinePayload(copy)).select('*').single();
    if (result.error) throw result.error;
    state.routines.unshift(parseRoutine(result.data));
    renderWorkouts();
    renderHome();
  }

  async function deleteRoutine(routine) {
    if (!window.confirm(`¿Eliminar la rutina "${routine.name}"?`)) return;
    const result = await state.client.from('routines').delete().eq('id', routine.id).eq('user_id', state.user.id);
    if (result.error) throw result.error;
    state.routines = state.routines.filter((item) => item.id !== routine.id);
    renderWorkouts();
    renderHome();
  }

  async function activateSession(session, onboarding, verifiedUser) {
    if (!session || !session.user) {
      showSignedOut();
      throw new Error('No hay una sesión activa de Supabase.');
    }
    let user = verifiedUser;
    if (!user) {
      const userResult = await state.client.auth.getUser();
      if (userResult.error || !userResult.data.user ||
        userResult.data.user.id !== session.user.id) {
        let signOutError = null;
        try {
          const signOutResult = await state.client.auth.signOut();
          signOutError = signOutResult.error;
        } finally {
          showSignedOut();
        }
        if (userResult.error) throw userResult.error;
        if (signOutError) throw signOutError;
        throw new Error('La sesión ya no es válida. Inicia sesión de nuevo.');
      }
      user = userResult.data.user;
    }
    if (user.id !== session.user.id) {
      let signOutError = null;
      try {
        const signOutResult = await state.client.auth.signOut();
        signOutError = signOutResult.error;
      } finally {
        showSignedOut();
      }
      if (signOutError) throw signOutError;
      throw new Error('La sesión ya no es válida. Inicia sesión de nuevo.');
    }

    state.user = user;
    try {
      if (onboarding) await saveRegistration(state.user, onboarding);
      await hydrateProfile(state.user);
      await loadCloudData();
      configureNavigation();
      authScreen.classList.add('hidden');
      appRoot.classList.remove('hidden');
      renderTabs('home');
    } catch (error) {
      showSignedOut();
      throw error;
    }
  }

  async function signOut() {
    const result = await state.client.auth.signOut();
    if (result.error) {
      showToast(`No se pudo cerrar sesión: ${errorMessage(result.error)}`);
      return;
    }
    showSignedOut();
  }

  function bindEvents() {
    ['#loginForm', '#registerForm'].forEach((selector) => {
      $(selector).addEventListener('invalid', () => {
        showAuthFeedback('Revisa los campos marcados e inténtalo de nuevo.', true);
      }, true);
    });
    $('#authTabLogin').addEventListener('click', () => setAuthMode('login'));
    $('#authTabRegister').addEventListener('click', () => setAuthMode('register'));
    $('#regInjuriesChips').addEventListener('click', (event) => {
      const button = event.target.closest('[data-injury]');
      if (!button) return;
      if (button.dataset.injury === 'Ninguna') {
        $$('#regInjuriesChips [data-injury]').forEach((chip) => chip.classList.remove('active'));
        button.classList.add('active');
      } else {
        button.classList.toggle('active');
        const none = $('#regInjuriesChips [data-injury="Ninguna"]');
        if (none) none.classList.remove('active');
      }
    });
    $('#regDisciplineChips').addEventListener('click', (event) => {
      const button = event.target.closest('[data-disc]');
      if (button) button.classList.toggle('active');
    });
    $$('.coach-preset-btn').forEach((button) => button.addEventListener('click', () => {
      $$('.coach-preset-btn').forEach((item) => item.classList.toggle('active', item === button));
      $('#regCoachName').value = button.dataset.coach;
    }));

    $('#loginForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAuthFeedback();
      const button = $('#loginSubmitBtn');
      button.disabled = true;
      try {
        const client = await clientPromise;
        state.client = client;
        const result = await client.auth.signInWithPassword({
          email: $('#loginEmail').value.trim(),
          password: $('#loginPassword').value
        });
        if (result.error) throw result.error;
        if (!result.data.session) throw new Error('El inicio de sesión no devolvió una sesión activa.');
        await activateSession(result.data.session);
      } catch (error) {
        showAuthFeedback(errorMessage(error), true);
      } finally {
        button.disabled = false;
      }
    });

    $('#registerForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      clearAuthFeedback();
      const button = $('#registerSubmitBtn');
      button.disabled = true;
      try {
        const onboarding = readRegistration();
        if (!validateRegistration(onboarding)) return;
        const client = await clientPromise;
        state.client = client;
        const result = await client.auth.signUp({
          email: $('#regEmail').value.trim(),
          password: $('#regPassword').value,
          options: { data: onboarding }
        });
        if (result.error) throw result.error;
        const sessionResult = await client.auth.getSession();
        if (sessionResult.error) throw sessionResult.error;
        const session = sessionResult.data.session;
        if (session && result.data.user && session.user.id === result.data.user.id) {
          await activateSession(session, onboarding);
        } else {
          showAuthFeedback('Cuenta creada. Confirma tu email y después inicia sesión para guardar tu ficha en la nube.', false);
          setAuthMode('login');
          showAuthFeedback('Cuenta creada. Confirma tu email y después inicia sesión para guardar tu ficha en la nube.', false);
        }
      } catch (error) {
        showAuthFeedback(errorMessage(error), true);
      } finally {
        button.disabled = false;
      }
    });

    $('.bottom-nav').addEventListener('click', (event) => {
      const button = event.target.closest('.nav-item');
      if (button && button.dataset.tab) renderTabs(button.dataset.tab);
    });
    $('#coachMoodRow').addEventListener('click', (event) => {
      const button = event.target.closest('[data-mood]');
      if (button) setCoachMood(button.dataset.mood, true);
    });
    $('#homeRoutinesSection').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      if (button.dataset.action === 'create-routine') openRoutineEditor(null);
      if (button.dataset.action === 'start-routine') {
        const routine = state.routines.find((item) => item.id === button.dataset.id);
        if (routine) startWorkout(routine);
      }
    });
    $('#newRoutineBtn').addEventListener('click', () => openRoutineEditor(null));
    $('#routinesList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const routine = state.routines.find((item) => item.id === button.dataset.id);
      if (!routine) return;
      if (button.dataset.action === 'start-routine') startWorkout(routine);
      if (button.dataset.action === 'edit-routine') openRoutineEditor(routine);
      if (button.dataset.action === 'duplicate-routine') duplicateRoutine(routine).catch((error) => showToast(`No se pudo duplicar: ${errorMessage(error)}`));
      if (button.dataset.action === 'delete-routine') deleteRoutine(routine).catch((error) => showToast(`No se pudo eliminar: ${errorMessage(error)}`));
    });
    $('#modalCloseBtn').addEventListener('click', closeModal);
    $('#modalBackdrop').addEventListener('click', (event) => {
      if (event.target === $('#modalBackdrop')) closeModal();
    });
  }

  function initInteractiveBackground() {
    const canvas = document.getElementById('bgParticlesCanvas');
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const particles = Array.from({ length: 42 }, (_, index) => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      vx: (Math.random() - 0.5) * 11,
      vy: (Math.random() - 0.5) * 11,
      radius: 1.1 + Math.random() * 1.4,
      color: index % 2 ? '6, 182, 212' : '16, 185, 129'
    }));
    let width = 0;
    let height = 0;
    let scale = 1;
    let pointerX = -1000;
    let pointerY = -1000;
    let pointerTargetX = pointerX;
    let pointerTargetY = pointerY;
    let lastFrame = 0;
    let animationFrame = 0;

    function resize() {
      scale = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      particles.forEach((particle) => {
        particle.x = Math.min(particle.x, width);
        particle.y = Math.min(particle.y, height);
      });
    }

    function drawWave(timestamp, offset, colorA, colorB) {
      const gradient = context.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, colorA);
      gradient.addColorStop(0.52, colorB);
      gradient.addColorStop(1, colorA);
      const phase = timestamp * 0.00032 + offset;
      const baseline = height * (0.54 + offset * 0.13);
      context.beginPath();
      for (let x = 0; x <= width + 10; x += 10) {
        const y = baseline + Math.sin(x * 0.008 + phase) * 18 + Math.sin(x * 0.0035 - phase * 1.3) * 12;
        if (x === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.strokeStyle = gradient;
      context.lineWidth = 1.2;
      context.globalAlpha = 0.28;
      context.shadowColor = colorB;
      context.shadowBlur = 14;
      context.stroke();
      context.globalAlpha = 1;
      context.shadowBlur = 0;
    }

    function draw(timestamp) {
      animationFrame = 0;
      const delta = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.05) : 0;
      lastFrame = timestamp;
      pointerX += (pointerTargetX - pointerX) * 0.055;
      pointerY += (pointerTargetY - pointerY) * 0.055;
      context.clearRect(0, 0, width, height);

      drawWave(timestamp, 0.2, 'rgba(16, 185, 129, 0.02)', 'rgba(6, 182, 212, 0.38)');
      drawWave(timestamp, 1.45, 'rgba(6, 182, 212, 0.02)', 'rgba(16, 185, 129, 0.28)');

      const reach = 185;
      particles.forEach((particle) => {
        const dx = pointerX - particle.x;
        const dy = pointerY - particle.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < reach && distance > 1) {
          const force = (1 - distance / reach) * 22 * delta;
          particle.vx += (dx / distance) * force;
          particle.vy += (dy / distance) * force;
        }
        particle.vx *= Math.pow(0.992, delta * 60);
        particle.vy *= Math.pow(0.992, delta * 60);
        particle.vx = Math.max(-22, Math.min(22, particle.vx));
        particle.vy = Math.max(-22, Math.min(22, particle.vy));
        particle.x += particle.vx * delta;
        particle.y += particle.vy * delta;
        if (particle.x < -12) particle.x = width + 12;
        if (particle.x > width + 12) particle.x = -12;
        if (particle.y < -12) particle.y = height + 12;
        if (particle.y > height + 12) particle.y = -12;
      });

      for (let first = 0; first < particles.length; first++) {
        const a = particles[first];
        for (let second = first + 1; second < particles.length; second++) {
          const b = particles[second];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance > 132) continue;
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
          context.strokeStyle = `rgba(${a.color}, ${(1 - distance / 132) * 0.23})`;
          context.lineWidth = 0.7;
          context.stroke();
        }
      }

      particles.forEach((particle) => {
        context.beginPath();
        context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        context.fillStyle = `rgba(${particle.color}, 0.84)`;
        context.shadowColor = `rgba(${particle.color}, 0.8)`;
        context.shadowBlur = 12;
        context.fill();
      });
      context.shadowBlur = 0;

      if (!reducedMotion && !document.hidden) animationFrame = window.requestAnimationFrame(draw);
    }

    window.addEventListener('pointermove', (event) => {
      pointerTargetX = event.clientX;
      pointerTargetY = event.clientY;
    }, { passive: true });
    window.addEventListener('pointerleave', () => {
      pointerTargetX = -1000;
      pointerTargetY = -1000;
    }, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !reducedMotion && !animationFrame) {
        lastFrame = 0;
        animationFrame = window.requestAnimationFrame(draw);
      }
    });

    resize();
    animationFrame = window.requestAnimationFrame(draw);
  }

  async function init() {
    try {
      initInteractiveBackground();
      showSignedOut();
      bindEvents();
      configureNavigation();
      setAuthMode('login');
      state.client = await clientPromise;
      state.client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') showSignedOut();
      });
      const result = await state.client.auth.getSession();
      const userResult = await state.client.auth.getUser();
      const session = result.data ? result.data.session : null;
      if (userResult.error || !userResult.data.user) {
        const signOutResult = await state.client.auth.signOut();
        showSignedOut();
        if (signOutResult.error) throw signOutResult.error;
        if (session && userResult.error) {
          showAuthFeedback(`No se pudo validar la sesión: ${errorMessage(userResult.error)}`, true);
        }
        return;
      }
      if (result.error) {
        const signOutResult = await state.client.auth.signOut();
        showSignedOut();
        if (signOutResult.error) throw signOutResult.error;
        showAuthFeedback(`No se pudo recuperar la sesión: ${errorMessage(result.error)}`, true);
        return;
      }
      if (session && session.user.id === userResult.data.user.id) {
        await activateSession(session, null, userResult.data.user);
      } else {
        const signOutResult = await state.client.auth.signOut();
        showSignedOut();
        if (signOutResult.error) throw signOutResult.error;
      }
    } catch (error) {
      showSignedOut();
      showAuthFeedback(`No se pudo conectar con Supabase: ${errorMessage(error)}`, true);
    }
  }

  init();
})();
