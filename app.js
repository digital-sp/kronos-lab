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
    activeTab: 'inicio',
    selectedInjuries: new Set(),
    selectedDisciplines: new Set(),
    routineDraft: null,
    workoutStartedAt: null,
    activeWorkout: null,
    activeWorkoutTimer: null,
    restTimer: null,
    progressRange: 7,
    progressExerciseId: '',
    progressPrFilter: 'all',
    progressStrengthMetric: 'weight'
  };
  let miniCalendarCursor = new Date();
  let selectedCalendarDay = null;
  let mealPlanVariation = 0;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function metricIconSvg(kind) {
    if (kind === 'trophy') {
      return '<svg class="metric-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H3v2a4 4 0 0 0 4 4M17 6h4v2a4 4 0 0 1-4 4"/></svg>';
    }
    return '<svg class="metric-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4.8 14.2h6.7L11 22l8.2-12.2h-6.7L13 2Z"/></svg>';
  }

  const mediaProvider = DEFAULTS && DEFAULTS.EXERCISE_MEDIA_PROVIDER;
  const muscleMapAssetCache = new Map();
  const muscleMapMarkupCache = new Map();
  const muscleMapSvgCache = new Map();
  const BACK_PRIMARY_MUSCLES = new Set(['espalda', 'isquios', 'gluteo', 'gemelos', 'triceps']);
  const MUSCLE_LABELS = {
    pecho: 'Pecho',
    espalda: 'Espalda',
    hombros: 'Hombros',
    biceps: 'Bíceps',
    triceps: 'Tríceps',
    antebrazos: 'Antebrazos',
    core: 'Core',
    cuadriceps: 'Cuádriceps',
    isquios: 'Isquios',
    gluteo: 'Glúteo',
    gemelos: 'Gemelos'
  };

  function exerciseMedia(exercise, frame) {
    if (!mediaProvider) return { url: '', fallbackUrl: '', hasExactSlug: false };
    return mediaProvider.getMedia(exercise, frame);
  }

  function normalizeMuscleKey(value) {
    const key = String(value || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const aliases = {
      pecho: 'pecho',
      espalda: 'espalda',
      hombro: 'hombros',
      hombros: 'hombros',
      biceps: 'biceps',
      triceps: 'triceps',
      antebrazos: 'antebrazos',
      core: 'core',
      cuadriceps: 'cuadriceps',
      isquios: 'isquios',
      gluteo: 'gluteo',
      gemelos: 'gemelos'
    };
    return aliases[key] || 'core';
  }

  function sanitizeSvgIds(svg, prefix) {
    const ids = new Map();
    svg.querySelectorAll('[id]').forEach((element) => {
      const oldId = element.id;
      const newId = `${prefix}-${oldId}`;
      ids.set(oldId, newId);
      element.id = newId;
    });
    svg.querySelectorAll('*').forEach((element) => {
      Array.from(element.attributes).forEach((attribute) => {
        let value = attribute.value;
        ids.forEach((newId, oldId) => {
          value = value.replace(new RegExp(`url\\(#${oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`, 'g'), `url(#${newId})`);
          if (attribute.name === 'href' && value === `#${oldId}`) value = `#${newId}`;
        });
        if (value !== attribute.value) element.setAttribute(attribute.name, value);
      });
    });
  }

  function renderMuscleMap(primary, secondary, compact, viewOverride) {
    const primaryKey = normalizeMuscleKey(primary);
    const secondaryKeys = (Array.isArray(secondary) ? secondary : [])
      .map(normalizeMuscleKey)
      .filter((key, index, keys) => key !== primaryKey && keys.indexOf(key) === index);
    const view = viewOverride || (BACK_PRIMARY_MUSCLES.has(primaryKey) ? 'back' : 'front');
    const className = compact ? 'muscle-map muscle-map--mini' : 'muscle-map';
    const cacheKey = `${view}|${primaryKey}|${secondaryKeys.join(',')}|${compact ? 'mini' : 'full'}`;
    if (muscleMapMarkupCache.has(cacheKey)) return muscleMapMarkupCache.get(cacheKey);
    const markup = `<div class="${className}" data-muscle-map data-view="${view}" data-primary="${primaryKey}" data-secondary="${escapeHtml(secondaryKeys.join(','))}" aria-label="Mapa muscular ${escapeHtml(primaryKey)}"><span class="muscle-map__loading" aria-hidden="true"></span></div>`;
    muscleMapMarkupCache.set(cacheKey, markup);
    return markup;
  }

  async function loadMuscleMapAsset(view) {
    if (muscleMapAssetCache.has(view)) return muscleMapAssetCache.get(view);
    const response = await fetch(`./assets/body-${view}.svg`);
    if (!response.ok) throw new Error(`No se pudo cargar body-${view}.svg`);
    const text = await response.text();
    const documentNode = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (documentNode.querySelector('parsererror')) throw new Error(`SVG inválido body-${view}.svg`);
    muscleMapAssetCache.set(view, documentNode);
    return documentNode;
  }

  async function hydrateMuscleMaps(root) {
    const containers = $$('.muscle-map[data-muscle-map]', root || document);
    await Promise.all(containers.map(async (container) => {
      try {
        const view = container.dataset.view === 'back' ? 'back' : 'front';
        const primary = normalizeMuscleKey(container.dataset.primary);
        const secondary = new Set((container.dataset.secondary || '').split(',').filter(Boolean));
        const cacheKey = `${view}|${primary}|${Array.from(secondary).sort().join(',')}`;
        if (muscleMapSvgCache.has(cacheKey)) {
          const svg = muscleMapSvgCache.get(cacheKey).cloneNode(true);
          sanitizeSvgIds(svg, `muscle-${view}-${Math.random().toString(36).slice(2)}`);
          container.replaceChildren(svg);
          return;
        }
        const source = await loadMuscleMapAsset(view);
        const svg = source.querySelector('svg').cloneNode(true);
        svg.setAttribute('viewBox', '0 0 2048 1024');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        svg.removeAttribute('role');
        svg.removeAttribute('aria-label');
        svg.querySelectorAll('[data-muscle]').forEach((group) => {
          const muscle = normalizeMuscleKey(group.dataset.muscle);
          if (muscle === primary) {
            group.style.fill = '#19c2a6';
            group.style.opacity = '1';
          } else if (secondary.has(muscle)) {
            group.style.fill = '#f59e0b';
            group.style.opacity = '0.55';
          } else {
            group.style.fill = '#232327';
            group.style.opacity = '0.72';
          }
        });
        muscleMapSvgCache.set(cacheKey, svg);
        const renderSvg = svg.cloneNode(true);
        sanitizeSvgIds(renderSvg, `muscle-${view}-${Math.random().toString(36).slice(2)}`);
        container.replaceChildren(renderSvg);
      } catch (error) {
        console.error('[KRONOS muscle-map]', error);
        container.innerHTML = '<span class="muscle-map__fallback">MAPA</span>';
      }
    }));
  }

  function exerciseMediaHtml(exercise, className, frame) {
    const primary = exercise && exercise.primaryMuscle ? exercise.primaryMuscle : 'core';
    const secondary = exercise && exercise.secondaryMuscles ? exercise.secondaryMuscles : [];
    let markup;
    try {
      markup = renderMuscleMap(primary, secondary, true);
    } catch (error) {
      console.error('[KRONOS picker]', error);
      markup = '<div class="muscle-map muscle-map--mini" aria-label="Mapa muscular no disponible"><span class="muscle-map__fallback">MAPA</span></div>';
    }
    window.setTimeout(() => hydrateMuscleMaps(), 0);
    return markup;
  }

  function openExerciseInfo(exercise) {
    if (!exercise) return;
    const primary = normalizeMuscleKey(exercise.primaryMuscle);
    const secondary = (exercise.secondaryMuscles || []).map(normalizeMuscleKey);
    openModal(exercise.name, `
      <div class="muscle-map-modal">
        ${renderMuscleMap(primary, secondary, false, 'front')}
        ${renderMuscleMap(primary, secondary, false, 'back')}
      </div>
      <div class="muscle-map-legend">
        <span><i class="muscle-map-legend__primary"></i><strong>Músculo principal:</strong> ${escapeHtml(MUSCLE_LABELS[primary] || primary)}</span>
        <span><i class="muscle-map-legend__secondary"></i><strong>Secundarios:</strong> ${escapeHtml(secondary.map((key) => MUSCLE_LABELS[key] || key).join(', ') || '—')}</span>
      </div>
      <p class="card-desc"><strong>Grupo:</strong> ${escapeHtml(exercise.muscle)} · <strong>Equipo:</strong> ${escapeHtml(exercise.equipment)}</p>
      <p class="card-desc"><strong>Pasos técnicos:</strong></p>
      <ol>${(exercise.steps || []).map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
    `, '<button id="closeExerciseDetails" class="btn btn-primary btn-block" type="button">Cerrar</button>', () => {
      const close = $('#closeExerciseDetails');
      if (close) close.addEventListener('click', closeModal);
      hydrateMuscleMaps($('#modalBody'));
    });
  }

  function saveDraftSession() {
    if (!state.activeWorkout) return;
    localStorage.setItem('kronos_active_workout', JSON.stringify(state.activeWorkout));
  }

  function restoreDraftSession() {
    try {
      const raw = localStorage.getItem('kronos_active_workout');
      if (!raw) return null;
      const draft = JSON.parse(raw);
      return draft && Array.isArray(draft.exercises) ? draft : null;
    } catch {
      localStorage.removeItem('kronos_active_workout');
      return null;
    }
  }

  function restoreActiveWorkoutDraft() {
    const draft = restoreDraftSession();
    if (!draft) return;
    state.activeWorkout = draft;
    state.workoutStartedAt = draft.startedAt;
    renderActiveWorkout();
    $('#activeWorkoutOverlay').classList.remove('hidden');
    if (!draft.pausedAt) startWorkoutClock();
  }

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
    feedback.classList.toggle('success', !isError);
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
    state.activeTab = 'inicio';
    state.selectedInjuries.clear();
    state.selectedDisciplines.clear();
    state.routineDraft = null;
    state.workoutStartedAt = null;
    state.activeWorkout = null;
    if (state.activeWorkoutTimer) window.clearInterval(state.activeWorkoutTimer);
    state.activeWorkoutTimer = null;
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
        blocks: Number(item.blocks) || null,
        reps: Number(item.reps) || 10,
        restSec: Number(item.restSec || item.rest_sec) || 90,
        note: typeof item.note === 'string' ? item.note : ''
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
        blocks: exercise.blocks || null,
        reps: exercise.reps,
        restSec: exercise.restSec,
        note: typeof exercise.note === 'string' ? exercise.note : ''
      };
      if (index === 0) {
        item.environment = routine.environment;
        item.disciplines = routine.disciplines;
      }
      return item;
    });
    return {
      user_id: state.user.id,
      name: routine.name,
      exercises,
      environment: routine.environment || 'gym',
      disciplines: Array.isArray(routine.disciplines) ? routine.disciplines : []
    };
  }

  async function loadCloudData() {
    const [routinesResult, logsResult] = await Promise.all([
      state.client.from('routines').select('*').eq('user_id', state.user.id),
      state.client.from('workout_logs').select('*').eq('user_id', state.user.id)
    ]);
    if (routinesResult.error) {
      console.error('[KRONOS routine]', routinesResult.error);
      throw routinesResult.error;
    }
    if (logsResult.error) throw logsResult.error;
    state.routines = (routinesResult.data || []).map(parseRoutine);
    state.logs = (logsResult.data || []).sort((a, b) =>
      new Date(b.completed_at || b.finished_at || b.created_at || 0) -
      new Date(a.completed_at || a.finished_at || a.created_at || 0));
    renderProgress();
  }

  function switchTab(tab) {
    const views = {
      inicio: $('#viewInicio'),
      entrenos: $('#viewEntrenos'),
      progreso: $('#viewProgreso'),
      dieta: $('#viewDieta'),
      perfil: $('#viewPerfil')
    };
    const labels = {
      inicio: 'Inicio',
      entrenos: 'Entrenos',
      progreso: 'Progreso',
      dieta: 'Dieta',
      perfil: 'Perfil'
    };
    Object.entries(views).forEach(([key, element]) => {
      if (!element) return;
      const visible = key === tab;
      element.classList.toggle('hidden', !visible);
      element.hidden = !visible;
      element.classList.toggle('active', visible);
    });

    const headerTitle = $('#headerTitle');
    if (headerTitle) headerTitle.textContent = labels[tab] || 'KRONOS LAB';
    const profileBadge = $('#activeProfileBadge');
    if (profileBadge && state.profile) profileBadge.textContent = state.profile.username || 'Atleta';

    const navButtons = $$('.nav-item');
    navButtons.forEach((button, index) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle('active', active);
      if (active) {
        const slider = $('#navSlider');
        if (slider) slider.style.transform = `translateX(${index * 100}%)`;
      }
    });

    state.activeTab = tab;
    window.scrollTo(0, 0);
    if (tab === 'inicio') renderHome();
    if (tab === 'entrenos') renderWorkouts();
    if (tab === 'progreso') renderProgress();
    if (tab === 'dieta') renderNutrition();
    if (tab === 'perfil') renderProfile();
  }

  function progressLogDate(log) {
    const date = new Date(log.completed_at || log.finished_at || log.created_at || 0);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function progressExerciseIds() {
    const ids = new Set();
    state.logs.forEach((log) => workoutSets(log).forEach((set) => {
      const id = set.exercise_id || set.exerciseId;
      if (id) ids.add(id);
    }));
    return Array.from(ids);
  }

  function progressExerciseName(id) {
    const exercise = state.exercises.find((item) => item.id === id);
    if (exercise) return exercise.name;
    const set = state.logs.flatMap(workoutSets).find((entry) =>
      (entry.exercise_id || entry.exerciseId) === id);
    return set && set.exercise_name ? set.exercise_name : 'Ejercicio';
  }

  function progressMetricForExercise(exercise, sets, preference) {
    const mode = exerciseTrackingMode(exercise || {});
    if (mode === 'strength' || mode === 'bodyweight_reps') {
      const candidates = sets.map((set) => {
        const weight = Number(set.weight_kg || set.kg) || 0;
        const reps = Number(set.reps) || 0;
        if (weight <= 0) return null;
        return {
          value: preference === 'epley' && reps > 1
            ? weight * (1 + reps / 30)
            : weight,
          unit: 'kg',
          label: preference === 'epley' && reps > 1 ? '1RM est.' : 'Peso máx.'
        };
      }).filter(Boolean);
      return candidates.length ? candidates.reduce((best, item) => item.value > best.value ? item : best) : null;
    }
    if (mode === 'cardio_distance' || mode === 'walking') {
      const candidates = sets.map((set) => {
        const distance = Number(set.distance) || 0;
        if (distance <= 0) return null;
        const unit = set.unit === 'm' || set.distance_unit === 'm' ? 'm' : 'km';
        return { value: distance, unit, label: unit === 'm' ? 'Distancia máx.' : 'Distancia máx.' };
      }).filter(Boolean);
      if (!candidates.length) return null;
      const unit = candidates[0].unit;
      const matching = candidates.filter((item) => item.unit === unit);
      return matching.reduce((best, item) => item.value > best.value ? item : best);
    }
    if (mode === 'swim') {
      const value = sets.reduce((sum, set) => sum + (Number(set.meters) || 0), 0);
      return value > 0 ? { value, unit: 'm', label: 'Metros totales' } : null;
    }
    if (mode === 'erg') {
      const meters = sets.reduce((sum, set) => sum + (Number(set.meters) || 0), 0);
      if (meters > 0) return { value: meters, unit: 'm', label: 'Metros totales' };
      const calories = sets.reduce((sum, set) => sum + (Number(set.calories) || 0), 0);
      return calories > 0 ? { value: calories, unit: 'kcal', label: 'Kcal totales' } : null;
    }
    if (mode === 'combat') {
      const rounds = sets.filter((set) => set.completed !== false).length;
      return rounds > 0 ? { value: rounds, unit: 'asaltos', label: 'Asaltos completados' } : null;
    }
    if (mode === 'timed_hold') {
      const value = sets.reduce((max, set) => Math.max(max, Number(set.seconds) || 0), 0);
      return value > 0 ? { value, unit: 'seg', label: 'Duración máx.' } : null;
    }
    return null;
  }

  function progressRecords(exerciseId, preference) {
    const exercise = state.exercises.find((item) => item.id === exerciseId);
    if (!exercise) return [];
    const records = state.logs.map((log) => {
      const sets = workoutSets(log).filter((set) =>
        (set.exercise_id || set.exerciseId) === exerciseId);
      const metric = progressMetricForExercise(exercise, sets, preference);
      const date = progressLogDate(log);
      return metric && date ? Object.assign({ date }, metric) : null;
    }).filter(Boolean).sort((a, b) => a.date - b.date);
    if (!records.length) return [];
    const unit = records[0].unit;
    return records.filter((item) => item.unit === unit);
  }

  function progressChartSvg(records) {
    if (!records.length) return '<div class="empty-state">Sin datos reales para este ejercicio.</div>';
    const width = 560;
    const height = 230;
    const pad = { left: 52, right: 20, top: 24, bottom: 42 };
    const values = records.map((item) => item.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || Math.max(1, max * 0.1);
    const chartW = width - pad.left - pad.right;
    const chartH = height - pad.top - pad.bottom;
    const points = records.map((item, index) => ({
      x: pad.left + (records.length === 1 ? chartW / 2 : index * chartW / (records.length - 1)),
      y: pad.top + chartH - ((item.value - min + range * 0.08) / (range * 1.16)) * chartH,
      item
    }));
    const path = points.map((point, index) =>
      `${index ? 'L' : 'M'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
    const area = `${path} L ${points[points.length - 1].x} ${pad.top + chartH} L ${points[0].x} ${pad.top + chartH} Z`;
    const maxIndex = values.indexOf(max);
    const labels = new Set([0, maxIndex, records.length - 1]);
    const grid = [0, 0.5, 1].map((ratio) => {
      const y = pad.top + chartH * ratio;
      const value = max - (max - min) * ratio;
      return `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" class="progress-chart__grid"/>
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" class="progress-chart__axis">${value.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</text>`;
    }).join('');
    const circles = points.map((point, index) => `
      <circle cx="${point.x}" cy="${point.y}" r="5" class="progress-chart__point">
        <title>${point.item.date.toLocaleDateString('es-ES')} · ${point.item.value.toLocaleString('es-ES', { maximumFractionDigits: 1 })} ${escapeHtml(point.item.unit)}</title>
      </circle>
      ${labels.has(index) ? `<text x="${point.x}" y="${point.y - 10}" text-anchor="middle" class="progress-chart__label">${point.item.value.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</text>` : ''}`
    ).join('');
    return `<svg class="progress-chart__svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolución de ${escapeHtml(records[0].label)}">
      <defs><linearGradient id="progressChartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#19c2a6" stop-opacity=".22"/><stop offset="1" stop-color="#19c2a6" stop-opacity="0"/></linearGradient></defs>
      ${grid}<path d="${area}" fill="url(#progressChartFill)"/><path d="${path}" class="progress-chart__line"/>
      ${circles}<text x="${pad.left}" y="${height - 12}" class="progress-chart__axis">${records[0].date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</text>
      <text x="${width - pad.right}" y="${height - 12}" text-anchor="end" class="progress-chart__axis">${records[records.length - 1].date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</text>
    </svg>`;
  }

  function renderProgressChart() {
    const chart = $('#progressExerciseChart');
    const select = $('#progressExerciseSelect');
    if (!chart || !select) return;
    const ids = progressExerciseIds();
    select.innerHTML = ids.length
      ? ids.map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(progressExerciseName(id))}</option>`).join('')
      : '<option value="">Sin ejercicios registrados</option>';
    if (!ids.length) {
      chart.innerHTML = '<div class="empty-state"><strong>Completa tu primer entreno</strong>La evolución aparecerá con tus registros reales.</div>';
      return;
    }
    if (!ids.includes(state.progressExerciseId)) state.progressExerciseId = ids[0];
    select.value = state.progressExerciseId;
    const exercise = state.exercises.find((item) => item.id === state.progressExerciseId);
    const preference = state.progressStrengthMetric === 'epley' ? 'epley' : 'weight';
    const records = progressRecords(state.progressExerciseId, preference);
    if (!records.length) {
      chart.innerHTML = '<div class="empty-state">Este ejercicio aún no tiene una marca utilizable.</div>';
      return;
    }
    const mode = exerciseTrackingMode(exercise || {});
    const toggle = (mode === 'strength' || mode === 'bodyweight_reps')
      ? `<div class="progress-chart__toggle"><button type="button" class="seg-btn ${preference === 'weight' ? 'active' : ''}" data-progress-strength="weight">Peso máx.</button><button type="button" class="seg-btn ${preference === 'epley' ? 'active' : ''}" data-progress-strength="epley">1RM est.</button></div>`
      : '';
    chart.innerHTML = `${toggle}<div class="progress-chart__meta"><strong>${escapeHtml(records[records.length - 1].label)}</strong><span>${escapeHtml(records[records.length - 1].unit)}</span></div>${progressChartSvg(records)}`;
  }

  function progressMuscleFrequency(days) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - (days - 1));
    const frequency = new Map();
    state.logs.forEach((log) => {
      const date = progressLogDate(log);
      if (!date || date < start || date > new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)) return;
      const exerciseIds = new Set(workoutSets(log).map((set) => set.exercise_id || set.exerciseId).filter(Boolean));
      exerciseIds.forEach((id) => {
        const exercise = state.exercises.find((item) => item.id === id);
        if (!exercise) return;
        const primary = normalizeMuscleKey(exercise.primaryMuscle);
        const secondary = (exercise.secondaryMuscles || []).map(normalizeMuscleKey);
        frequency.set(primary, (frequency.get(primary) || 0) + 1);
        secondary.forEach((key) => frequency.set(key, (frequency.get(key) || 0) + 0.5));
      });
    });
    return frequency;
  }

  async function hydrateProgressMuscleMaps(frequency) {
    const containers = $$('.muscle-map[data-muscle-map]', $('#progressMuscleMaps'));
    await Promise.all(containers.map(async (container) => {
      try {
        const view = container.dataset.view === 'back' ? 'back' : 'front';
        const source = await loadMuscleMapAsset(view);
        const svg = source.querySelector('svg').cloneNode(true);
        sanitizeSvgIds(svg, `progress-${view}-${Math.random().toString(36).slice(2)}`);
        svg.setAttribute('viewBox', '0 0 2048 1024');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        svg.querySelectorAll('[data-muscle]').forEach((group) => {
          const value = frequency.get(normalizeMuscleKey(group.dataset.muscle)) || 0;
          group.style.fill = value > 0 ? '#19c2a6' : '#232327';
          group.style.opacity = value <= 0 ? '0.72' : value <= 1 ? '0.55' : value <= 3 ? '0.78' : '1';
        });
        container.replaceChildren(svg);
      } catch (error) {
        console.error('[KRONOS progress-map]', error);
        container.innerHTML = '<span class="muscle-map__fallback">MAPA</span>';
      }
    }));
  }

  function renderProgressMuscleMap() {
    const container = $('#progressMuscleMaps');
    if (!container) return;
    const frequency = progressMuscleFrequency(state.progressRange);
    container.innerHTML = `${renderMuscleMap('core', [], false, 'front')}${renderMuscleMap('core', [], false, 'back')}`;
    hydrateProgressMuscleMaps(frequency);
    const least = frequency.size ? Object.keys(MUSCLE_LABELS)
      .map((key) => ({ key, value: frequency.get(key) || 0 }))
      .sort((a, b) => a.value - b.value)
      .slice(0, 3) : [];
    $('#progressLeastWorked').innerHTML = least.length
      ? `<span>Menos trabajados</span>${least.map((item) =>
        `<strong>${escapeHtml(MUSCLE_LABELS[item.key])} · ${item.value.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</strong>`).join('')}`
      : '';
  }

  function renderProgressConsistency() {
    const container = $('#progressConsistency');
    if (!container) return;
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const weeks = [];
    for (let offset = 3; offset >= 0; offset--) {
      const start = new Date(monday);
      start.setDate(start.getDate() - offset * 7);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const count = state.logs.filter((log) => {
        const date = progressLogDate(log);
        return date && date >= start && date < end;
      }).length;
      weeks.push({ start, count });
    }
    const max = Math.max(1, ...weeks.map((item) => item.count));
    container.innerHTML = weeks.map((item, index) => `
      <div class="progress-consistency__week">
        <span>${item.start.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span>
        <div class="progress-consistency__track"><i style="height:${Math.max(item.count ? 18 : 5, item.count / max * 100)}%"></i></div>
        <strong>${item.count}</strong>
        <small>${index === 3 ? 'Actual' : `${index + 1}ª anterior`}</small>
      </div>`).join('');
  }

  function progressPrs() {
    return progressExerciseIds().map((id) => {
      const exercise = state.exercises.find((item) => item.id === id);
      const records = progressRecords(id, 'weight');
      if (!records.length) return null;
      const best = records.reduce((current, item) => item.value > current.value ? item : current);
      return {
        id,
        exercise,
        name: progressExerciseName(id),
        value: best.value,
        unit: best.unit,
        label: best.label,
        date: best.date,
        category: ['strength', 'bodyweight_reps'].includes(exerciseTrackingMode(exercise || {})) ? 'strength' : 'other'
      };
    }).filter(Boolean).sort((a, b) => b.date - a.date);
  }

  function renderProgressPrs() {
    const list = $('#progressPrList');
    const filter = $('#progressPrFilter');
    if (!list || !filter) return;
    const prs = progressPrs();
    filter.classList.toggle('hidden', prs.length <= 6);
    const visible = state.progressPrFilter === 'all'
      ? prs
      : prs.filter((item) => item.category === state.progressPrFilter);
    list.innerHTML = visible.length ? visible.map((item) => `
      <article class="progress-pr">
        <span class="progress-pr__icon">${metricIconSvg('trophy')}</span>
        <div><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.label)} · ${item.date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span></div>
        <b>${item.value.toLocaleString('es-ES', { maximumFractionDigits: 1 })} ${escapeHtml(item.unit)}</b>
      </article>`).join('') : '<div class="empty-state">Aún no hay récords reales.</div>';
  }

  function renderProgress() {
    if (!$('#viewProgreso')) return;
    renderProgressMuscleMap();
    renderProgressChart();
    renderProgressConsistency();
    renderProgressPrs();
  }

  function getWeeklyLogs() {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = start.getDay();
    start.setDate(start.getDate() - ((day + 6) % 7));
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return state.logs.filter((log) => {
      const date = new Date(log.completed_at || log.finished_at || log.created_at || 0);
      return !Number.isNaN(date.getTime()) && date >= start && date < end;
    });
  }

  function formatWeeklyVolume(value) {
    const volume = Number(value) || 0;
    if (volume > 10000) return `${(volume / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} t`;
    return `${volume.toLocaleString('es-ES', { maximumFractionDigits: 1 })} kg`;
  }

  function formatWeeklyDuration(seconds) {
    const minutes = Math.round((Number(seconds) || 0) / 60);
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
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
    $('#homeStreakBadge').innerHTML = `${metricIconSvg('streak')}<span>${streak} ${streak === 1 ? 'día' : 'días'} de racha</span>`;
    const latestPr = findLatestPr();
    $('#homeLatestPrBadge').innerHTML = `${metricIconSvg('trophy')}<span>${latestPr ? `PR · ${escapeHtml(latestPr.exercise)}` : 'Sin PR todavía'}</span>`;
    const weeklyVolume = week.reduce((sum, log) => sum + calculateLogVolume(log), 0);
    const weeklySeconds = week.reduce((sum, log) => sum + (Number(log.duration_seconds) || 0), 0);
    $('#homeWeeklyVolume').textContent = formatWeeklyVolume(weeklyVolume);
    $('#homeWeeklyTime').textContent = formatWeeklyDuration(weeklySeconds);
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
    renderMiniCalendar();
  }

  function localDateKey(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function renderMiniCalendar() {
    const grid = $('#calendarDaysGrid');
    const label = $('#calendarMonthLabel');
    const count = $('#calendarMonthCount');
    const details = $('#calendarDayDetails');
    if (!grid || !label || !count || !details) return;

    const year = miniCalendarCursor.getFullYear();
    const month = miniCalendarCursor.getMonth();
    const todayKey = localDateKey(new Date());
    const sessionsByDay = new Map();
    state.logs.forEach((log) => {
      const dateValue = log.completed_at || log.finished_at || log.created_at;
      const key = localDateKey(dateValue);
      if (!key) return;
      const sessions = sessionsByDay.get(key) || [];
      sessions.push(log);
      sessionsByDay.set(key, sessions);
    });

    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const mondayOffset = (firstDay.getDay() + 6) % 7;
    const cells = [];
    for (let index = 0; index < mondayOffset; index++) {
      cells.push('<span class="calendar-day" aria-hidden="true"></span>');
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const trained = sessionsByDay.has(key);
      const classes = ['calendar-day'];
      if (trained) classes.push('is-trained');
      if (key === todayKey) classes.push('is-today');
      cells.push(`<button class="${classes.join(' ')}" type="button" ${trained ? `data-calendar-day="${key}"` : 'disabled'} aria-label="${day}${trained ? ', día entrenado' : ''}">${day}</button>`);
    }

    label.textContent = miniCalendarCursor.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    const trainedDays = Array.from(sessionsByDay.keys()).filter((key) =>
      key.startsWith(`${year}-${String(month + 1).padStart(2, '0')}-`)).length;
    count.textContent = `${trainedDays} ${trainedDays === 1 ? 'día entrenado' : 'días entrenados'} este mes`;
    grid.innerHTML = cells.join('');

    const selectedSessions = selectedCalendarDay ? sessionsByDay.get(selectedCalendarDay) : null;
    details.innerHTML = selectedSessions && selectedSessions.length
      ? selectedSessions.map((log) => {
        const duration = Number(log.duration_seconds) || 0;
        const durationLabel = duration >= 3600
          ? `${Math.floor(duration / 3600)}h ${Math.floor((duration % 3600) / 60)}m`
          : `${Math.floor(duration / 60)}m`;
        return `<article class="calendar-session-card"><strong>${escapeHtml(log.name || log.routine_name || 'Entrenamiento')}</strong><span>${durationLabel} · ${sessionMetricLabel(log)}</span></article>`;
      }).join('')
      : '';

    const prev = $('#calendarPrevBtn');
    const next = $('#calendarNextBtn');
    if (prev) prev.onclick = () => {
      miniCalendarCursor = new Date(year, month - 1, 1);
      selectedCalendarDay = null;
      renderMiniCalendar();
    };
    if (next) next.onclick = () => {
      miniCalendarCursor = new Date(year, month + 1, 1);
      selectedCalendarDay = null;
      renderMiniCalendar();
    };
    grid.onclick = (event) => {
      const button = event.target.closest('[data-calendar-day]');
      if (!button) return;
      selectedCalendarDay = button.dataset.calendarDay;
      renderMiniCalendar();
    };
  }

  function renderHomeCompletedSessions() {
    const container = $('#homeCompletedSessions');
    if (!container) return;
    if (!state.logs.length) {
      container.innerHTML = '<div class="empty-state">Completa tu primer entrenamiento para ver el resumen aquí.</div>';
      return;
    }
    container.innerHTML = state.logs.slice(0, 4).map((log, logIndex) => {
      const grouped = new Map();
      workoutSets(log).forEach((set) => {
        const id = set.exercise_id || set.exerciseId;
        if (!id) return;
        const exercise = state.exercises.find((item) => item.id === id);
        const current = grouped.get(id) || { exercise, sets: 0 };
        current.sets += 1;
        grouped.set(id, current);
      });
      const entries = Array.from(grouped.values());
      const visible = entries.slice(0, 3);
      const extra = entries.length - visible.length;
      const duration = Number(log.duration_seconds) || 0;
      const durationLabel = duration >= 3600
        ? `${Math.floor(duration / 3600)}h ${Math.floor((duration % 3600) / 60)}m`
        : `${Math.floor(duration / 60)}m`;
      return `<article class="session-summary-card">
        <div class="session-summary-card__head">
          <div><h4>${escapeHtml(log.name || log.routine_name || 'Entrenamiento')}</h4><span>${durationLabel} · ${sessionMetricLabel(log)}</span></div>
          <span class="badge badge-emerald">${logCountLabel(log)}</span>
        </div>
        <div class="session-summary-card__exercises">${visible.map(({ exercise, sets }) =>
          `<div class="session-exercise-chip">${exerciseMediaHtml(exercise || { name: 'Ejercicio', muscle: 'Full Body' }, 'exercise-media exercise-media--small')}<span>${sets} ${exerciseCountUnit(exercise)} · ${escapeHtml(exercise ? exercise.name : 'Ejercicio')}</span></div>`
        ).join('')}</div>
        ${extra > 0 ? `<button class="btn-link" type="button" data-expand-session="${logIndex}">Ver ${extra} ejercicios más</button><div class="session-summary-card__extra hidden">${entries.slice(3).map(({ exercise, sets }) =>
          `<div class="session-exercise-chip">${exerciseMediaHtml(exercise || { name: 'Ejercicio', muscle: 'Full Body' }, 'exercise-media exercise-media--small')}<span>${sets} ${exerciseCountUnit(exercise)} · ${escapeHtml(exercise ? exercise.name : 'Ejercicio')}</span></div>`
        ).join('')}</div>` : ''}
      </article>`;
    }).join('');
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

  function calculateLogVolume(log) {
    return workoutSets(log).reduce((sum, set) => {
      const exerciseId = set.exercise_id || set.exerciseId;
      const exercise = state.exercises.find((entry) => entry.id === exerciseId)
        || (set.exercise_name ? { name: set.exercise_name } : null);
      if (!exercise) return sum;
      const mode = set.tracking_mode || exerciseTrackingMode(exercise);
      const weight = Number(set.weight_kg || set.kg) || 0;
      const reps = Number(set.reps) || 0;
      if (mode === 'strength') return sum + weight * reps;
      if (mode === 'bodyweight_reps' && weight > 0) return sum + weight * reps;
      return sum;
    }, 0);
  }

  function exerciseCountUnit(exercise) {
    const mode = exerciseTrackingMode(exercise || {});
    if (mode === 'combat') return 'asaltos';
    if (['cardio_distance', 'walking', 'swim', 'erg'].includes(mode)) return 'bloques';
    return 'series';
  }

  function sessionMetricLabel(log) {
    const sets = workoutSets(log);
    const modes = sets.map((set) => {
      const exercise = state.exercises.find((entry) =>
        entry.id === (set.exercise_id || set.exerciseId))
        || (set.exercise_name ? { name: set.exercise_name } : null);
      return exercise ? exerciseTrackingMode(exercise) : null;
    });
    const hasLoad = modes.some((mode) => mode === 'strength'
      || (mode === 'bodyweight_reps' && sets.some((set) => Number(set.weight_kg || set.kg) > 0)));
    if (hasLoad) return `${Math.round(calculateLogVolume(log) * 10) / 10} kg volumen`;
    if (modes.length && modes.every((mode) => mode === 'combat')) {
      return `${sets.length} asaltos`;
    }
    if (modes.length && modes.every((mode) => mode === 'bodyweight_reps')) {
      const reps = sets.reduce((sum, set) => sum + (Number(set.reps) || 0), 0);
      return `${reps} reps`;
    }
    if (modes.length && modes.every((mode) => mode === 'timed_hold')) {
      const seconds = sets.reduce((sum, set) => sum + (Number(set.seconds) || 0), 0);
      return `${seconds} seg`;
    }
    const meters = sets.reduce((sum, set) => {
      const exercise = state.exercises.find((entry) =>
        entry.id === (set.exercise_id || set.exerciseId))
        || (set.exercise_name ? { name: set.exercise_name } : null);
      const mode = exercise ? exerciseTrackingMode(exercise) : null;
      if (mode === 'swim' || mode === 'erg') return sum + (Number(set.meters) || 0);
      if (mode === 'cardio_distance' && set.unit === 'm') return sum + (Number(set.distance) || 0);
      return sum;
    }, 0);
    const kilometers = sets.reduce((sum, set) => {
      const exercise = state.exercises.find((entry) =>
        entry.id === (set.exercise_id || set.exerciseId))
        || (set.exercise_name ? { name: set.exercise_name } : null);
      const mode = exercise ? exerciseTrackingMode(exercise) : null;
      if (mode === 'walking') return sum + (Number(set.distance) || 0);
      if (mode === 'cardio_distance' && set.unit !== 'm') return sum + (Number(set.distance) || 0);
      return sum;
    }, 0);
    if (meters > 0) return `${meters.toLocaleString('es-ES', { maximumFractionDigits: 0 })} m`;
    if (kilometers > 0) return `${Math.round(kilometers * 10) / 10} km`;
    return `${sets.length} bloques`;
  }

  function logCountLabel(log) {
    const sets = workoutSets(log);
    const modes = sets.map((set) => {
      const exercise = state.exercises.find((entry) =>
        entry.id === (set.exercise_id || set.exerciseId))
        || (set.exercise_name ? { name: set.exercise_name } : null);
      return exercise ? exerciseTrackingMode(exercise) : null;
    });
    if (modes.length && modes.every((mode) => mode === 'combat')) return `${sets.length} asaltos`;
    if (modes.length && modes.every((mode) =>
      ['cardio_distance', 'walking', 'swim', 'erg'].includes(mode))) return `${sets.length} bloques`;
    return `${sets.length} series`;
  }

  function routineItemCountLabel(item) {
    const exercise = state.exercises.find((entry) => entry.id === item.exerciseId);
    const count = workoutBlockCount(item, exercise);
    return `${count} ${exerciseCountUnit(exercise)}`;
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
        const exercise = state.exercises.find((entry) => entry.id === exerciseId)
          || (set.exercise_name ? { name: set.exercise_name } : null);
        if (!exercise) return;
        const mode = set.tracking_mode || exerciseTrackingMode(exercise || {});
        const weight = Number(set.weight_kg || set.kg) || 0;
        if (!exerciseId || weight <= 0 || (mode !== 'strength' && mode !== 'bodyweight_reps')) return;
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
          <ul class="routine-card__exercises">${routine.exercises.slice(0, 5).map((item) => `<li><span>${escapeHtml(exerciseName(item.exerciseId))}</span><span>${routineItemCountLabel(item)}</span></li>`).join('')}</ul>
          <button class="btn btn-primary btn-block" type="button" data-action="start-routine" data-id="${escapeHtml(routine.id)}">Empezar</button>
        </article>`).join('');
    }
    $('#workoutLogsCountLabel').textContent = `${state.logs.length} sesiones registradas`;
    $('#workoutLogsList').innerHTML = state.logs.length ? state.logs.map((log) => {
      const date = log.completed_at || log.finished_at || log.created_at;
      return `<article class="routine-card"><div class="routine-card__top"><div><h4 class="routine-card__title">${escapeHtml(log.name || log.routine_name || 'Entrenamiento')}</h4><div class="routine-card__meta">${date ? new Date(date).toLocaleString('es-ES') : 'Sesión'} · ${logCountLabel(log)}</div></div>${log.id ? `<button class="icon-btn" type="button" data-action="delete-log" data-id="${escapeHtml(log.id)}" aria-label="Eliminar registro">🗑️</button>` : ''}</div></article>`;
    }).join('') : `<div class="empty-state">Tus entrenamientos completados aparecerán aquí.</div>`;
  }

  function environmentLabel(value) {
    return (DEFAULTS.SPACES[value] || value || 'Gimnasio');
  }

  function exerciseName(id) {
    const exercise = state.exercises.find((item) => item.id === id);
    return exercise ? exercise.name : id || 'Ejercicio';
  }

  function generateDailyMealPlan(profile, macroTargets, preference) {
    const targets = {
      calories: Math.max(1400, Number(macroTargets && macroTargets.calories) || 2000),
      protein: Math.max(1, Number(macroTargets && macroTargets.protein) || 120),
      carbs: Math.max(1, Number(macroTargets && macroTargets.carbs) || 220),
      fat: Math.max(1, Number(macroTargets && macroTargets.fat) || 70)
    };
    const variants = {
      'Estándar': [
        ['Avena con yogur griego, plátano y nueces', 'Pechuga a la plancha, arroz integral y verduras', 'Yogur griego, avena y fruta', 'Salmón, patata cocida y ensalada'],
        ['Tostadas integrales con huevo y kiwi', 'Lentejas con pollo y ensalada', 'Requesón, avena y manzana', 'Ternera magra, quinoa y verduras']
      ],
      'Rápido / tupper': [
        ['Overnight oats con yogur y frutos rojos', 'Tupper de pollo, arroz y verduras', 'Batido de leche, avena y plátano', 'Tupper de salmón, patata y ensalada'],
        ['Yogur con avena y fruta', 'Tupper de pavo, pasta integral y verduras', 'Queso fresco, pan integral y fruta', 'Tupper de merluza, arroz y brócoli']
      ],
      'Más proteína': [
        ['Tortilla de 3 huevos + claras, avena y fruta', 'Pechuga, arroz y verduras', 'Skyr, avena y nueces', 'Pavo, patata y ensalada'],
        ['Huevos revueltos con claras y tostadas', 'Ternera magra, quinoa y verduras', 'Batido de leche, whey y avena', 'Merluza, arroz y espárragos']
      ]
    };
    const selectedPreference = variants[preference] ? preference : 'Estándar';
    const option = variants[selectedPreference][mealPlanVariation % variants[selectedPreference].length];
    const labels = ['Desayuno', 'Comida', 'Merienda / Pre', 'Cena'];
    const ratios = [0.24, 0.36, 0.17, 0.23];
    const rows = labels.map((label, index) => {
      const isLast = index === labels.length - 1;
      const protein = isLast
        ? targets.protein - Math.round(targets.protein * ratios.slice(0, index).reduce((sum, ratio) => sum + ratio, 0))
        : Math.round(targets.protein * ratios[index]);
      const carbs = isLast
        ? targets.carbs - Math.round(targets.carbs * ratios.slice(0, index).reduce((sum, ratio) => sum + ratio, 0))
        : Math.round(targets.carbs * ratios[index]);
      const fat = isLast
        ? targets.fat - Math.round(targets.fat * ratios.slice(0, index).reduce((sum, ratio) => sum + ratio, 0))
        : Math.round(targets.fat * ratios[index]);
      const calories = protein * 4 + carbs * 4 + fat * 9;
      return { label, proposal: option[index], calories, protein, carbs, fat };
    });
    const calorieTotal = rows.reduce((sum, row) => sum + row.calories, 0);
    if (calorieTotal !== targets.calories) {
      rows[rows.length - 1].calories = Math.max(0, rows[rows.length - 1].calories + targets.calories - calorieTotal);
    }
    return { rows, targets, profile: profile && profile.diet_goal ? profile.diet_goal : 'maintenance' };
  }

  function renderNutrition() {
    const section = $('#viewDieta');
    const dietLabels = {
      fat_loss: 'Pérdida de grasa',
      muscle_gain: 'Ganancia muscular',
      recomp: 'Recomposición corporal',
      maintenance: 'Mantenimiento / Rendimiento'
    };
    const diet = dietLabels[state.profile.diet_goal] || 'Objetivo nutricional';
    const weight = Number(state.measurements && state.measurements.weight_kg) || 75;
    const baseCalories = Math.round(weight * 28);
    const adjustment = state.profile.diet_goal === 'fat_loss' ? -350 : state.profile.diet_goal === 'muscle_gain' ? 300 : 0;
    const calories = Math.max(1400, baseCalories + adjustment);
    const protein = Math.round(weight * (state.profile.diet_goal === 'fat_loss' ? 2 : 1.8));
    const fat = Math.round(weight * 0.8);
    const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
    const macroTargets = { calories, protein, carbs, fat };
    const storageKey = `kronos_nutrition_${state.user.id}_${new Date().toDateString()}`;
    let day = { meals: [], water: 0 };
    try { day = Object.assign(day, JSON.parse(localStorage.getItem(storageKey) || '{}')); } catch { localStorage.removeItem(storageKey); }
    day.meals = Array.isArray(day.meals) ? day.meals : [];
    day.water = Number(day.water) || 0;
    const createMealId = () => {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
      return `meal-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    };
    const mealIds = new Set();
    day.meals = day.meals.map((meal, index) => {
      let id = String(meal && meal.id || '');
      if (!id || mealIds.has(id)) id = `legacy-${index}-${createMealId()}`;
      mealIds.add(id);
      return {
        id,
        name: String(meal && meal.name || ''),
        calories: Number(meal && meal.calories) || 0,
        protein: Number(meal && meal.protein) || 0,
        carbs: Number(meal && meal.carbs) || 0,
        fat: Number(meal && meal.fat) || 0
      };
    });
    const totals = day.meals.reduce((sum, meal) => ({
      calories: sum.calories + meal.calories,
      protein: sum.protein + meal.protein,
      carbs: sum.carbs + meal.carbs,
      fat: sum.fat + meal.fat
    }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
    const progress = (value, target) => Math.min(100, Math.round((target ? value / target : 0) * 100));
    const progressRow = (label, value, target, unit) => `
      <div class="nutrition-progress">
        <div class="adherence-bar-head"><span>${escapeHtml(label)}</span><strong>${value} / ${target}${unit}</strong></div>
        <div class="progress-track"><div class="progress-fill" style="width:${progress(value, target)}%"></div></div>
      </div>`;
    section.innerHTML = `
      <div class="glass-card nutrition-hero">
        <span class="eyebrow">Objetivos diarios calculados</span>
        <h2 class="card-title">${calories} kcal · ${escapeHtml(diet)}</h2>
        <div class="macros-grid">
          <div><strong>${protein} g</strong><span>Proteína</span></div>
          <div><strong>${carbs} g</strong><span>Carbohidratos</span></div>
          <div><strong>${fat} g</strong><span>Grasas</span></div>
        </div>
        <div class="nutrition-progress-list">
          ${progressRow('Calorías', totals.calories, calories, ' kcal')}
          ${progressRow('Proteína', totals.protein, protein, ' g')}
          ${progressRow('Carbohidratos', totals.carbs, carbs, ' g')}
          ${progressRow('Grasas', totals.fat, fat, ' g')}
        </div>
      </div>
      <div class="glass-card">
        <h3 class="card-title">Registro rápido de comidas</h3>
        <div class="form-grid-2">
          <input id="mealNameInput" class="input-field" placeholder="Comida o alimento">
          <input id="mealCaloriesInput" class="input-field" type="number" min="0" placeholder="kcal">
          <input id="mealProteinInput" class="input-field" type="number" min="0" step="0.1" placeholder="Proteína (g)">
          <input id="mealCarbsInput" class="input-field" type="number" min="0" step="0.1" placeholder="Carbohidratos (g)">
          <input id="mealFatInput" class="input-field" type="number" min="0" step="0.1" placeholder="Grasas (g)">
        </div>
        <button id="addMealBtn" class="btn btn-primary btn-block" type="button">Añadir comida</button>
        <div id="mealList" class="card-stack">${day.meals.length ? day.meals.map((meal) =>
          `<div class="meal-row" data-meal-id="${escapeHtml(meal.id)}"><div><div class="meal-row__title">${escapeHtml(meal.name)}</div><div class="meal-row__desc">${meal.calories} kcal · P ${meal.protein} g · C ${meal.carbs} g · G ${meal.fat} g</div></div><button class="meal-row__delete" type="button" data-delete-meal="${escapeHtml(meal.id)}" aria-label="Eliminar alimento" title="Eliminar alimento">×</button></div>`
        ).join('') : '<div class="empty-state">Sin comidas registradas hoy.</div>'}</div>
      </div>
      <div class="glass-card">
        <h3 class="card-title">Hidratación</h3>
        <p class="card-desc"><strong id="waterCount">${day.water || 0}</strong> / 8 vasos (250 ml)</p>
        <div class="backup-actions">
          <button id="addWaterBtn" class="btn btn-secondary btn-block" type="button">+ Añadir vaso</button>
          <button id="resetWaterBtn" class="btn btn-ghost-danger btn-block" type="button">Reiniciar</button>
        </div>
      </div>
      <div class="glass-card coach-meal-card">
        <h3 class="card-title">¿Quieres una recomendación de comidas para hoy?</h3>
        <label class="form-label" for="coachMealPreference">Preferencia opcional</label>
        <select id="coachMealPreference" class="input-field select-field">
          <option>Estándar</option>
          <option>Rápido / tupper</option>
          <option>Más proteína</option>
        </select>
        <div id="coachMealPrompt" class="coach-meal-card__actions">
          <button id="coachMealYesBtn" class="btn btn-primary" type="button">Sí, prepárame el menú</button>
          <button id="coachMealNoBtn" class="btn btn-secondary" type="button">Ahora no</button>
        </div>
        <button id="coachMealReopenBtn" class="btn btn-secondary btn-block hidden" type="button">Volver a abrir recomendación</button>
        <div id="coachMealResult" class="coach-meal-result hidden"></div>
      </div>`;

    const persist = (nextDay) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(nextDay));
        return true;
      } catch (error) {
        console.error('[KRONOS diet]', error);
        showToast('No se pudo guardar el cambio en Dieta.');
        return false;
      }
    };
    $('#addMealBtn').addEventListener('click', () => {
      const name = $('#mealNameInput').value.trim();
      const caloriesValue = Number($('#mealCaloriesInput').value) || 0;
      if (!name || caloriesValue <= 0) {
        showToast('Introduce una comida y calorías válidas.');
        return;
      }
      const nextDay = Object.assign({}, day, {
        meals: day.meals.concat([{
          id: createMealId(),
          name,
          calories: caloriesValue,
          protein: Number($('#mealProteinInput').value) || 0,
          carbs: Number($('#mealCarbsInput').value) || 0,
          fat: Number($('#mealFatInput').value) || 0
        }])
      });
      if (!persist(nextDay)) return;
      day = nextDay;
      renderNutrition();
    });
    $('#mealList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-delete-meal]');
      if (!button) return;
      const id = String(button.dataset.deleteMeal);
      const meal = day.meals.find((item) => String(item.id) === id);
      if (!meal || !window.confirm(`¿Eliminar "${meal.name}"?`)) return;
      const nextDay = Object.assign({}, day, {
        meals: day.meals.filter((item) => String(item.id) !== id)
      });
      if (!persist(nextDay)) return;
      day = nextDay;
      renderNutrition();
      showToast('Alimento eliminado.', 'success');
    });
    $('#addWaterBtn').addEventListener('click', () => {
      day.water = Math.min(20, (day.water || 0) + 1);
      persist(day);
      renderNutrition();
    });
    $('#resetWaterBtn').addEventListener('click', () => {
      day.water = 0;
      persist(day);
      renderNutrition();
    });

    const preferenceSelect = $('#coachMealPreference');
    const prompt = $('#coachMealPrompt');
    const result = $('#coachMealResult');
    const reopen = $('#coachMealReopenBtn');
    const renderMealPlan = () => {
      const plan = generateDailyMealPlan(state.profile, macroTargets, preferenceSelect.value);
      result.innerHTML = `
        <div class="meal-plan-table-wrap">
          <table class="meal-plan-table">
            <thead><tr><th>Comida</th><th>Propuesta realista</th><th>Kcal</th><th>P / C / G (g)</th></tr></thead>
            <tbody>${plan.rows.map((row) =>
              `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.proposal)}</td><td>${row.calories}</td><td>${row.protein} / ${row.carbs} / ${row.fat}</td></tr>`
            ).join('')}</tbody>
            <tfoot><tr><td>Total</td><td>Objetivo diario ajustado</td><td>${plan.targets.calories}</td><td>${plan.targets.protein} / ${plan.targets.carbs} / ${plan.targets.fat}</td></tr></tfoot>
          </table>
        </div>
        <button id="coachMealAnotherBtn" class="btn btn-secondary btn-block" type="button">Otra opción</button>
        <p class="coach-meal-note">Sugerencia orientativa; no sustituye asesoramiento médico ni nutricional.</p>`;
      result.classList.remove('hidden');
      prompt.classList.add('hidden');
      reopen.classList.add('hidden');
      const another = $('#coachMealAnotherBtn');
      if (another) another.addEventListener('click', () => {
        mealPlanVariation += 1;
        renderMealPlan();
      });
    };
    $('#coachMealYesBtn').addEventListener('click', () => {
      mealPlanVariation = 0;
      renderMealPlan();
    });
    $('#coachMealNoBtn').addEventListener('click', () => {
      prompt.classList.add('hidden');
      result.classList.add('hidden');
      reopen.classList.remove('hidden');
    });
    reopen.addEventListener('click', () => {
      prompt.classList.remove('hidden');
      reopen.classList.add('hidden');
    });
  }

  function renderProfile() {
    const section = $('#viewPerfil');
    if (!section) return;
    const profile = state.profile;
    const measurement = state.measurements || {};
    section.innerHTML = `
      <div class="glass-card">
        <div class="profile-hero">
          <div class="profile-avatar">${escapeHtml((profile.username || 'KL').slice(0, 2).toUpperCase())}</div>
          <div class="profile-hero__info">
            <h2>${escapeHtml(profile.username || 'Atleta')}</h2>
            <p>${escapeHtml(state.user.email || '')}</p>
          </div>
        </div>
        <form id="profileForm">
          <div class="form-grid-2">
            <label class="form-label">Nombre<input id="profileUsernameInput" class="input-field" type="text" value="${escapeHtml(profile.username || '')}" required></label>
            <label class="form-label">Edad<input id="profileAgeInput" class="input-field" type="number" min="14" max="99" value="${escapeHtml(profile.age || '')}"></label>
            <label class="form-label">Días/semana<input id="profileDaysInput" class="input-field" type="number" min="2" max="7" value="${escapeHtml(profile.days_per_week || 4)}"></label>
            <label class="form-label">Objetivo dieta<select id="profileDietInput" class="input-field select-field"><option value="fat_loss" ${profile.diet_goal === 'fat_loss' ? 'selected' : ''}>Pérdida de grasa</option><option value="muscle_gain" ${profile.diet_goal === 'muscle_gain' ? 'selected' : ''}>Ganancia muscular</option><option value="recomp" ${profile.diet_goal === 'recomp' ? 'selected' : ''}>Recomposición</option><option value="maintenance" ${profile.diet_goal === 'maintenance' ? 'selected' : ''}>Mantenimiento</option></select></label>
            <label class="form-label">Peso kg<input id="profileWeightInput" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.weight_kg || '')}"></label>
            <label class="form-label">Altura cm<input id="profileHeightInput" class="input-field" type="number" value="${escapeHtml(measurement.height_cm || '')}"></label>
            <label class="form-label">Cadera cm<input id="profileHipInput" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.hip_cm || '')}"></label>
            <label class="form-label">Cintura cm<input id="profileWaistInput" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.waist_cm || '')}"></label>
            <label class="form-label">Pecho cm<input id="profileChestInput" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.chest_cm || '')}"></label>
            <label class="form-label">Brazo cm<input id="profileArmInput" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.arm_cm || '')}"></label>
            <label class="form-label">Muslo cm<input id="profileThighInput" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.thigh_cm || '')}"></label>
          </div>
          <button id="saveProfileBtn" class="btn btn-primary btn-block" type="submit">Guardar datos</button>
        </form>
        <button id="exportDataBtn" class="btn btn-secondary btn-block" type="button">Exportar mis datos (JSON)</button>
        <button id="signOutBtn" class="btn btn-secondary btn-block" type="button">Cerrar sesión</button>
      </div>
    `;
    const form = $('#profileForm');
    if (form) form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const profilePayload = {
        username: $('#profileUsernameInput').value.trim(),
        age: Number($('#profileAgeInput').value) || null,
        days_per_week: Number($('#profileDaysInput').value) || 4,
        diet_goal: $('#profileDietInput').value
      };
      const measurementPayload = {
        user_id: state.user.id,
        weight_kg: Number($('#profileWeightInput').value) || null,
        height_cm: Number($('#profileHeightInput').value) || null,
        hip_cm: Number($('#profileHipInput').value) || null,
        waist_cm: Number($('#profileWaistInput').value) || null,
        chest_cm: Number($('#profileChestInput').value) || null,
        arm_cm: Number($('#profileArmInput').value) || null,
        thigh_cm: Number($('#profileThighInput').value) || null,
        measured_at: new Date().toISOString()
      };
      try {
        const profileResult = await state.client.from('profiles').update(profilePayload).eq('id', state.user.id).select('*').single();
        if (profileResult.error) throw profileResult.error;
        const measurementResult = await state.client.from('body_measurements').insert(measurementPayload).select('*').single();
        if (measurementResult.error) throw measurementResult.error;
        state.profile = profileResult.data;
        state.measurements = measurementResult.data;
        renderProfile();
        showToast('Perfil actualizado.', 'success');
      } catch (error) {
        showToast(`No se pudo actualizar: ${errorMessage(error)}`);
      }
    });
    const exportButton = $('#exportDataBtn');
    if (exportButton) exportButton.addEventListener('click', exportUserData);
    const signOutButton = $('#signOutBtn');
    if (signOutButton) signOutButton.addEventListener('click', signOut);
  }

  function openProfileEditor() {
    const profile = state.profile || {};
    const measurement = state.measurements || {};
    openModal('Editar perfil', `
      <div class="form-grid-2">
        <label class="form-label">Nombre<input id="profileUsername" class="input-field" value="${escapeHtml(profile.username || '')}"></label>
        <label class="form-label">Edad<input id="profileAge" class="input-field" type="number" value="${escapeHtml(profile.age || '')}"></label>
        <label class="form-label">Días/semana<input id="profileDays" class="input-field" type="number" min="2" max="7" value="${escapeHtml(profile.days_per_week || 4)}"></label>
        <label class="form-label">Objetivo dieta<select id="profileDiet" class="input-field select-field"><option value="fat_loss" ${profile.diet_goal === 'fat_loss' ? 'selected' : ''}>Pérdida de grasa</option><option value="muscle_gain" ${profile.diet_goal === 'muscle_gain' ? 'selected' : ''}>Ganancia muscular</option><option value="recomp" ${profile.diet_goal === 'recomp' ? 'selected' : ''}>Recomposición</option><option value="maintenance" ${profile.diet_goal === 'maintenance' ? 'selected' : ''}>Mantenimiento</option></select></label>
        <label class="form-label">Coach<input id="profileCoach" class="input-field" value="${escapeHtml(profile.coach_name || '')}"></label>
        <label class="form-label">Lesiones (separadas por coma)<input id="profileInjuries" class="input-field" value="${escapeHtml(Array.isArray(profile.injuries) ? profile.injuries.join(', ') : '')}"></label>
        <label class="form-label">Peso kg<input id="profileWeight" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.weight_kg || '')}"></label>
        <label class="form-label">Altura cm<input id="profileHeight" class="input-field" type="number" value="${escapeHtml(measurement.height_cm || '')}"></label>
        <label class="form-label">Cadera cm<input id="profileHip" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.hip_cm || '')}"></label>
        <label class="form-label">Cintura cm<input id="profileWaist" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.waist_cm || '')}"></label>
        <label class="form-label">Pecho cm<input id="profileChest" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.chest_cm || '')}"></label>
        <label class="form-label">Brazo cm<input id="profileArm" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.arm_cm || '')}"></label>
        <label class="form-label">Muslo cm<input id="profileThigh" class="input-field" type="number" step="0.1" value="${escapeHtml(measurement.thigh_cm || '')}"></label>
      </div>`,
      '<button id="cancelProfileEdit" class="btn btn-secondary" type="button">Cancelar</button><button id="saveProfileEdit" class="btn btn-primary" type="button">Guardar</button>',
      () => {
        $('#cancelProfileEdit').addEventListener('click', closeModal);
        $('#saveProfileEdit').addEventListener('click', async () => {
          const profilePayload = {
            username: $('#profileUsername').value.trim(),
            age: Number($('#profileAge').value) || null,
            days_per_week: Number($('#profileDays').value) || 4,
            diet_goal: $('#profileDiet').value,
            coach_name: $('#profileCoach').value.trim(),
            injuries: $('#profileInjuries').value.split(',').map((item) => item.trim()).filter(Boolean)
          };
          const measurementPayload = {
            user_id: state.user.id,
            weight_kg: Number($('#profileWeight').value) || null,
            height_cm: Number($('#profileHeight').value) || null,
            hip_cm: Number($('#profileHip').value) || null,
            waist_cm: Number($('#profileWaist').value) || null,
            chest_cm: Number($('#profileChest').value) || null,
            arm_cm: Number($('#profileArm').value) || null,
            thigh_cm: Number($('#profileThigh').value) || null,
            measured_at: new Date().toISOString()
          };
          try {
            const profileResult = await state.client.from('profiles').update(profilePayload).eq('id', state.user.id).select('*').single();
            if (profileResult.error) throw profileResult.error;
            const measurementResult = await state.client.from('body_measurements').insert(measurementPayload).select('*').single();
            if (measurementResult.error) throw measurementResult.error;
            state.profile = profileResult.data;
            state.measurements = measurementResult.data;
            closeModal();
            renderProfile();
            showToast('Perfil actualizado.', 'success');
          } catch (error) {
            showToast(`No se pudo actualizar: ${errorMessage(error)}`);
          }
        });
      });
  }

  function exportUserData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      measurements: state.measurements,
      routines: state.routines,
      workoutLogs: state.logs
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `kronos-lab-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    showToast('Datos exportados correctamente.', 'success');
  }

  function openModal(title, bodyHtml, footerHtml, onMount, customAction) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    $('#modalFooter').innerHTML = footerHtml || '';
    $('#modalFooter').classList.toggle('hidden', !footerHtml);
    const customButton = $('#modalCustomBtn');
    customButton.classList.toggle('hidden', !customAction);
    customButton.onclick = customAction || null;
    $('#modalBackdrop').classList.remove('hidden');
    if (onMount) onMount();
  }

  function closeModal() {
    $('#modalBackdrop').classList.add('hidden');
  }

  function normalizeSearchText(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function exerciseSearchTerms(query) {
    const normalized = normalizeSearchText(query);
    return normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  }

  function exerciseDisciplineKey(exercise) {
    if (!exercise) return 'fuerza';
    if (exercise.disciplineKey) return exercise.disciplineKey;
    const mode = String(exercise.cardioMode || '').toLowerCase();
    if (mode === 'caminar') return 'caminar';
    if (mode === 'running') return 'running';
    if (mode === 'ciclismo') return 'ciclismo';
    if (mode === 'natación' || mode === 'natacion') return 'natacion';
    if (mode === 'máquinas de cardio' || mode === 'maquinas de cardio') return 'maquinas_cardio';
    if (exercise.discipline === 'Combate') return 'combate';
    if (exercise.discipline === 'Funcional') return 'funcional';
    return 'fuerza';
  }

  function selectorDisciplineLabel(key) {
    const labels = {
      all: 'Todas',
      cardio: 'Cardio (todas las ramas)',
      fuerza: 'Fuerza / Hipertrofia',
      combate: 'Combate',
      funcional: 'Funcional',
      caminar: 'Caminar',
      running: 'Running',
      ciclismo: 'Ciclismo',
      natacion: 'Natación',
      maquinas_cardio: 'Máquinas de cardio'
    };
    return labels[key] || key;
  }

  function selectorDisciplineOptions() {
    return [
      ['all', 'Todas'],
      ['fuerza', 'Fuerza / Hipertrofia'],
      ['combate', 'Combate'],
      ['funcional', 'Funcional'],
      ['cardio', 'Cardio (todas las ramas)'],
      ['caminar', 'Caminar'],
      ['running', 'Running'],
      ['ciclismo', 'Ciclismo'],
      ['natacion', 'Natación'],
      ['maquinas_cardio', 'Máquinas de cardio']
    ];
  }

  function matchesSelectorDiscipline(exercise, discipline) {
    const key = exerciseDisciplineKey(exercise);
    if (!discipline || discipline === 'all') return true;
    if (discipline === 'cardio') {
      return ['caminar', 'running', 'ciclismo', 'natacion', 'maquinas_cardio'].includes(key);
    }
    return key === discipline || (discipline === 'maquinas_cardio' &&
      (key === 'ergometros' || (exercise.disciplineAliases || []).includes('ergometros')));
  }

  function filteredExercises(query, discipline, injuries, applyInjuries) {
    const searchTerms = exerciseSearchTerms(query);
    return state.exercises.filter((exercise) => {
      const matchesDiscipline = matchesSelectorDiscipline(exercise, discipline);
      const searchable = normalizeSearchText([
        exercise.name,
        exercise.muscle,
        exercise.primaryMuscle,
        Array.isArray(exercise.secondaryMuscles) ? exercise.secondaryMuscles.join(' ') : exercise.secondaryMuscles,
        exercise.equipment,
        exercise.discipline,
        Array.isArray(exercise.disciplineAliases) ? exercise.disciplineAliases.join(' ') : '',
        exercise.cardioMode,
        exercise.cardioSubmode
      ].join(' '));
      return matchesDiscipline && searchTerms.every((term) => searchable.includes(term)) &&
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

  function openCustomExerciseEditor(draft, renderEditor) {
    openModal('Crear ejercicio personalizado', `
      <label class="form-label">Nombre<input id="customExerciseName" class="input-field" required></label>
      <label class="form-label">Grupo muscular<select id="customExerciseMuscle" class="input-field select-field">${DEFAULTS.MUSCLE_GROUPS.map((item) => `<option>${escapeHtml(item)}</option>`).join('')}</select></label>
      <label class="form-label">Equipo<input id="customExerciseEquipment" class="input-field" value="Peso corporal"></label>
      <label class="form-label">Disciplina<select id="customExerciseDiscipline" class="input-field select-field">${DEFAULTS.DISCIPLINES.map((item) => `<option>${escapeHtml(item)}</option>`).join('')}</select></label>
      <label class="form-label">Pasos técnicos<textarea id="customExerciseSteps" class="input-field" rows="4" placeholder="Un paso por línea"></textarea></label>`,
      '<button id="cancelCustomExercise" class="btn btn-secondary" type="button">Cancelar</button><button id="saveCustomExercise" class="btn btn-primary" type="button">Crear</button>', () => {
        $('#cancelCustomExercise').addEventListener('click', () => {
          closeModal();
          renderEditor();
        });
        $('#saveCustomExercise').addEventListener('click', () => {
          const name = $('#customExerciseName').value.trim();
          if (!name) {
            showToast('Introduce un nombre para el ejercicio.');
            return;
          }
          const exercise = {
            id: `custom-${Date.now()}`,
            name,
            muscle: $('#customExerciseMuscle').value,
            equipment: $('#customExerciseEquipment').value.trim() || 'Peso corporal',
            discipline: $('#customExerciseDiscipline').value,
            spaces: ['gym', 'home', 'box', 'park'],
            anim: 'custom',
            steps: $('#customExerciseSteps').value.split('\n').map((step) => step.trim()).filter(Boolean),
            mediaSlug: null,
            custom: true
          };
          state.exercises.push(exercise);
          draft.exercises.push({ exerciseId: exercise.id, name: exercise.name, sets: 3, reps: 10, restSec: 90 });
          recordRecentExercise(exercise.id);
          closeModal();
          renderEditor();
        });
      });
  }

  function coachQuestionnaireHtml(disciplines) {
    const selected = new Set(disciplines);
    return `
      ${selected.has('Fuerza / Hipertrofia') ? `<div class="coach-questionnaire__section"><h4>Fuerza / Hipertrofia</h4>
        <label class="form-label">Bloque / distribución<select id="coachStrengthDistribution" class="input-field select-field" required><option value="">Selecciona...</option><option>Torso</option><option>Pierna</option><option>Full Body (Torso + Pierna)</option><option>Grupos específicos</option></select></label>
        <div id="coachStrengthGroupsWrap" class="coach-group-chips hidden">
          <span class="form-label">Grupos específicos (obligatorio)</span>
          <div id="coachStrengthGroupChips" class="chip-select-group">
            ${['Pecho', 'Espalda', 'Hombro', 'Brazos', 'Cuádriceps', 'Isquios / Glúteo', 'Core'].map((group) =>
              `<button type="button" class="select-chip" data-strength-group="${escapeHtml(group)}">${escapeHtml(group)}</button>`).join('')}
          </div>
        </div>
        <label class="form-label">Objetivo<select id="coachStrengthObjective" class="input-field select-field" required><option value="">Selecciona...</option><option>Fuerza máxima</option><option>Hipertrofia</option><option>Fuerza-Hipertrofia</option></select></label>
        <label class="form-label">Tiempo estimado<select id="coachDuration" class="input-field select-field" required><option value="">Selecciona...</option><option value="30">30 min</option><option value="45">45 min</option><option value="60">60 min</option><option value="75">75+ min</option></select></label>
      </div>` : ''}
      ${selected.has('Combate') ? `<div class="coach-questionnaire__section"><h4>Combate</h4>
        <label class="form-label">Deporte<select id="coachCombatSport" class="input-field select-field" required><option value="">Selecciona...</option><option>Boxeo</option><option>Muay Thai</option><option>Kickboxing</option><option>MMA</option><option>BJJ / Grappling</option><option>Lucha</option></select></label>
        <label class="form-label">Enfoque<select id="coachCombatFocus" class="input-field select-field" required><option value="">Selecciona...</option><option>Potencia explosiva</option><option>Resistencia por asaltos</option><option>Fuerza de agarre / isometría</option><option>Velocidad / Footwork</option><option>Descarga pre-combate</option></select></label>
        <label class="form-label">Número de asaltos<input id="coachRounds" class="input-field" type="number" min="1" max="12" required></label>
      </div>` : ''}
      ${selected.has('Funcional') ? `<div class="coach-questionnaire__section"><h4>Funcional</h4>
        <label class="form-label">Modalidad<select id="coachFunctionalMode" class="input-field select-field" required><option value="">Selecciona...</option><option>HYROX / Cross-training</option><option>Calistenia</option><option>Kettlebell</option><option>Atlético</option></select></label>
        <label class="form-label">Estructura<select id="coachFunctionalStructure" class="input-field select-field" required><option value="">Selecciona...</option><option>EMOM</option><option>AMRAP</option><option>For Time</option><option>Circuito</option></select></label>
      </div>` : ''}
      ${selected.has('Cardio') ? `<div class="coach-questionnaire__section"><h4>Cardio</h4>
        <label class="form-label">Rama de cardio<select id="coachCardioMode" class="input-field select-field" required><option value="">Selecciona...</option><option>Caminar</option><option>Running</option><option>Natación</option><option>Ciclismo</option><option>Máquinas de cardio</option></select></label>
        <label class="form-label">Modalidad específica<select id="coachCardioSubmode" class="input-field select-field" required><option value="">Selecciona una rama...</option></select></label>
        <p class="card-desc">Máquinas de cardio: remo, bici, elíptica o SkiErg.</p>
        <label class="form-label">Zona<select id="coachCardioZone" class="input-field select-field" required><option value="">Selecciona...</option><option>Zona 2 Base aeróbica</option><option>Umbral de lactato</option><option>Intervalos VO2 Max</option></select></label>
      </div>` : ''}
    `;
  }

  function normalizeCardioMode(value) {
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized === 'ergometros' || normalized === 'máquinas de cardio' || normalized === 'maquinas de cardio') {
      return 'Máquinas de cardio';
    }
    return value || '';
  }

  function cardioSubmodeOptions(mode) {
    const options = {
      Caminar: ['Cinta', 'Calle / aire libre'],
      Running: ['Rodaje suave', 'Series / Intervalos', 'Tempo / Ritmo umbral', 'Cuestas / Progresivo'],
      Natación: ['Técnica y estilos', 'Series de velocidad', 'Fondo continuo'],
      Ciclismo: ['Aeróbico / cadencia', 'Intervalos', 'Cuestas'],
      'Máquinas de cardio': ['Remo indoor', 'Bici de aire / estática', 'SkiErg', 'Elíptica']
    };
    return options[normalizeCardioMode(mode)] || [];
  }

  function readCoachParams(disciplines) {
    const value = (id) => {
      const element = document.getElementById(id);
      return element ? element.value : '';
    };
    const params = { disciplines };
    if (disciplines.includes('Fuerza / Hipertrofia')) {
      params.strengthDistribution = value('coachStrengthDistribution');
      params.strengthObjective = value('coachStrengthObjective');
      params.strengthGroups = $$('#coachStrengthGroupChips [data-strength-group].active')
        .map((button) => button.dataset.strengthGroup);
      params.duration = value('coachDuration');
    }
    if (disciplines.includes('Combate')) {
      params.combatSport = value('coachCombatSport');
      params.combatFocus = value('coachCombatFocus');
      params.rounds = value('coachRounds');
    }
    if (disciplines.includes('Funcional')) {
      params.functionalMode = value('coachFunctionalMode');
      params.functionalStructure = value('coachFunctionalStructure');
    }
    if (disciplines.includes('Cardio')) {
      params.cardioMode = normalizeCardioMode(value('coachCardioMode'));
      params.cardioSubmode = value('coachCardioSubmode');
      params.cardioZone = value('coachCardioZone');
    }
    return params;
  }

  function validateCoachParams(params) {
    const required = [];
    if (!params.disciplines.length) required.push('al menos una disciplina');
    if (params.disciplines.includes('Fuerza / Hipertrofia')) {
      if (!params.strengthDistribution) required.push('bloque / distribución');
      if (params.strengthDistribution === 'Grupos específicos' && !params.strengthGroups.length) {
        required.push('grupos específicos');
      }
      if (!params.strengthObjective) required.push('objetivo de fuerza');
      if (!params.duration) required.push('duración');
    }
    if (params.disciplines.includes('Combate')) {
      if (!params.combatSport) required.push('deporte de combate');
      if (!params.combatFocus) required.push('enfoque de combate');
      if (!params.rounds) required.push('número de asaltos');
    }
    if (params.disciplines.includes('Funcional')) {
      if (!params.functionalMode) required.push('modalidad funcional');
      if (!params.functionalStructure) required.push('estructura funcional');
    }
    if (params.disciplines.includes('Cardio')) {
      if (!params.cardioMode) required.push('modalidad cardio');
      if (!params.cardioSubmode) required.push('modalidad específica');
      if (!params.cardioZone) required.push('zona cardio');
    }
    return required;
  }

  function generateCoachRoutine(params, profile) {
    const injuries = Array.isArray(profile && profile.injuries) ? profile.injuries : [];
    const upperMuscles = new Set(['Pecho', 'Espalda', 'Hombro', 'Bíceps', 'Tríceps']);
    const lowerMuscles = new Set(['Cuádriceps', 'Isquios', 'Glúteo', 'Pierna', 'Core']);
    const specificGroupMatches = (exercise, group) => {
      if (group === 'Pecho') return exercise.muscle === 'Pecho';
      if (group === 'Espalda') return exercise.muscle === 'Espalda';
      if (group === 'Hombro') return exercise.muscle === 'Hombro';
      if (group === 'Brazos') return ['Bíceps', 'Tríceps'].includes(exercise.muscle);
      if (group === 'Cuádriceps') return exercise.muscle === 'Cuádriceps' ||
        (/sentadilla|prensa|cuádriceps|extensión/i.test(exercise.name) && exercise.muscle === 'Pierna');
      if (group === 'Isquios / Glúteo') return ['Isquios', 'Glúteo'].includes(exercise.muscle) ||
        (/peso muerto|curl femoral|hip thrust|glúteo|isquio/i.test(exercise.name) && exercise.muscle === 'Pierna');
      if (group === 'Core') return exercise.muscle === 'Core';
      return false;
    };
    const strengthMatches = (exercise) => {
      if (params.strengthDistribution === 'Torso') return upperMuscles.has(exercise.muscle);
      if (params.strengthDistribution === 'Pierna') return lowerMuscles.has(exercise.muscle);
      if (params.strengthDistribution === 'Grupos específicos') {
        return params.strengthGroups.some((group) => specificGroupMatches(exercise, group));
      }
      return true;
    };
    const combatMatches = (exercise) => {
      const name = exercise.name.toLowerCase();
      const sport = params.combatSport;
      const focus = params.combatFocus;
      const sportMatch = sport === 'Boxeo' ? /saco|sombra|comba|golpe|agilidad/.test(name) :
        sport === 'Muay Thai' || sport === 'Kickboxing' ? /sombra|saco|patada|clinch|rodilla/.test(name) :
        sport === 'MMA' ? /sprawl|clinch|saco|sombra|agarre|escape/.test(name) :
        sport === 'BJJ / Grappling' ? /sprawl|escape|agarre|cadera/.test(name) :
        sport === 'Lucha' ? /sprawl|agarre|cuello|escape/.test(name) : true;
      const focusMatch = focus === 'Potencia explosiva' ? /potencia|explosiva|medball|sprawl/.test(name) :
        focus === 'Resistencia por asaltos' ? /asalto|sombra|saco|comba|circuito/.test(name) :
        focus === 'Fuerza de agarre / isometría' ? /agarre|toalla|hollow|cuello/.test(name) :
        focus === 'Velocidad / Footwork' ? /agilidad|sombra|comba/.test(name) :
        focus === 'Descarga pre-combate' ? /sombra|plancha|hollow|movilidad/.test(name) : true;
      return sportMatch && focusMatch;
    };
    const functionalMatches = (exercise) => {
      const name = exercise.name.toLowerCase();
      if (params.functionalMode === 'HYROX / Cross-training') {
        return /swing|thruster|burpee|cajón|granjero|trineo|wall|remo|rodaje/.test(name);
      }
      if (params.functionalMode === 'Calistenia') {
        return /flexión|plancha|oso|hollow|mountain|burpee|pica/.test(name);
      }
      if (params.functionalMode === 'Kettlebell') return /kettlebell|turkish|levantamiento turco/.test(name);
      if (params.functionalMode === 'Atlético') return /thruster|trineo|cajón|burpee|wall/.test(name);
      return true;
    };
    const cardioMatches = (exercise) =>
      exercise.cardioMode === normalizeCardioMode(params.cardioMode) &&
      exercise.cardioSubmode === params.cardioSubmode;
    const disciplinePool = (discipline) => DEFAULTS.INITIAL_EXERCISES.filter((exercise) =>
      (exercise.discipline === discipline ||
        (discipline === 'Fuerza / Hipertrofia' && exercise.discipline === 'Fuerza')) &&
      !isInjuryRestricted(exercise, injuries) &&
      (exercise.discipline !== 'Fuerza' || strengthMatches(exercise)) &&
      (exercise.discipline !== 'Combate' || combatMatches(exercise)) &&
      (exercise.discipline !== 'Funcional' || functionalMatches(exercise)) &&
      (exercise.discipline !== 'Cardio' || cardioMatches(exercise)));
    const strength = params.strengthObjective === 'Fuerza máxima' ? { sets: 5, reps: 3, restSec: 180 } :
      params.strengthObjective === 'Hipertrofia' ? { sets: 4, reps: 10, restSec: 90 } :
      { sets: 4, reps: 6, restSec: 120 };
    const duration = Number(params.duration) || 45;
    const maxExercises = duration <= 30 ? 4 : duration <= 45 ? 5 : duration <= 60 ? 7 : 9;
    const disciplines = params.disciplines.slice();
    const perDiscipline = Math.max(1, Math.floor(maxExercises / disciplines.length));
    const selected = [];
    const usedIds = new Set();
    const adjusted = [];
    const order = ['Fuerza / Hipertrofia', 'Combate', 'Funcional', 'Cardio'];
    order.filter((discipline) => disciplines.includes(discipline)).forEach((discipline) => {
      const pool = disciplinePool(discipline);
      const target = discipline === 'Cardio' ? Math.max(1, Math.min(perDiscipline, 2)) : perDiscipline;
      const chosen = pool.filter((exercise) => !usedIds.has(exercise.id)).slice(0, target);
      chosen.forEach((exercise) => usedIds.add(exercise.id));
      if (chosen.length < target) {
        adjusted.push(`${discipline}: ${chosen.length}/${target} ejercicios disponibles`);
      }
      chosen.forEach((exercise) => {
        const isStrength = exercise.discipline === 'Fuerza';
        const isCombat = exercise.discipline === 'Combate';
        const durationSets = duration <= 30 ? 3 : duration <= 45 ? 3 : duration <= 60 ? 4 : 5;
        const config = isStrength ? Object.assign({}, strength, {
          sets: Math.min(strength.sets, durationSets)
        }) : isCombat ? { sets: Math.min(3, durationSets), reps: params.rounds ? Math.max(3, Number(params.rounds)) : 5, restSec: 60 } :
          { sets: durationSets, reps: params.functionalStructure === 'AMRAP' ? 12 : 10, restSec: params.cardioZone === 'Zona 2 Base aeróbica' ? 30 : 45 };
        selected.push(Object.assign({ exerciseId: exercise.id, name: exercise.name, order: selected.length }, config));
      });
    });
    const durationPerDiscipline = Math.round(duration / disciplines.length);
    const summary = order.filter((discipline) => disciplines.includes(discipline)).map((discipline) => {
      const count = selected.filter((exercise) =>
        disciplinePool(discipline).some((candidate) => candidate.id === exercise.exerciseId)).length;
      if (discipline === 'Cardio') {
        return `Cardio: ${Math.min(10, durationPerDiscipline)} min`;
      }
      return `${discipline === 'Fuerza / Hipertrofia' ? 'Fuerza' : discipline}: ${count} ej.`;
    }).join(' · ');
    const rationale = params.disciplines.length > 1
      ? 'Se priorizan patrones neurales y multiarticulares, luego trabajo analítico; las disciplinas concurrentes se separan por intensidad para reducir la interferencia.'
      : 'Se aplica una secuencia multiarticular antes que analítica, con volumen, repeticiones y descansos acordes al objetivo seleccionado.';
    return {
      exercises: selected,
      rationale: `${rationale} Tiempo objetivo: ${duration} min.`,
      summary: `${summary} · ~${duration} min${adjusted.length ? ` · Ajustado: ${adjusted.join('; ')}` : ''}`,
      params
    };
  }

  function resetNewRoutineDraft() {
    const draft = {
      id: null,
      name: '',
      exercises: [],
      environment: 'gym',
      disciplines: []
    };
    state.routineDraft = draft;
    localStorage.removeItem('kronos_routine_draft');
    return draft;
  }

  function openRoutineEditor(routine) {
    const draft = routine
      ? JSON.parse(JSON.stringify(routine))
      : resetNewRoutineDraft();
    state.routineDraft = draft;
    let mode = 'manual';
    let search = '';
    let disciplineFilter = 'all';
    let equipmentFilter = '';
    let cardioSubmodeFilter = '';
    let muscleFilter = 'todos';
    let coachRationale = '';
    let coachSummary = '';

    function renderEditor() {
      function syncCoachState() {
        const warning = $('#coachValidationWarning');
        const button = $('#generateRoutineBtn');
        const distribution = $('#coachStrengthDistribution');
        const groupsWrap = $('#coachStrengthGroupsWrap');
        if (groupsWrap && distribution) {
          groupsWrap.classList.toggle('hidden', distribution.value !== 'Grupos específicos');
        }
        const cardioMode = $('#coachCardioMode');
        const cardioSubmode = $('#coachCardioSubmode');
        if (cardioMode && cardioSubmode) {
          const mode = normalizeCardioMode(cardioMode.value);
          let selectedValue = cardioSubmode.value || cardioSubmode.dataset.selected || '';
          if (cardioMode.dataset.lastMode !== mode) {
            cardioMode.dataset.lastMode = mode;
            selectedValue = '';
            delete cardioSubmode.dataset.selected;
          } else if (cardioSubmode.value) {
            cardioSubmode.dataset.selected = cardioSubmode.value;
          }
          const options = cardioSubmodeOptions(mode);
          cardioSubmode.innerHTML = `<option value="">Selecciona...</option>${options.map((option) =>
            `<option>${escapeHtml(option)}</option>`).join('')}`;
          if (selectedValue && options.includes(selectedValue)) {
            cardioSubmode.value = selectedValue;
            cardioSubmode.dataset.selected = selectedValue;
          }
        }
        if (!warning || !button) return;
        const missing = validateCoachParams(readCoachParams(draft.disciplines));
        button.disabled = missing.length > 0;
        warning.textContent = missing.length
          ? `Completa estos campos obligatorios: ${missing.join(', ')}.`
          : 'Todo listo: se generará una rutina solo al pulsar el botón final.';
      }

      const selected = new Set((Array.isArray(draft.exercises) ? draft.exercises : [])
        .map((item) => String(item.exerciseId)));

      function catalogExercises() {
        return filteredExercises(search, disciplineFilter, [], false)
          .filter((exercise) => {
            if (disciplineFilter === 'fuerza') {
              return (!equipmentFilter || exercise.equipment === equipmentFilter) &&
                (muscleFilter === 'todos' || exercise.muscle === muscleFilter);
            }
            if (disciplineFilter !== 'all' && disciplineFilter !== 'cardio' &&
              ['caminar', 'running', 'ciclismo', 'natacion', 'maquinas_cardio'].includes(disciplineFilter)) {
              return !cardioSubmodeFilter || exercise.cardioSubmode === cardioSubmodeFilter;
            }
            return true;
          });
      }

      function catalogHtml() {
        const catalog = catalogExercises();
        const rowHtml = (exercise) => exerciseRow(exercise, selected);
        if (disciplineFilter === 'all' || disciplineFilter === 'cardio') {
          const groups = new Map();
          catalog.forEach((exercise) => {
            const key = exerciseDisciplineKey(exercise);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(exercise);
          });
          return Array.from(groups.entries()).map(([key, exercises]) =>
            `<section class="exercise-discipline-group"><h5>${escapeHtml(selectorDisciplineLabel(key))}</h5><div class="card-stack">${exercises.map(rowHtml).join('')}</div></section>`
          ).join('');
        }
        return catalog.map(rowHtml).join('');
      }

      function renderCatalogResults() {
        const results = $('#exerciseCatalogResults');
        if (!results) return;
        const catalog = catalogExercises();
        results.innerHTML = catalogHtml() || (state.exercises.length
          ? `<div class="empty-state">No se encontraron ejercicios en ${escapeHtml(selectorDisciplineLabel(disciplineFilter))}</div>` +
            (disciplineFilter !== 'all'
              ? '<button class="btn-link" type="button" data-search-all="true">Buscar en todas las disciplinas</button>'
              : '') +
            '<button class="btn-link" type="button" data-clear-exercise-filters="true">Limpiar búsqueda y filtros</button>'
          : '<div class="empty-state">El catálogo no está disponible.</div>');
        const count = $('#exerciseCatalogCount');
        if (count) count.textContent = String(catalog.length);
        hydrateMuscleMaps(results);
      }

      function renderSelectedBar() {
        const count = $('#selectedExercisesCount');
        const list = $('#selectedExercisesList');
        if (count) count.textContent = String(draft.exercises.length);
        if (list) {
          list.innerHTML = draft.exercises.map((item) =>
            `<div class="picker-item"><span>${escapeHtml(exerciseName(item.exerciseId))}</span><button class="icon-btn" type="button" data-remove-exercise="${escapeHtml(String(item.exerciseId))}" aria-label="Quitar">×</button></div>`
          ).join('') || '<div class="empty-state">Añade ejercicios para guardar la rutina.</div>';
        }
      }

      function syncSecondaryFilter() {
        const secondary = $('#secondaryFilter');
        const muscle = $('#muscleFilter');
        if (muscle) muscle.hidden = disciplineFilter !== 'fuerza';
        if (!secondary) return;
        const isStrength = disciplineFilter === 'fuerza';
        const isCardioBranch = ['caminar', 'running', 'ciclismo', 'natacion', 'maquinas_cardio'].includes(disciplineFilter);
        secondary.hidden = !isStrength && !isCardioBranch;
        if (!isStrength && !isCardioBranch) return;
        const options = isStrength
          ? ['Máquina', 'Polea', 'Multipower', 'Barra', 'Mancuernas', 'Peso corporal']
          : cardioSubmodeOptions(selectorDisciplineLabel(disciplineFilter));
        const current = isStrength ? equipmentFilter : cardioSubmodeFilter;
        secondary.innerHTML = `<option value="">${isStrength ? 'Todo el equipo' : 'Todas las modalidades'}</option>` +
          options.map((option) => `<option value="${escapeHtml(option)}" ${current === option ? 'selected' : ''}>${escapeHtml(option)}</option>`).join('');
        secondary.value = current;
      }

      const recentHtml = recentExerciseIds()
        .map((id) => state.exercises.find((exercise) => exercise.id === id))
        .filter(Boolean)
        .map((exercise) => exerciseRow(exercise, selected)).join('');
      const disciplines = DEFAULTS.DISCIPLINES.map((discipline) =>
        `<button class="discipline-card ${draft.disciplines.includes(discipline) ? 'active' : ''}" type="button" data-discipline="${escapeHtml(discipline)}"><span>${escapeHtml(discipline)}</span><small>${draft.disciplines.includes(discipline) ? 'Seleccionada' : 'Tocar para seleccionar'}</small></button>`
      ).join('');
      openModal(routine ? 'Editar rutina' : 'Crear rutina', `
        <div class="form-group"><label class="form-label" for="routineName">Nombre de la rutina</label><input id="routineName" class="input-field" maxlength="60" value="${escapeHtml(draft.name)}" placeholder="Ej. Fuerza + Combate"></div>
        <div class="form-group"><label class="form-label" for="routineEnvironment">Entorno</label><select id="routineEnvironment" class="input-field select-field">${Object.keys(DEFAULTS.SPACES).map((key) => `<option value="${key}" ${draft.environment === key ? 'selected' : ''}>${escapeHtml(DEFAULTS.SPACES[key])}</option>`).join('')}</select></div>
        <div class="form-group"><span class="form-label">Disciplinas (puedes combinar)</span><div class="discipline-grid">${disciplines}</div></div>
        <div class="chip-select-group"><button class="select-chip ${mode === 'ai' ? 'active' : ''}" type="button" data-builder-mode="ai">Generar con Coach IA</button><button class="select-chip ${mode === 'manual' ? 'active' : ''}" type="button" data-builder-mode="manual">Crear manualmente</button></div>
        <p class="card-desc">${mode === 'ai' ? 'El Coach propone ejercicios compatibles con tu entorno y filtra las restricciones indicadas en tu perfil.' : 'Las recomendaciones aparecen primero; debajo tienes el catálogo completo para elegir.'}</p>
        ${mode === 'ai' ? `${coachQuestionnaireHtml(draft.disciplines)}<p id="coachValidationWarning" class="coach-validation-warning" role="status">Completa los campos obligatorios para habilitar la generación.</p><p class="card-desc">Plan orientativo. No sustituye criterio médico, fisioterapéutico ni nutricional.</p><button id="generateRoutineBtn" class="btn btn-secondary btn-block" type="button" disabled>Generar rutina con estos datos</button>` : ''}
        ${coachRationale ? `<div class="glass-card"><strong>Por qué esta estructura</strong><p class="card-desc">${escapeHtml(coachRationale)}</p></div>` : ''}
        ${coachSummary ? `<div class="coach-routine-summary">${escapeHtml(coachSummary)}</div>` : ''}
        <div class="form-group"><label class="form-label" for="exerciseSearch">Catálogo de ejercicios</label><input id="exerciseSearch" class="input-field" type="search" value="${escapeHtml(search)}" placeholder="Buscar por ejercicio, grupo o equipo"></div>
        <div class="selector-filter-row">
          <select id="disciplineFilter" class="input-field select-field" aria-label="Disciplina">${selectorDisciplineOptions().map(([value, label]) => `<option value="${value}" ${disciplineFilter === value ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}</select>
          <select id="secondaryFilter" class="input-field select-field" aria-label="Filtro secundario"></select>
          <select id="muscleFilter" class="input-field select-field" aria-label="Grupo muscular"><option value="todos" ${muscleFilter === 'todos' ? 'selected' : ''}>Todos los músculos</option>${DEFAULTS.MUSCLE_GROUPS.map((item) => `<option ${muscleFilter === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}</select>
        </div>
        <h4 class="section-title">Ejercicios Recientes</h4><div class="card-stack">${recentHtml || '<div class="empty-state">Aún no hay ejercicios recientes.</div>'}</div>
        <details open style="margin-top:12px"><summary class="form-label">Catálogo completo (<span id="exerciseCatalogCount">0</span>)</summary><div id="exerciseCatalogResults" class="card-stack"></div></details>
        <h4 class="section-title">Seleccionados (<span id="selectedExercisesCount">${draft.exercises.length}</span>)</h4>
        <div id="selectedExercisesList" class="card-stack"></div>
      `, `<button id="cancelRoutineBtn" class="btn btn-secondary" type="button">Cancelar</button><button id="saveRoutineBtn" class="btn btn-primary" type="button">Guardar rutina</button>`, () => {
        $('#routineName').addEventListener('input', (event) => { draft.name = event.target.value; });
        $('#routineEnvironment').addEventListener('change', (event) => { draft.environment = event.target.value; });
        $$('[data-discipline]').forEach((button) => button.addEventListener('click', () => {
          const discipline = button.dataset.discipline;
          draft.disciplines = draft.disciplines.includes(discipline)
            ? draft.disciplines.filter((item) => item !== discipline)
            : draft.disciplines.concat(discipline);
          renderEditor();
        }));
        $$('[data-builder-mode]').forEach((button) => button.addEventListener('click', () => {
          mode = button.dataset.builderMode;
          renderEditor();
        }));
        $$('#modalBody [data-strength-group]').forEach((button) => button.addEventListener('click', () => {
          button.classList.toggle('active');
          syncCoachState();
        }));
        $$('#modalBody input, #modalBody select').forEach((element) => {
          element.addEventListener('input', syncCoachState);
          element.addEventListener('change', syncCoachState);
        });
        syncCoachState();
        syncSecondaryFilter();
        renderCatalogResults();
        renderSelectedBar();
        const disciplineSelect = $('#disciplineFilter');
        const secondarySelect = $('#secondaryFilter');
        const muscleSelect = $('#muscleFilter');
        if (disciplineSelect) disciplineSelect.addEventListener('change', (event) => {
          disciplineFilter = event.target.value;
          syncSecondaryFilter();
          renderCatalogResults();
        });
        if (secondarySelect) secondarySelect.addEventListener('change', (event) => {
          if (disciplineFilter === 'fuerza') equipmentFilter = event.target.value;
          else cardioSubmodeFilter = event.target.value;
          renderCatalogResults();
        });
        if (muscleSelect) muscleSelect.addEventListener('change', (event) => {
          muscleFilter = event.target.value;
          renderCatalogResults();
        });
        let searchTimer = null;
        const searchInput = $('#exerciseSearch');
        const applySearch = (event) => {
          search = event.target.value;
          renderCatalogResults();
        };
        searchInput.addEventListener('input', (event) => {
          search = event.target.value;
          window.clearTimeout(searchTimer);
          searchTimer = window.setTimeout(renderCatalogResults, 100);
        });
        searchInput.addEventListener('change', applySearch);
        searchInput.addEventListener('search', applySearch);
        const results = $('#exerciseCatalogResults');
        if (results) results.addEventListener('click', (event) => {
          const info = event.target.closest('[data-info-exercise]');
          if (info) {
            const exercise = state.exercises.find((item) => String(item.id) === String(info.dataset.infoExercise));
            openExerciseInfo(exercise);
            return;
          }
          const searchAll = event.target.closest('[data-search-all]');
          if (searchAll) {
            disciplineFilter = 'all';
            disciplineSelect.value = 'all';
            syncSecondaryFilter();
            renderCatalogResults();
            return;
          }
          const clear = event.target.closest('[data-clear-exercise-filters]');
          if (clear) {
            search = '';
            disciplineFilter = 'all';
            equipmentFilter = '';
            cardioSubmodeFilter = '';
            muscleFilter = 'todos';
            $('#exerciseSearch').value = '';
            disciplineSelect.value = 'all';
            muscleSelect.value = 'todos';
            syncSecondaryFilter();
            renderCatalogResults();
            return;
          }
          const add = event.target.closest('[data-add-exercise]');
          if (!add) return;
          const id = String(add.dataset.addExercise);
          const exercise = state.exercises.find((item) => String(item.id) === id);
          if (!exercise) return;
          const wasSelected = selected.has(id);
          draft.exercises = draft.exercises.filter((item) => String(item.exerciseId) !== id);
          if (wasSelected) selected.delete(id);
          else {
            draft.exercises.push({ exerciseId: exercise.id, name: exercise.name, sets: 3, reps: 10, restSec: 90 });
            selected.add(id);
            recordRecentExercise(exercise.id);
          }
          const row = add.closest('.exercise-picker-row');
          if (row) row.classList.toggle('is-selected', !wasSelected);
          add.setAttribute('aria-pressed', String(!wasSelected));
          const marker = add.querySelector('[data-selection-marker]');
          if (marker) marker.textContent = wasSelected ? '+' : '✓';
          renderSelectedBar();
        });
        const selectedList = $('#selectedExercisesList');
        if (selectedList) selectedList.addEventListener('click', (event) => {
          const remove = event.target.closest('[data-remove-exercise]');
          if (!remove) return;
          const id = String(remove.dataset.removeExercise);
          draft.exercises = draft.exercises.filter((item) => String(item.exerciseId) !== id);
          selected.delete(id);
          const row = results && results.querySelector(`[data-add-exercise="${id}"]`);
          if (row) {
            row.closest('.exercise-picker-row').classList.remove('is-selected');
            row.setAttribute('aria-pressed', 'false');
            const marker = row.querySelector('[data-selection-marker]');
            if (marker) marker.textContent = '+';
          }
          renderSelectedBar();
        });
        const generate = $('#generateRoutineBtn');
        if (generate) generate.addEventListener('click', () => {
          if (!draft.disciplines.length) {
            showToast('Selecciona al menos una disciplina.');
            return;
          }
          const params = readCoachParams(draft.disciplines);
          const missing = validateCoachParams(params);
          if (missing.length) {
            showToast(`Completa: ${missing.join(', ')}.`);
            return;
          }
          try {
            const proposal = generateCoachRoutine(params, state.profile);
            if (!proposal || !Array.isArray(proposal.exercises) || !proposal.exercises.length) {
              showToast('No hay ejercicios compatibles con las lesiones y disciplinas seleccionadas.');
              return;
            }
            draft.exercises = proposal.exercises.map((exercise) => ({
              exerciseId: exercise.exerciseId,
              name: exercise.name,
              sets: Number(exercise.sets) || 3,
              reps: Number(exercise.reps) || 10,
              restSec: Number(exercise.restSec) || 90,
              note: typeof exercise.note === 'string' ? exercise.note : ''
            }));
            coachRationale = proposal.rationale || '';
            coachSummary = proposal.summary || '';
            mode = 'manual';
            renderEditor();
          } catch (error) {
            console.error('[KRONOS routine]', error);
            showToast(`No se pudo generar la rutina: ${errorMessage(error)}`);
          }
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
          button.textContent = 'Guardando...';
          try {
            const payload = routinePayload(draft);
            const result = draft.id
              ? await state.client.from('routines').update(payload).eq('id', draft.id).eq('user_id', state.user.id).select('*').single()
              : await state.client.from('routines').insert(payload).select('*').single();
            if (result.error) {
              console.error('[KRONOS routine]', result.error);
              throw result.error;
            }
            if (!result.data || !result.data.id) {
              throw new Error('Supabase no devolvió la rutina creada.');
            }
            const saved = parseRoutine(result.data);
            const index = state.routines.findIndex((item) => item.id === saved.id);
            if (index >= 0) state.routines[index] = saved;
            else state.routines.unshift(saved);
            if (!draft.id) resetNewRoutineDraft();
            closeModal();
            renderWorkouts();
            renderHome();
            renderProgress();
            showToast('Rutina guardada en Supabase.', 'success');
          } catch (error) {
            console.error('[KRONOS routine]', error);
            showToast(`No se pudo guardar la rutina: ${errorMessage(error)}`);
          } finally {
            button.disabled = false;
            button.textContent = 'Guardar rutina';
          }
        });
      }, () => openCustomExerciseEditor(draft, renderEditor));
    }
    renderEditor();
  }

  function exerciseRow(exercise, selected) {
    const id = String(exercise.id);
    const isSelected = selected.has(id);
    return `<div class="picker-item exercise-picker-row ${isSelected ? 'is-selected' : ''}">
      ${exerciseMediaHtml(exercise, 'exercise-media exercise-media--small')}
      <button class="exercise-picker-row__add" type="button" data-add-exercise="${escapeHtml(id)}" aria-pressed="${isSelected ? 'true' : 'false'}"><span>${escapeHtml(exercise.name)}<small>${escapeHtml(exercise.discipline)} · ${escapeHtml(exercise.muscle)}</small></span><span data-selection-marker aria-hidden="true">${isSelected ? '✓' : '+'}</span></button>
      <button class="icon-btn" type="button" data-info-exercise="${escapeHtml(id)}" aria-label="Ver detalles">(i)</button>
    </div>`;
  }

  function recentExerciseIds() {
    try {
      const value = JSON.parse(localStorage.getItem('kronos_recent_exercises') || '[]');
      return Array.isArray(value) ? value : [];
    } catch {
      localStorage.removeItem('kronos_recent_exercises');
      return [];
    }
  }

  function recordRecentExercise(exerciseId) {
    const recent = recentExerciseIds().filter((id) => id !== exerciseId);
    recent.unshift(exerciseId);
    localStorage.setItem('kronos_recent_exercises', JSON.stringify(recent.slice(0, 10)));
  }

  function startWorkout(routine) {
    const restored = restoreDraftSession();
    if (restored && restored.routineId === routine.id) {
      state.activeWorkout = restored;
    } else {
      state.activeWorkout = {
        routineId: routine.id || null,
        name: routine.name,
        startedAt: new Date().toISOString(),
        durationSeconds: 0,
        exercises: routine.exercises.map((item, index) => {
          const exercise = state.exercises.find((entry) => entry.id === item.exerciseId);
          const blockCount = workoutBlockCount(item, exercise);
          return {
            exerciseId: item.exerciseId,
            name: exerciseName(item.exerciseId),
            reps: item.reps || 10,
            sets: Array.from({ length: blockCount }, (_, setIndex) =>
              Object.assign(defaultSetForMode(exercise, item), { setNumber: setIndex + 1 })),
            restSec: item.restSec || 90,
            note: '',
            superserie: null,
            order: index
          };
        })
      };
    }
    state.workoutStartedAt = state.activeWorkout.startedAt;
    saveDraftSession();
    renderActiveWorkout();
    $('#activeWorkoutOverlay').classList.remove('hidden');
    $('#minimizedWorkoutBar').classList.add('hidden');
    startWorkoutClock();
  }

  function startWorkoutClock() {
    if (state.activeWorkoutTimer) window.clearInterval(state.activeWorkoutTimer);
    if (state.activeWorkout && state.activeWorkout.pausedAt) return;
    state.activeWorkoutTimer = window.setInterval(() => {
      if (!state.activeWorkout) return;
      state.activeWorkout.durationSeconds = Math.max(0, Math.round((Date.now() - Date.parse(state.activeWorkout.startedAt)) / 1000));
      $('#activeDurationVal').textContent = formatDuration(state.activeWorkout.durationSeconds);
      saveDraftSession();
    }, 1000);
  }

  function formatDuration(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return [hours, minutes, secs].map((value) => String(value).padStart(2, '0')).join(':');
  }

  function exerciseTrackingMode(exercise) {
    return window.getExerciseTrackingMode ? window.getExerciseTrackingMode(exercise) : 'strength';
  }

  function isContinuousCardioExercise(exercise) {
    const text = `${exercise && exercise.name || ''} ${exercise && exercise.cardioSubmode || ''}`.toLowerCase();
    return /rodaje continuo|fondo continuo|recuperaci[oó]n activa|caminata r[aá]pida constante|ritmo constante|zona 2|cadencia|el[ií]ptica|caminata suave|tempo|caminata|inclinaci[oó]n/.test(text);
  }

  function isMetersCardioExercise(exercise) {
    const text = `${exercise && exercise.name || ''} ${exercise && exercise.cardioSubmode || ''}`.toLowerCase();
    return exerciseTrackingMode(exercise) === 'cardio_distance'
      && /series|intervalos|cuesta|pista|metros/.test(text);
  }

  function isErgMetersExercise(exercise) {
    const text = `${exercise && exercise.name || ''} ${exercise && exercise.equipment || ''}`.toLowerCase();
    return /remo|skierg/.test(text);
  }

  function isWalkingTreadmillExercise(exercise) {
    const text = `${exercise && exercise.name || ''} ${exercise && exercise.equipment || ''}`.toLowerCase();
    return /cinta|inclinaci[oó]n|pendiente/.test(text);
  }

  function trackingFields(exercise) {
    const mode = exerciseTrackingMode(exercise);
    if (mode === 'bodyweight_reps') {
      return [
        { key: 'weight', label: '+KG', placeholder: '+kg', step: '0.5' },
        { key: 'reps', label: 'REPS', placeholder: 'reps', step: '1' }
      ];
    }
    if (mode === 'timed_hold') {
      return [
        { key: 'seconds', label: 'SEG', placeholder: 'seg', step: '1' },
        { key: 'weight', label: '+KG', placeholder: '+kg', step: '0.5' }
      ];
    }
    if (mode === 'cardio_distance') {
      return [
        { key: 'distance', label: isMetersCardioExercise(exercise) ? 'M' : 'KM', placeholder: isMetersCardioExercise(exercise) ? 'm' : 'km', step: '0.1' },
        { key: 'durationMin', label: 'MIN', placeholder: 'min', step: '0.1' }
      ];
    }
    if (mode === 'walking') {
      const optional = isWalkingTreadmillExercise(exercise)
        ? { key: 'incline', label: '% INCL.', placeholder: '%', step: '0.5' }
        : { key: 'steps', label: 'PASOS', placeholder: 'pasos', step: '1' };
      return [
        { key: 'distance', label: 'KM', placeholder: 'km', step: '0.1' },
        { key: 'durationMin', label: 'MIN', placeholder: 'min', step: '0.1' },
        optional
      ];
    }
    if (mode === 'swim') {
      return [
        { key: 'meters', label: 'M', placeholder: 'm', step: '1' },
        { key: 'duration', label: 'TIEMPO', placeholder: 'MM:SS', step: '1' }
      ];
    }
    if (mode === 'erg') {
      return [
        { key: 'durationMin', label: 'MIN', placeholder: 'min', step: '0.1' },
        isErgMetersExercise(exercise)
          ? { key: 'meters', label: 'M', placeholder: 'm', step: '1' }
          : { key: 'calories', label: 'KCAL', placeholder: 'kcal', step: '1' }
      ];
    }
    if (mode === 'combat') {
      return [
        { key: 'duration', label: 'MIN', placeholder: '3:00', step: '1' },
        { key: 'rpe', label: 'RPE', placeholder: '1–10', step: '1' }
      ];
    }
    return [
      { key: 'weight', label: 'KG', placeholder: 'kg', step: '0.5' },
      { key: 'reps', label: 'REPS', placeholder: 'reps', step: '1' }
    ];
  }

  function trackingSubtitle(exercise, item) {
    const mode = exerciseTrackingMode(exercise);
    if (mode === 'bodyweight_reps') return `REPS · ${escapeHtml(item.reps || 10)}`;
    if (mode === 'timed_hold') return 'ISOMÉTRICO · SEG';
    if (mode === 'cardio_distance') return 'DISTANCIA · TIEMPO';
    if (mode === 'walking') return 'CAMINATA · KM / MIN';
    if (mode === 'swim') return 'METROS · TIEMPO';
    if (mode === 'erg') return isErgMetersExercise(exercise) ? 'MIN · M' : 'MIN · KCAL';
    if (mode === 'combat') return 'ASALTOS · 3:00';
    return `RANGO REP · ${escapeHtml(item.reps || 10)}`;
  }

  function defaultSetForMode(exercise, item) {
    const mode = exerciseTrackingMode(exercise);
    if (mode === 'bodyweight_reps') return { setNumber: 1, weight: '', reps: item.reps || 10, completed: false };
    if (mode === 'timed_hold') return { setNumber: 1, seconds: '', weight: '', completed: false };
    if (mode === 'cardio_distance') return { setNumber: 1, distance: '', durationMin: '', completed: false };
    if (mode === 'walking') {
      return isWalkingTreadmillExercise(exercise)
        ? { setNumber: 1, distance: '', durationMin: '', incline: '', completed: false }
        : { setNumber: 1, distance: '', durationMin: '', steps: '', completed: false };
    }
    if (mode === 'swim') return { setNumber: 1, meters: '', duration: '', completed: false };
    if (mode === 'erg') {
      return isErgMetersExercise(exercise)
        ? { setNumber: 1, durationMin: '', meters: '', completed: false }
        : { setNumber: 1, durationMin: '', calories: '', completed: false };
    }
    if (mode === 'combat') return { setNumber: 1, duration: '3:00', rpe: '', completed: false };
    return { setNumber: 1, weight: '', reps: item.reps || 10, completed: false };
  }

  function workoutBlockCount(item, exercise) {
    if (Number(item.blocks) > 0) return Number(item.blocks);
    if (isContinuousCardioExercise(exercise) && !item.blocks) return 1;
    return Math.max(1, Number(item.sets) || 3);
  }

  function renderActiveWorkout() {
    const workout = state.activeWorkout;
    if (!workout) return;
    $('#activeWorkoutNameInput').value = workout.name;
    $('#activeDurationVal').textContent = formatDuration(workout.durationSeconds || 0);
    $('#togglePauseWorkoutBtn').textContent = workout.pausedAt ? '▶' : '⏸';
    $('#activeExercisesContainer').innerHTML = workout.exercises.map((item, exerciseIndex) => {
      const exercise = state.exercises.find((entry) => entry.id === item.exerciseId);
      const superLabel = item.superserie ? `A${item.superserieIndex || 1}` : '';
      const lastRecord = lastExerciseRecord(item.exerciseId);
      const fields = trackingFields(exercise || { name: item.name });
      const setLabel = exerciseTrackingMode(exercise || { name: item.name }) === 'combat' ? 'R' : '';
      const header = fields.map((field) => `<span>${escapeHtml(field.label)}</span>`).join('');
      return `<article class="glass-card active-exercise-card" data-exercise-index="${exerciseIndex}">
        <div class="active-exercise-card__head">
          ${exerciseMediaHtml(exercise || { name: item.name, muscle: 'Full Body' }, 'exercise-media')}
          <div><h3>${escapeHtml(item.name)} ${superLabel ? `<span class="badge badge-emerald">${superLabel}</span>` : ''}</h3><span class="section-subtitle">${trackingSubtitle(exercise || { name: item.name }, item)} · Último registro: ${escapeHtml(lastRecord || '—')}</span></div>
          <button class="icon-btn" type="button" data-workout-info="${exerciseIndex}" aria-label="Ver cómo se hace el ejercicio">(i)</button>
          <button class="icon-btn" type="button" data-workout-action="${exerciseIndex}" aria-label="Acciones del ejercicio">⋮</button>
        </div>
        <div class="workout-pills">
          <button class="filter-pill" type="button" data-rest-exercise="${exerciseIndex}">Descanso · ${formatDuration(item.restSec || 90)}</button>
          <button class="filter-pill" type="button" data-note-exercise="${exerciseIndex}">Nota · ${item.note ? 'Editada' : 'Añadir'}</button>
        </div>
        <div class="active-set-columns" style="--field-count:${fields.length}"><span></span>${header}<span></span></div>
        <div class="active-sets">${item.sets.map((set, setIndex) => {
          const inputs = fields.map((field) => `<input class="input-field" type="${field.key === 'duration' ? 'text' : 'number'}" step="${escapeHtml(field.step)}" data-workout-field="${escapeHtml(field.key)}" data-workout-index="${exerciseIndex}-${setIndex}" value="${escapeHtml(set[field.key])}" placeholder="${escapeHtml(field.placeholder)}" ${field.key === 'duration' ? 'inputmode="numeric"' : ''}>`).join('');
          const pace = exerciseTrackingMode(exercise || { name: item.name }) === 'cardio_distance'
            ? `<span class="active-set-pace" data-pace-index="${exerciseIndex}-${setIndex}"></span>`
            : '';
          return `<div class="active-set-row ${set.completed ? 'completed' : ''}" style="--field-count:${fields.length}">
            <span>${setLabel}${setIndex + 1}</span>
            ${inputs}
            <button class="set-check" type="button" data-workout-set="${exerciseIndex}-${setIndex}" aria-label="Marcar bloque">${set.completed ? '✓' : ''}</button>
            ${pace}
          </div>`;
        }).join('')}</div>
      </article>`;
    }).join('');
    updatePaceElements();
    updateWorkoutMetrics();
  }

  function lastExerciseRecord(exerciseId) {
    const log = state.logs.find((entry) => workoutSets(entry).some((set) =>
      (set.exercise_id || set.exerciseId) === exerciseId));
    if (!log) return null;
    const sets = workoutSets(log).filter((entry) => (entry.exercise_id || entry.exerciseId) === exerciseId);
    const set = sets[0];
    if (!set) return null;
    const exercise = state.exercises.find((entry) => entry.id === exerciseId);
    const mode = exerciseTrackingMode(exercise || { name: set.exercise_name });
    const weight = Number(set.weight_kg || set.kg) || 0;
    const reps = Number(set.reps) || 0;
    if (mode === 'bodyweight_reps') return `${weight > 0 ? `+${weight} kg × ` : ''}${reps} reps`;
    if (mode === 'timed_hold') return `${Number(set.seconds) || 0} seg${weight > 0 ? ` · +${weight} kg` : ''}`;
    if (mode === 'cardio_distance') {
      const distance = Number(set.distance) || 0;
      const duration = Number(set.duration_min || set.durationMin) || 0;
      const unit = set.unit || (isMetersCardioExercise(exercise) ? 'm' : 'km');
      return `${distance.toLocaleString('es-ES', { maximumFractionDigits: 1 })} ${unit} · ${duration} min`;
    }
    if (mode === 'walking') {
      const distance = Number(set.distance) || 0;
      const duration = Number(set.duration_min || set.durationMin) || 0;
      const optional = set.incline ? `${set.incline}% incl.` : (set.steps ? `${set.steps} pasos` : '');
      return `${distance.toLocaleString('es-ES', { maximumFractionDigits: 1 })} km · ${duration} min${optional ? ` · ${optional}` : ''}`;
    }
    if (mode === 'swim') return `${Number(set.meters) || 0} m · ${set.duration || '0:00'}`;
    if (mode === 'erg') {
      const duration = Number(set.duration_min || set.durationMin) || 0;
      return isErgMetersExercise(exercise)
        ? `${duration} min · ${Number(set.meters) || 0} m`
        : `${duration} min · ${Number(set.calories) || 0} kcal`;
    }
    if (mode === 'combat') return `${sets.length}×${set.duration || '3:00'}${set.rpe ? ` · RPE ${set.rpe}` : ''}`;
    return `${weight} kg × ${reps}`;
  }

  function updatePaceElements() {
    if (!state.activeWorkout) return;
    $$('[data-pace-index]').forEach((element) => {
      const [exerciseIndex, setIndex] = element.dataset.paceIndex.split('-').map(Number);
      const set = state.activeWorkout.exercises[exerciseIndex].sets[setIndex];
      const distance = Number(set.distance) || 0;
      const duration = Number(set.durationMin) || 0;
      element.textContent = distance > 0 && duration > 0
        ? `Ritmo ${Math.round((duration / distance) * 10) / 10} min/km`
        : '';
    });
  }

  function updateWorkoutMetrics() {
    const workout = state.activeWorkout;
    if (!workout) return;
    const sets = workout.exercises.flatMap((exercise) => exercise.sets);
    const completed = sets.filter((set) => set.completed);
    const completedByExercise = workout.exercises.map((item) => ({
      exercise: state.exercises.find((entry) => entry.id === item.exerciseId),
      completed: item.sets.filter((set) => set.completed)
    }));
    const hasStrength = completedByExercise.some(({ exercise, completed: exerciseSets }) =>
      exerciseTrackingMode(exercise || {}) === 'strength' && exerciseSets.length);
    const hasWeightedBodyweight = completedByExercise.some(({ exercise, completed: exerciseSets }) =>
      exerciseTrackingMode(exercise || {}) === 'bodyweight_reps'
      && exerciseSets.some((set) => Number(set.weight) > 0));
    const hasLoad = hasStrength || hasWeightedBodyweight;
    const allCombat = workout.exercises.length > 0 && workout.exercises.every((item) =>
      exerciseTrackingMode(state.exercises.find((entry) => entry.id === item.exerciseId) || {}) === 'combat');
    const allCardio = workout.exercises.length > 0 && workout.exercises.every((item) =>
      ['cardio_distance', 'walking', 'swim', 'erg'].includes(
        exerciseTrackingMode(state.exercises.find((entry) => entry.id === item.exerciseId) || {})));
    const allBodyweight = workout.exercises.length > 0 && workout.exercises.every((item) =>
      exerciseTrackingMode(state.exercises.find((entry) => entry.id === item.exerciseId) || {}) === 'bodyweight_reps');
    const allTimedHold = workout.exercises.length > 0 && workout.exercises.every((item) =>
      exerciseTrackingMode(state.exercises.find((entry) => entry.id === item.exerciseId) || {}) === 'timed_hold');

    if (hasLoad) {
      const volume = completedByExercise.reduce((total, { exercise, completed: exerciseSets }) => {
        const mode = exerciseTrackingMode(exercise || {});
        if (mode !== 'strength' && mode !== 'bodyweight_reps') return total;
        return total + exerciseSets.reduce((sum, set) =>
          sum + (Number(set.weight) || 0) * (Number(set.reps) || 0), 0);
      }, 0);
      $('#activeVolumeLabel').textContent = 'Volumen';
      $('#activeVolumeVal').textContent = `${Math.round(volume * 10) / 10} kg`;
      $('#activeSetsLabel').textContent = 'Series';
    } else if (allCombat) {
      $('#activeVolumeLabel').textContent = 'Asaltos';
      $('#activeVolumeVal').textContent = `${completedByExercise.reduce((sum, entry) => sum + entry.completed.length, 0)}`;
      $('#activeSetsLabel').textContent = 'Series';
    } else if (allCardio) {
      const distances = completedByExercise.flatMap(({ exercise, completed: exerciseSets }) => {
        const mode = exerciseTrackingMode(exercise || {});
        if (mode === 'walking') return exerciseSets.map((set) => ({ km: Number(set.distance) || 0 }));
        if (mode === 'cardio_distance') {
          return exerciseSets.map((set) => isMetersCardioExercise(exercise)
            ? { m: Number(set.distance) || 0 }
            : { km: Number(set.distance) || 0 });
        }
        if (mode === 'swim') return exerciseSets.map((set) => ({ m: Number(set.meters) || 0 }));
        if (mode === 'erg') return exerciseSets.map((set) => ({ m: Number(set.meters) || 0 }));
        return [];
      });
      const meters = distances.reduce((sum, entry) => sum + (entry.m || 0), 0);
      const kilometers = distances.reduce((sum, entry) => sum + (entry.km || 0), 0);
      $('#activeVolumeLabel').textContent = 'Distancia';
      $('#activeVolumeVal').textContent = meters > 0
        ? `${meters.toLocaleString('es-ES', { maximumFractionDigits: 0 })} m`
        : `${Math.round(kilometers * 10) / 10} km`;
      $('#activeSetsLabel').textContent = 'Bloques';
    } else if (allBodyweight) {
      const reps = completedByExercise.reduce((sum, entry) =>
        sum + entry.completed.reduce((setSum, set) => setSum + (Number(set.reps) || 0), 0), 0);
      $('#activeVolumeLabel').textContent = 'Reps';
      $('#activeVolumeVal').textContent = `${reps}`;
      $('#activeSetsLabel').textContent = 'Series';
    } else if (allTimedHold) {
      const seconds = completedByExercise.reduce((sum, entry) =>
        sum + entry.completed.reduce((setSum, set) => setSum + (Number(set.seconds) || 0), 0), 0);
      $('#activeVolumeLabel').textContent = 'Tiempo';
      $('#activeVolumeVal').textContent = `${seconds} seg`;
      $('#activeSetsLabel').textContent = 'Bloques';
    } else {
      $('#activeVolumeLabel').textContent = 'Volumen';
      $('#activeVolumeVal').textContent = '0 kg';
      $('#activeSetsLabel').textContent = 'Series';
    }
    $('#activeSetsVal').textContent = `${completed.length} / ${sets.length}`;
    updatePaceElements();
  }

  function openWorkoutActionSheet(exerciseIndex) {
    openModal('Acciones del ejercicio', `
      <div class="card-stack">
        <button class="btn btn-secondary btn-block" type="button" data-sheet-action="up">Reordenar · Subir</button>
        <button class="btn btn-secondary btn-block" type="button" data-sheet-action="down">Reordenar · Bajar</button>
        <button class="btn btn-secondary btn-block" type="button" data-sheet-action="replace">Reemplazar Ejercicio</button>
        <button class="btn btn-secondary btn-block" type="button" data-sheet-action="superserie">Agregar a Superserie</button>
        <button class="btn btn-ghost-danger btn-block" type="button" data-sheet-action="delete">Eliminar Ejercicio</button>
      </div>`,
      '', () => {
        $$('[data-sheet-action]').forEach((button) => button.addEventListener('click', () => {
          const action = button.dataset.sheetAction;
          if (action === 'up' || action === 'down') {
            const target = action === 'up' ? exerciseIndex - 1 : exerciseIndex + 1;
            if (target >= 0 && target < state.activeWorkout.exercises.length) {
              const item = state.activeWorkout.exercises.splice(exerciseIndex, 1)[0];
              state.activeWorkout.exercises.splice(target, 0, item);
            }
          } else if (action === 'delete') {
            if (window.confirm('¿Eliminar este ejercicio del entreno?')) state.activeWorkout.exercises.splice(exerciseIndex, 1);
          } else if (action === 'superserie') {
            const current = state.activeWorkout.exercises[exerciseIndex];
            const next = state.activeWorkout.exercises[exerciseIndex + 1];
            current.superserie = current.superserie || 1;
            current.superserieIndex = current.superserieIndex || 1;
            if (next) {
              next.superserie = current.superserie;
              next.superserieIndex = 2;
            }
          } else if (action === 'replace') {
            closeModal();
            openEquivalentExerciseSelector(exerciseIndex);
            return;
          }
          closeModal();
          saveDraftSession();
          renderActiveWorkout();
        }));
      });
  }

  function openEquivalentExerciseSelector(exerciseIndex) {
    const current = state.activeWorkout.exercises[exerciseIndex];
    const source = state.exercises.find((item) => item.id === current.exerciseId);
    let search = '';
    let equipment = '';
    let muscle = source && source.muscle;
    function render() {
      const equivalents = state.exercises.filter((item) =>
        item.muscle === (source && source.muscle) &&
        (!equipment || item.equipment === equipment) &&
        (!muscle || item.muscle === muscle) &&
        (!search || `${item.name} ${item.equipment} ${item.muscle}`.toLowerCase().includes(search.toLowerCase())));
      const recent = recentExerciseIds().map((id) => state.exercises.find((item) => item.id === id)).filter(Boolean).slice(0, 4);
      openModal('Reemplazar ejercicio', `
        <input id="replaceExerciseSearch" class="input-field" type="search" value="${escapeHtml(search)}" placeholder="Buscar por ejercicio, grupo o equipo">
        <div class="selector-filter-row">
          <select id="replaceEquipmentFilter" class="input-field select-field"><option value="">Todo el Equipamiento</option>${Array.from(new Set(state.exercises.map((item) => item.equipment))).sort().map((item) => `<option ${equipment === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}</select>
          <select id="replaceMuscleFilter" class="input-field select-field"><option value="">Todos los Músculos</option>${DEFAULTS.MUSCLE_GROUPS.map((item) => `<option ${muscle === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}</select>
        </div>
        <h4 class="section-title">Ejercicios recomendados</h4><div class="card-stack">${equivalents.map((exercise) =>
          `<button class="picker-item" type="button" data-replace-exercise="${escapeHtml(exercise.id)}">${exerciseMediaHtml(exercise, 'exercise-media exercise-media--small')}<span>${escapeHtml(exercise.name)}</span></button>`
        ).join('') || '<div class="empty-state">Sin equivalentes con estos filtros.</div>'}</div>
        <h4 class="section-title">Ejercicios Recientes</h4><div class="card-stack">${recent.map((exercise) =>
          `<button class="picker-item" type="button" data-replace-exercise="${escapeHtml(exercise.id)}">${exerciseMediaHtml(exercise, 'exercise-media exercise-media--small')}<span>${escapeHtml(exercise.name)}</span></button>`
        ).join('') || '<div class="empty-state">Aún no hay recientes.</div>'}</div>`, '', () => {
          $('#replaceExerciseSearch').addEventListener('input', (event) => {
            search = event.target.value;
            render();
          });
          $('#replaceEquipmentFilter').addEventListener('change', (event) => {
            equipment = event.target.value;
            render();
          });
          $('#replaceMuscleFilter').addEventListener('change', (event) => {
            muscle = event.target.value;
            render();
          });
          $$('[data-replace-exercise]').forEach((button) => button.addEventListener('click', () => {
            const replacement = state.exercises.find((item) => item.id === button.dataset.replaceExercise);
            if (!replacement) return;
            state.activeWorkout.exercises[exerciseIndex].exerciseId = replacement.id;
            state.activeWorkout.exercises[exerciseIndex].name = replacement.name;
            state.activeWorkout.exercises[exerciseIndex].sets =
              state.activeWorkout.exercises[exerciseIndex].sets.map((set, setIndex) =>
                Object.assign(defaultSetForMode(replacement, { reps: 10 }), { setNumber: setIndex + 1 }));
            recordRecentExercise(replacement.id);
            closeModal();
            saveDraftSession();
            renderActiveWorkout();
          }));
        });
      }
      render();
  }

  function openAddExerciseToWorkout() {
    openModal('Añadir ejercicio', `<div class="card-stack">${state.exercises.map((exercise) =>
      `<button class="picker-item" type="button" data-add-live-exercise="${escapeHtml(exercise.id)}">${exerciseMediaHtml(exercise, 'exercise-media exercise-media--small')}<span>${escapeHtml(exercise.name)}</span></button>`
    ).join('')}</div>`, '', () => {
      $$('[data-add-live-exercise]').forEach((button) => button.addEventListener('click', () => {
        const exercise = state.exercises.find((item) => item.id === button.dataset.addLiveExercise);
        if (!exercise || !state.activeWorkout) return;
        state.activeWorkout.exercises.push({
          exerciseId: exercise.id,
          name: exercise.name,
          reps: 10,
          sets: [Object.assign(defaultSetForMode(exercise, { reps: 10 }), { setNumber: 1 })],
          restSec: 90,
          note: '',
          superserie: null,
          order: state.activeWorkout.exercises.length
        });
        closeModal();
        saveDraftSession();
        renderActiveWorkout();
      }));
    });
  }

  async function finishActiveWorkout() {
    if (!state.activeWorkout) return;
    if (!window.confirm('¿Guardar esta sesión en Supabase y terminar?')) return;
    const sets = [];
    let totalVolume = 0;
    state.activeWorkout.exercises.forEach((exercise) => {
      const exerciseDefinition = state.exercises.find((entry) => entry.id === exercise.exerciseId);
      const mode = exerciseTrackingMode(exerciseDefinition || { name: exercise.name });
      exercise.sets.forEach((set, setIndex) => {
        if (!set.completed) return;
        const entry = {
          exercise_id: exercise.exerciseId,
          exercise_name: exercise.name,
          set_number: setIndex + 1,
          tracking_mode: mode
        };
        if (mode === 'strength' || mode === 'bodyweight_reps') {
          entry.weight_kg = Number(set.weight) || 0;
          entry.reps = Number(set.reps) || 0;
          if (mode === 'strength') totalVolume += entry.weight_kg * entry.reps;
          else if (entry.weight_kg > 0) totalVolume += entry.weight_kg * entry.reps;
        } else if (mode === 'timed_hold') {
          entry.seconds = Number(set.seconds) || 0;
          entry.weight_kg = Number(set.weight) || 0;
        } else if (mode === 'cardio_distance') {
          entry.distance = Number(set.distance) || 0;
          entry.duration_min = Number(set.durationMin) || 0;
          entry.unit = isMetersCardioExercise(exerciseDefinition) ? 'm' : 'km';
        } else if (mode === 'walking') {
          entry.distance = Number(set.distance) || 0;
          entry.duration_min = Number(set.durationMin) || 0;
          entry.incline = Number(set.incline) || 0;
          entry.steps = Number(set.steps) || 0;
        } else if (mode === 'swim') {
          entry.meters = Number(set.meters) || 0;
          entry.duration = set.duration || '';
        } else if (mode === 'erg') {
          entry.duration_min = Number(set.durationMin) || 0;
          if (isErgMetersExercise(exerciseDefinition)) entry.meters = Number(set.meters) || 0;
          else entry.calories = Number(set.calories) || 0;
        } else if (mode === 'combat') {
          entry.duration = set.duration || '3:00';
          entry.rpe = Number(set.rpe) || 0;
        }
        sets.push(entry);
      });
    });
    if (!sets.length) {
      showToast('Marca al menos una serie antes de terminar.');
      return;
    }
    const completedAt = new Date().toISOString();
    const log = {
      user_id: state.user.id,
      routine_id: state.activeWorkout.routineId,
      name: state.activeWorkout.name,
      started_at: state.activeWorkout.startedAt,
      completed_at: completedAt,
      duration_seconds: Math.max(1, Math.round((Date.parse(completedAt) - Date.parse(state.activeWorkout.startedAt)) / 1000)),
      exercises: sets,
      total_sets: sets.length,
      total_volume: Math.round(totalVolume * 10) / 10
    };
    try {
      const result = await state.client.from('workout_logs').insert(log).select('*').single();
      if (result.error) throw result.error;
      state.logs.unshift(result.data);
      localStorage.removeItem('kronos_active_workout');
      window.clearInterval(state.activeWorkoutTimer);
      state.activeWorkoutTimer = null;
      state.activeWorkout = null;
      $('#activeWorkoutOverlay').classList.add('hidden');
      renderWorkouts();
      renderHome();
      showToast('Sesión guardada en el historial.', 'success');
    } catch (error) {
      showToast(`No se pudo guardar la sesión: ${errorMessage(error)}`);
    }
  }

  function startRestTimer(seconds) {
    if (state.restTimer) window.clearInterval(state.restTimer);
    let remaining = Number(seconds) || 90;
    $('#restTimerBar').classList.remove('hidden');
    const update = () => {
      $('#restTimerClock').textContent = formatDuration(remaining).slice(3);
      if (remaining <= 0) {
        window.clearInterval(state.restTimer);
        state.restTimer = null;
        if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
        $('#restTimerBar').classList.add('is-complete');
        window.setTimeout(() => $('#restTimerBar').classList.remove('is-complete'), 900);
      }
      remaining -= 1;
    };
    update();
    state.restTimer = window.setInterval(update, 1000);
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

  async function deleteWorkoutLog(log) {
    if (!window.confirm(`¿Eliminar el registro "${log.name || log.routine_name || 'Entrenamiento'}"?`)) return;
    const result = await state.client.from('workout_logs').delete().eq('id', log.id).eq('user_id', state.user.id);
    if (result.error) throw result.error;
    state.logs = state.logs.filter((item) => item.id !== log.id);
    renderWorkouts();
    renderHome();
    renderProgress();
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
      authScreen.classList.add('hidden');
      appRoot.classList.remove('hidden');
      switchTab('inicio');
      restoreActiveWorkoutDraft();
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
    document.addEventListener('error', (event) => {
      const image = event.target;
      if (!image || image.tagName !== 'IMG' || !image.dataset.fallback) return;
      image.onerror = null;
      image.src = image.dataset.fallback;
      image.dataset.fallback = '';
    }, true);
    ['#loginForm', '#registerForm'].forEach((selector) => {
      $(selector).addEventListener('invalid', () => {
        showAuthFeedback('Revisa los campos marcados e inténtalo de nuevo.', true);
      }, true);
    });
    $('#authTabLogin').addEventListener('click', () => setAuthMode('login'));
    $('#authTabRegister').addEventListener('click', () => setAuthMode('register'));
    $$('[data-password-toggle]').forEach((button) => button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Ocultar' : 'Mostrar';
      button.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    }));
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

    const bottomNav = $('.bottom-nav');
    if (bottomNav) bottomNav.addEventListener('click', (event) => {
      const button = event.target.closest('.nav-item');
      if (button && button.dataset.tab) switchTab(button.dataset.tab);
    });
    const progressView = $('#viewProgreso');
    if (progressView) progressView.addEventListener('click', (event) => {
      const range = event.target.closest('[data-progress-range]');
      if (range) {
        state.progressRange = Number(range.dataset.progressRange) === 30 ? 30 : 7;
        $$('.seg-btn[data-progress-range]', progressView).forEach((button) =>
          button.classList.toggle('active', button === range));
        renderProgressMuscleMap();
      }
      const strength = event.target.closest('[data-progress-strength]');
      if (strength) {
        state.progressStrengthMetric = strength.dataset.progressStrength === 'epley' ? 'epley' : 'weight';
        renderProgressChart();
      }
      const filter = event.target.closest('[data-progress-pr-filter]');
      if (filter) {
        state.progressPrFilter = filter.dataset.progressPrFilter;
        $$('.seg-btn[data-progress-pr-filter]', progressView).forEach((button) =>
          button.classList.toggle('active', button === filter));
        renderProgressPrs();
      }
    });
    const progressSelect = $('#progressExerciseSelect');
    if (progressSelect) progressSelect.addEventListener('change', () => {
      state.progressExerciseId = progressSelect.value;
      renderProgressChart();
    });
    const profileBadge = $('#activeProfileBadge');
    if (profileBadge) profileBadge.addEventListener('click', () => switchTab('perfil'));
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
    $('#startLiveWorkoutBtn').addEventListener('click', () => startWorkout({
      id: null,
      name: 'Entreno en vivo',
      exercises: []
    }));
    $('#routinesList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const routine = state.routines.find((item) => item.id === button.dataset.id);
      if (!routine) return;
      if (button.dataset.action === 'start-routine') startWorkout(routine);
      if (button.dataset.action === 'edit-routine') openRoutineEditor(routine);
      if (button.dataset.action === 'duplicate-routine') duplicateRoutine(routine).catch((error) => {
        console.error('[KRONOS routine]', error);
        showToast(`No se pudo duplicar: ${errorMessage(error)}`);
      });
      if (button.dataset.action === 'delete-routine') deleteRoutine(routine).catch((error) => {
        console.error('[KRONOS routine]', error);
        showToast(`No se pudo eliminar: ${errorMessage(error)}`);
      });
    });
    $('#workoutLogsList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-action="delete-log"]');
      if (!button) return;
      const log = state.logs.find((item) => item.id === button.dataset.id);
      if (!log) return;
      deleteWorkoutLog(log).catch((error) => {
        console.error('[KRONOS workout-log]', error);
        showToast(`No se pudo eliminar: ${errorMessage(error)}`);
      });
    });
    $('#modalCloseBtn').addEventListener('click', closeModal);
    $('#modalBackdrop').addEventListener('click', (event) => {
      if (event.target === $('#modalBackdrop')) closeModal();
    });

    $('#activeWorkoutNameInput').addEventListener('input', (event) => {
      if (!state.activeWorkout) return;
      state.activeWorkout.name = event.target.value;
      saveDraftSession();
    });
    $('#activeExercisesContainer').addEventListener('input', (event) => {
      if (!state.activeWorkout) return;
      const field = event.target.dataset.workoutField;
      const index = event.target.dataset.workoutIndex;
      if (!field || !index) return;
      const [exerciseIndex, setIndex] = index.split('-').map(Number);
      state.activeWorkout.exercises[exerciseIndex].sets[setIndex][field] = event.target.value;
      saveDraftSession();
      updateWorkoutMetrics();
    });
    $('#activeExercisesContainer').addEventListener('click', (event) => {
      const action = event.target.closest('[data-workout-action]');
      const infoButton = event.target.closest('[data-workout-info]');
      const setButton = event.target.closest('[data-workout-set]');
      const restButton = event.target.closest('[data-rest-exercise]');
      const noteButton = event.target.closest('[data-note-exercise]');
      if (action) openWorkoutActionSheet(Number(action.dataset.workoutAction));
      if (infoButton) {
        const exerciseIndex = Number(infoButton.dataset.workoutInfo);
        const item = state.activeWorkout.exercises[exerciseIndex];
        const exercise = state.exercises.find((entry) => entry.id === item.exerciseId);
        openExerciseInfo(exercise || { name: item.name, muscle: 'Full Body', equipment: '—', primaryMuscle: 'core', secondaryMuscles: [], steps: [] });
      }
      if (setButton) {
        const [exerciseIndex, setIndex] = setButton.dataset.workoutSet.split('-').map(Number);
        const set = state.activeWorkout.exercises[exerciseIndex].sets[setIndex];
        set.completed = !set.completed;
        saveDraftSession();
        renderActiveWorkout();
        if (set.completed) startRestTimer(state.activeWorkout.exercises[exerciseIndex].restSec || 90);
      }
      if (restButton) {
        const exerciseIndex = Number(restButton.dataset.restExercise);
        openModal('Configurar descanso', `<label class="form-label">Segundos<input id="restSecondsInput" class="input-field" type="number" min="15" max="600" value="${state.activeWorkout.exercises[exerciseIndex].restSec || 90}"></label>`,
          '<button id="saveRestSeconds" class="btn btn-primary btn-block" type="button">Guardar y empezar</button>', () => {
            $('#saveRestSeconds').addEventListener('click', () => {
              const seconds = Number($('#restSecondsInput').value) || 90;
              state.activeWorkout.exercises[exerciseIndex].restSec = seconds;
              closeModal();
              saveDraftSession();
              renderActiveWorkout();
              startRestTimer(seconds);
            });
          });
      }
      if (noteButton) {
        const exerciseIndex = Number(noteButton.dataset.noteExercise);
        const note = window.prompt('Nota del ejercicio', state.activeWorkout.exercises[exerciseIndex].note || '');
        if (note !== null) {
          state.activeWorkout.exercises[exerciseIndex].note = note.slice(0, 240);
          saveDraftSession();
          renderActiveWorkout();
        }
      }
    });
    $('#finishWorkoutBtn').addEventListener('click', finishActiveWorkout);
    $('#addExerciseToWorkoutBtn').addEventListener('click', openAddExerciseToWorkout);
    $('#minimizeWorkoutBtn').addEventListener('click', () => {
      $('#activeWorkoutOverlay').classList.add('hidden');
      $('#minimizedWorkoutBar').classList.remove('hidden');
    });
    $('#resumeWorkoutBarBtn').addEventListener('click', () => {
      $('#activeWorkoutOverlay').classList.remove('hidden');
      $('#minimizedWorkoutBar').classList.add('hidden');
    });
    $('#discardWorkoutBtn').addEventListener('click', () => {
      if (!window.confirm('¿Descartar el entreno activo? Se eliminará el borrador.')) return;
      localStorage.removeItem('kronos_active_workout');
      window.clearInterval(state.activeWorkoutTimer);
      state.activeWorkout = null;
      $('#activeWorkoutOverlay').classList.add('hidden');
    });
    $('#togglePauseWorkoutBtn').addEventListener('click', () => {
      if (!state.activeWorkout) return;
      if (state.activeWorkout.pausedAt) {
        const pausedMs = Date.now() - Date.parse(state.activeWorkout.pausedAt);
        state.activeWorkout.startedAt = new Date(Date.parse(state.activeWorkout.startedAt) + pausedMs).toISOString();
        state.activeWorkout.pausedAt = null;
        $('#togglePauseWorkoutBtn').textContent = '⏸';
        startWorkoutClock();
      } else {
        state.activeWorkout.pausedAt = new Date().toISOString();
        window.clearInterval(state.activeWorkoutTimer);
        $('#togglePauseWorkoutBtn').textContent = '▶';
      }
      saveDraftSession();
    });
    $('#openRestTimerHeaderBtn').addEventListener('click', () => startRestTimer(90));
    $('#restSkipBtn').addEventListener('click', () => {
      window.clearInterval(state.restTimer);
      state.restTimer = null;
      $('#restTimerBar').classList.add('hidden');
    });
    $('#restMinus15Btn').addEventListener('click', () => startRestTimer(Math.max(15, Number($('#restTimerClock').textContent.split(':')[0]) * 60 + Number($('#restTimerClock').textContent.split(':')[1]) - 15)));
    $('#restPlus15Btn').addEventListener('click', () => startRestTimer(Number($('#restTimerClock').textContent.split(':')[0]) * 60 + Number($('#restTimerClock').textContent.split(':')[1]) + 15));
    $$('.rest-preset-chip').forEach((button) => button.addEventListener('click', () => startRestTimer(button.dataset.preset)));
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
      color: index % 2 ? '244, 244, 245' : '25, 194, 166'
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

      drawWave(timestamp, 0.2, 'rgba(255, 255, 255, 0.018)', 'rgba(25, 194, 166, 0.26)');
      drawWave(timestamp, 1.45, 'rgba(25, 194, 166, 0.018)', 'rgba(255, 255, 255, 0.16)');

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
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./service-worker.js').catch((error) => {
          console.error('No se pudo registrar el service worker:', error);
        });
      }
      initInteractiveBackground();
      showSignedOut();
      bindEvents();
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
      console.error('[KRONOS init]', error);
      showSignedOut();
      const message = error && error.message ? error.message : '';
      const interfaceError = /cannot read properties|addEventListener|querySelector|unexpected token|is not a function/i.test(message);
      const networkError = /failed to fetch|networkerror|network request|load failed|supabase|fetch/i.test(message);
      if (interfaceError) {
        showAuthFeedback(`Error interno de interfaz: ${errorMessage(error)}`, true);
      } else if (networkError) {
        showAuthFeedback(`No se pudo conectar con Supabase: ${errorMessage(error)}`, true);
      } else {
        showAuthFeedback(`Error de inicio: ${errorMessage(error)}`, true);
      }
    }
  }

  init();
})();
