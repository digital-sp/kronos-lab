window.KRONOS_DEFAULTS = (function () {
  const MUSCLE_GROUPS = ['Pecho', 'Espalda', 'Hombro', 'Bíceps', 'Tríceps', 'Cuádriceps', 'Isquios', 'Glúteo', 'Pierna', 'Core', 'Cardio / Combate'];
  const DISCIPLINES = ['Fuerza / Hipertrofia', 'Combate', 'Funcional', 'Cardio'];
  const SPACES = {
    gym: 'Gimnasio',
    box: 'Box / Tatami',
    home: 'Casa',
    park: 'Parque / Libre'
  };

  const VERIFIED_MEDIA_SLUGS = {
    'ex-press-banca': 'bench-press',
    'ex-press-inclinado-manc': 'incline-dumbbell-press',
    'ex-peck-deck': 'pec-deck',
    'ex-press-pecho-maq': 'machine-chest-press',
    'ex-cruce-poleas': 'cable-fly',
    'ex-jalon-pecho': 'lat-pulldown',
    'ex-remo-barra': 'barbell-row',
    'ex-remo-gironda': 'seated-row',
    'ex-dominadas': 'pull-up',
    'ex-remo-mancuerna': 'one-arm-dumbbell-row',
    'ex-sentadilla-barra': 'squat',
    'ex-prensa-piernas': 'leg-press',
    'ex-peso-muerto-rumano': 'romanian-deadlift',
    'ex-ext-cuadriceps': 'leg-extension',
    'ex-curl-femoral': 'lying-leg-curl',
    'ex-zancadas': 'walking-lunge',
    'ex-hip-thrust': 'hip-thrust',
    'ex-gemelos-pie': 'standing-calf-raise',
    'ex-press-hombro-manc': 'seated-dumbbell-press',
    'ex-elev-laterales-manc': 'lateral-raise',
    'ex-elev-laterales-polea': 'cable-lateral-raise',
    'ex-pajaros-maquina': 'reverse-pec-deck',
    'ex-face-pull': 'face-pull',
    'ex-crunch-polea': 'cable-crunch',
    'ex-plancha': 'plank',
    'ex-pushup-explosiva': 'explosive-push-up',
    'ex-sentadilla-salto': 'jump-squat',
    'ex-flexiones-pica': 'pike-push-up',
    'ex-caminata-inclinada': 'treadmill-incline-walk'
  };

  const EXERCISE_MEDIA_PROVIDER = {
    mode: 'workout-guide',
    cdnBase: 'https://cdn.jsdelivr.net/npm/@bryllim/workout-guide@1.0.0/assets',
    cdnFramesUsable: false,
    getSlug(exercise) {
      return exercise && exercise.mediaSlug ? exercise.mediaSlug : null;
    },
    getFrameUrl(exercise, frame) {
      const slug = this.getSlug(exercise);
      if (!slug) return null;
      return `${this.cdnBase}/${slug}/frame-${frame || 1}.png`;
    },
    getFallbackUrl(exercise) {
      const muscle = exercise && exercise.muscle ? exercise.muscle : 'Full Body';
      const discipline = exercise && exercise.discipline ? exercise.discipline : 'Fuerza';
      const accent = /Combate|Cardio/.test(discipline) ? '#06b6d4' : '#14b8a6';
      const label = String(muscle).slice(0, 18);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="256" fill="#f4f4f5"/><circle cx="256" cy="150" r="48" fill="${accent}" stroke="#232327" stroke-width="8"/><path d="M256 205c-56 0-100 44-100 100v78h42v-78c0-32 26-58 58-58s58 26 58 58v78h42v-78c0-56-44-100-100-100Z" fill="#232327"/><path d="M196 383h120" stroke="${accent}" stroke-width="22" stroke-linecap="round"/><text x="256" y="458" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="#232327">${label}</text></svg>`;
      return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    },
    getMedia(exercise, frame) {
      const cdnUrl = this.cdnFramesUsable ? this.getFrameUrl(exercise, frame) : null;
      return {
        url: cdnUrl || this.getFallbackUrl(exercise),
        fallbackUrl: this.getFallbackUrl(exercise),
        hasExactSlug: Boolean(this.getSlug(exercise)),
        source: cdnUrl ? 'cdn' : 'fallback'
      };
    },
    getRepDbLocal(exercise) {
      return {
        json: './assets/repdb/exercises.json',
        initialPose: exercise && exercise.repdbId ? `./assets/repdb/${exercise.repdbId}/pose-start.webp` : null,
        finalPose: exercise && exercise.repdbId ? `./assets/repdb/${exercise.repdbId}/pose-end.webp` : null,
        muscleDiagram: exercise && exercise.repdbId ? `./assets/repdb/${exercise.repdbId}/muscles.webp` : null,
        safetyLabels: exercise && exercise.safetyLabels ? exercise.safetyLabels : []
      };
    }
  };

  function inferMuscleMap(muscle, name, discipline, cardioMode) {
    const text = String(name || '').toLowerCase();
    let primary = 'core';
    let secondary = [];

    if (cardioMode === 'Natación') {
      primary = 'core';
      secondary = ['hombros', 'cuadriceps'];
    } else if (cardioMode === 'Ciclismo') {
      primary = 'cuadriceps';
      secondary = ['gluteo', 'core'];
    } else if (cardioMode === 'Máquinas de cardio' && /remo|skierg/i.test(name)) {
      primary = 'espalda';
      secondary = ['antebrazos', 'core'];
    } else if (cardioMode === 'Máquinas de cardio') {
      primary = 'cuadriceps';
      secondary = ['core', 'hombros'];
    } else if (cardioMode === 'Caminar') {
      primary = 'cuadriceps';
      secondary = ['gluteo', 'gemelos'];
    } else if (cardioMode === 'Running') {
      primary = 'cuadriceps';
      secondary = ['gluteo', 'gemelos'];
    } else if (muscle === 'Pecho') {
      primary = 'pecho';
      secondary = ['hombros', 'triceps'];
    } else if (muscle === 'Espalda') {
      primary = 'espalda';
      secondary = ['biceps', 'antebrazos'];
    } else if (muscle === 'Hombro') {
      primary = 'hombros';
      secondary = ['pecho', 'triceps'];
    } else if (muscle === 'Bíceps') {
      primary = 'biceps';
      secondary = ['antebrazos'];
    } else if (muscle === 'Tríceps') {
      primary = 'triceps';
      secondary = ['hombros'];
    } else if (muscle === 'Core') {
      primary = 'core';
      secondary = ['hombros', 'cuadriceps'];
    } else if (muscle === 'Pierna') {
      if (/gemelo|tal[oó]n|calf/.test(text)) {
        primary = 'gemelos';
        secondary = ['cuadriceps'];
      } else if (/abductor|patada de gl[uú]teo/.test(text)) {
        primary = 'gluteo';
        secondary = ['cuadriceps', 'core'];
      } else if (/aductor/.test(text)) {
        primary = 'isquios';
        secondary = ['cuadriceps', 'gluteo'];
      } else if (/peso muerto|rumano|curl femoral|isquio/.test(text)) {
        primary = 'isquios';
        secondary = ['gluteo', 'core'];
      } else if (/hip thrust|gl[uú]teo|swing/.test(text)) {
        primary = 'gluteo';
        secondary = ['isquios', 'core'];
      } else {
        primary = 'cuadriceps';
        secondary = ['gluteo', 'core'];
      }
    } else if (/remo/.test(text)) {
      primary = 'espalda';
      secondary = ['antebrazos', 'core'];
    } else if (/rodaje|caminata|fartlek|bici|ciclo|bike|nataci[oó]n/.test(text)) {
      primary = 'cuadriceps';
      secondary = ['gluteo', 'core'];
    } else if (/saco|sombra|golpe|comba|sprawl|clinches|agilidad|pateo|footwork/.test(text)) {
      primary = 'core';
      secondary = ['hombros', 'cuadriceps'];
    } else if (discipline === 'Funcional') {
      primary = 'core';
      secondary = ['cuadriceps', 'hombros'];
    }

    return { primaryMuscle: primary, secondaryMuscles: secondary };
  }

  function inferCardioSubmode(cardioMode, name) {
    const text = String(name || '').toLowerCase();
    if (cardioMode === 'Caminar') {
      return /cinta|inclinaci[oó]n|inclinada|pendiente/.test(text) ? 'Cinta' : 'Calle / aire libre';
    }
    if (cardioMode === 'Running') {
      if (/series|intervalos/.test(text)) return 'Series / Intervalos';
      if (/tempo|umbral/.test(text)) return 'Tempo / Ritmo umbral';
      if (/cuesta|progresivo/.test(text)) return 'Cuestas / Progresivo';
      return 'Rodaje suave';
    }
    if (cardioMode === 'Natación') {
      if (/técnica|estilos/.test(text)) return 'Técnica y estilos';
      if (/series|velocidad/.test(text)) return 'Series de velocidad';
      return 'Fondo continuo';
    }
    if (cardioMode === 'Ciclismo') {
      if (/intervalos|potencia/.test(text)) return 'Intervalos';
      if (/subida|cuesta/.test(text)) return 'Cuestas';
      return 'Aeróbico / cadencia';
    }
    if (cardioMode === 'Máquinas de cardio') {
      if (/remo/.test(text)) return 'Remo indoor';
      if (/bici|bike|tabata/.test(text)) return 'Bici de aire / estática';
      if (/skierg/.test(text)) return 'SkiErg';
      if (/el[ií]ptica/.test(text)) return 'Elíptica';
    }
    return null;
  }

  function getExerciseTrackingMode(exercise) {
    if (!exercise) return 'strength';
    const explicit = String(exercise.trackingMode || '').trim();
    if (explicit) return explicit;

    const name = String(exercise.name || '').toLowerCase();
    const discipline = String(exercise.discipline || '').toLowerCase();
    const cardioMode = String(exercise.cardioMode || '').toLowerCase();
    const equipment = String(exercise.equipment || '').toLowerCase();

    if (/plancha|hollow|hold|isometr|colgado/.test(name)) return 'timed_hold';
    if (/dominada|pull-up|flexion|push-up|fondos|dip|rueda abdominal|ab wheel/.test(name)) return 'bodyweight_reps';
    if (/nataci[oó]n|crol|espalda|braza/.test(name) || cardioMode === 'natación') return 'swim';
    if (/remo|skierg|air bike|assault bike|el[ií]ptica|bici de aire|est[aá]tica/.test(name) || /remo|skierg|air bike|assault bike|el[ií]ptica/.test(cardioMode)) return 'erg';
    if (/caminata|caminar|walking|power walking|fartlek/.test(name) || cardioMode === 'caminar') return 'walking';
    if (/rodaje|running|carrera|correr|ciclismo|ciclo|bici|bike|tempo|cuesta|series|intervalos/.test(name) || cardioMode === 'running' || cardioMode === 'ciclismo') return 'cardio_distance';
    if (/saco|sombra|comba|clinches|agilidad|pateo|sprawl|circuito|asalto/.test(name) || discipline.includes('combate')) return 'combat';
    if (discipline.includes('cardio')) return 'cardio_distance';
    if (/peso corporal|bodyweight|calistenia/.test(equipment)) return 'bodyweight_reps';
    return 'strength';
  }

  window.getExerciseTrackingMode = getExerciseTrackingMode;

  function inferDisciplineKey(discipline, cardioMode, name) {
    const text = String(name || '').toLowerCase();
    const mode = String(cardioMode || '').toLowerCase();
    if (mode === 'caminar') return 'caminar';
    if (mode === 'running') return 'running';
    if (mode === 'ciclismo') return 'ciclismo';
    if (mode === 'natación' || mode === 'natacion') return 'natacion';
    if (mode === 'máquinas de cardio' || mode === 'maquinas de cardio') return 'maquinas_cardio';
    if (/combate/i.test(discipline)) return 'combate';
    if (/funcional/i.test(discipline)) return 'funcional';
    if (/cardio/i.test(discipline)) {
      if (/nataci[oó]n|crol|espalda|braza/.test(text)) return 'natacion';
      if (/ciclismo|bici|bike|el[ií]ptica/.test(text)) return 'ciclismo';
      if (/remo indoor|skierg|air bike|assault bike/.test(text)) return 'maquinas_cardio';
      if (/caminata|caminar|fartlek|walking/.test(text)) return 'caminar';
      return 'running';
    }
    return 'fuerza';
  }

  function ex(id, name, muscle, equipment, discipline, spaces, anim, steps, cardioMode, trackingModeOverride) {
    const muscleMap = inferMuscleMap(muscle, name, discipline, cardioMode);
    const disciplineKey = inferDisciplineKey(discipline, cardioMode, name);
    return {
      id, name, muscle, equipment, discipline, spaces, anim, steps,
      disciplineKey,
      subdiscipline: cardioMode || muscle,
      disciplineAliases: disciplineKey === 'maquinas_cardio'
        ? ['maquinas_cardio', 'ergometros']
        : [],
      primaryMuscle: muscleMap.primaryMuscle,
      secondaryMuscles: muscleMap.secondaryMuscles,
      cardioMode: cardioMode || null,
      cardioSubmode: cardioMode ? inferCardioSubmode(cardioMode, name) : null,
      trackingMode: trackingModeOverride || getExerciseTrackingMode({ name, discipline, equipment, cardioMode }),
      mediaSlug: VERIFIED_MEDIA_SLUGS[id] || null,
      custom: false
    };
  }

  const INITIAL_EXERCISES = [
    // --- FUERZA (40 esenciales) ---
    ex('ex-press-banca', 'Press banca con barra', 'Pecho', 'Barra', 'Fuerza', ['gym'], 'press', [
      'Retrae escápulas y apoya pies firmes en el suelo.',
      'Baja la barra controlada hasta rozar la línea media del pecho.',
      'Empuja explosivo manteniendo muñecas neutras.'
    ]),
    ex('ex-press-inclinado-manc', 'Press inclinado con mancuernas', 'Pecho', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'press', [
      'Ajusta el banco a 30° y estabiliza los hombros.',
      'Desciende las mancuernas con codos a 45° respecto al torso.',
      'Sube juntando ligeramente arriba sin chocarlas.'
    ]),
    ex('ex-peck-deck', 'Aperturas en máquina (Pec Deck)', 'Pecho', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Alinea los agarres a la altura media del pecho.',
      'Abre controlando el estiramiento sin perder tensión.',
      'Cierra apretando el pectoral 1 segundo.'
    ]),
    ex('ex-fondos-pecho', 'Fondos en paralelas', 'Pecho', 'Peso corporal', 'Fuerza', ['gym', 'box', 'park'], 'press', [
      'Inclina ligeramente el torso hacia delante.',
      'Baja hasta que los hombros queden bajo los codos.',
      'Empuja fuerte sin bloquear bruscamente.'
    ]),
    ex('ex-press-pecho-maq', 'Press de pecho en máquina', 'Pecho', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Regula el asiento para que los agarres queden a mitad del pecho.',
      'Empuja de forma uniforme manteniendo espalda pegada.',
      'Controla la vuelta en 2 segundos.'
    ]),
    ex('ex-cruce-poleas', 'Cruce de poleas', 'Pecho', 'Polea', 'Fuerza', ['gym'], 'press', [
      'Da un paso al frente para estabilizar el tronco.',
      'Lleva las manos hacia el centro con codos semiflexionados.',
      'Mantén el pecho alto durante todo el recorrido.'
    ]),

    ex('ex-jalon-pecho', 'Jalón al pecho en polea', 'Espalda', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Agarra la barra algo más ancho que los hombros.',
      'Lleva los codos hacia las costillas sacando pecho.',
      'Sube controlado estirando por completo el dorsal.'
    ]),
    ex('ex-remo-barra', 'Remo con barra', 'Espalda', 'Barra', 'Fuerza', ['gym', 'box'], 'pull', [
      'Inclina el torso a 45° con espalda neutra y core firme.',
      'Tira de la barra hacia el ombligo juntando escápulas.',
      'Baja sin redondear la zona lumbar.'
    ]),
    ex('ex-remo-gironda', 'Remo en polea baja (Gironda)', 'Espalda', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Siéntate erguido con rodillas ligeramente flexionadas.',
      'Tira hacia el abdomen manteniendo hombros abajo.',
      'Extiende brazos controlando sin balancear.'
    ], null, 'strength'),
    ex('ex-dominadas', 'Dominadas pronas', 'Espalda', 'Peso corporal', 'Fuerza', ['gym', 'box', 'home', 'park'], 'pull', [
      'Cuelga con agarre firme y activa las escápulas.',
      'Sube hasta pasar la barbilla por encima de la barra.',
      'Desciende lento hasta extender codos.'
    ]),
    ex('ex-remo-mancuerna', 'Remo unilateral con mancuerna', 'Espalda', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'pull', [
      'Apoya mano y rodilla contraria en banco o soporte.',
      'Lleva la mancuerna hacia la cadera en arco.',
      'Evita rotar el torso al subir.'
    ]),
    ex('ex-pullover-polea', 'Pull-over en polea alta', 'Espalda', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Brazos casi extendidos y torso ligeramente inclinado.',
      'Baja la barra hacia los muslos usando el dorsal.',
      'Vuelve arriba sintiendo el estiramiento.'
    ]),

    ex('ex-sentadilla-barra', 'Sentadilla con barra', 'Pierna', 'Barra', 'Fuerza', ['gym', 'box'], 'squat', [
      'Coloca la barra sobre trapecios y abre pies al ancho de hombros.',
      'Desciende llevando cadera atrás y rodillas alineadas con punteras.',
      'Empuja el suelo con toda la planta para subir.'
    ]),
    ex('ex-prensa-piernas', 'Prensa de piernas', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Apoya toda la espalda y lumbar en el respaldo.',
      'Baja la plataforma hasta 90° sin despegar el glúteo.',
      'Empuja sin bloquear del todo las rodillas.'
    ]),
    ex('ex-peso-muerto-rumano', 'Peso muerto rumano', 'Pierna', 'Barra', 'Fuerza', ['gym', 'box', 'home'], 'squat', [
      'Mantén rodillas semiflexionadas y barra pegada a las piernas.',
      'Empuja la cadera hacia atrás sintiendo tensión en isquios.',
      'Sube contrayendo glúteos sin hiperextender lumbar.'
    ]),
    ex('ex-ext-cuadriceps', 'Extensión de cuádriceps', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Alinea la rodilla con el eje de la máquina.',
      'Extiende por completo apretando el cuádriceps arriba.',
      'Baja en 2-3 segundos.'
    ]),
    ex('ex-curl-femoral', 'Curl femoral tumbado', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Apoya la cadera firme contra el banco.',
      'Flexiona llevando talones hacia el glúteo.',
      'Controla el descenso sin golpes.'
    ]),
    ex('ex-zancadas', 'Zancadas con mancuernas', 'Pierna', 'Mancuernas', 'Fuerza', ['gym', 'box', 'home', 'park'], 'squat', [
      'Da un paso largo manteniendo el torso erguido.',
      'Baja la rodilla trasera cerca del suelo.',
      'Empuja con el talón delantero para volver.'
    ]),
    ex('ex-hip-thrust', 'Hip Thrust con barra', 'Pierna', 'Barra', 'Fuerza', ['gym', 'box'], 'squat', [
      'Apoya escápulas en el banco y pies a 90° arriba.',
      'Eleva la cadera contrayendo glúteos al máximo.',
      'Mantén la barbilla recogida y lumbar neutra.'
    ]),
    ex('ex-gemelos-pie', 'Elevación de talones de pie', 'Pierna', 'Máquina', 'Fuerza', ['gym', 'home', 'park'], 'squat', [
      'Baja los talones todo lo posible para estirar.',
      'Sube explosivo sobre las puntas de los pies.',
      'Haz una pausa de 1 segundo arriba.'
    ]),

    ex('ex-press-militar', 'Press militar con barra', 'Hombro', 'Barra', 'Fuerza', ['gym', 'box'], 'press', [
      'Aprieta glúteos y abdomen para proteger la lumbar.',
      'Empuja la barra verticalmente pasando cerca de la cara.',
      'Bloquea arriba con hombros activos.'
    ]),
    ex('ex-press-hombro-manc', 'Press de hombro con mancuernas', 'Hombro', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'press', [
      'Siéntate firme con respaldo casi vertical.',
      'Sube las mancuernas en línea recta sin arquear espalda.',
      'Baja hasta la altura de las orejas.'
    ]),
    ex('ex-elev-laterales-manc', 'Elevaciones laterales con mancuernas', 'Hombro', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'press', [
      'Inclina el torso 10° adelante y codos semiflexionados.',
      'Eleva los brazos hasta la horizontal liderando con codos.',
      'Baja despacio sin dejar caer el peso.'
    ]),
    ex('ex-elev-laterales-polea', 'Elevaciones laterales en polea', 'Hombro', 'Polea', 'Fuerza', ['gym'], 'press', [
      'Coloca la polea a la altura de la muñeca.',
      'Tira lateralmente manteniendo tensión continua.',
      'Controla la vuelta hasta cruzar delante del muslo.'
    ]),
    ex('ex-pajaros-maquina', 'Pájaros en máquina', 'Hombro', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Pecho apoyado en el respaldo y agarre neutro.',
      'Abre los brazos hacia atrás usando deltoide posterior.',
      'Evita encoger los trapecios.'
    ]),
    ex('ex-face-pull', 'Face Pull en polea', 'Hombro', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Polea a la altura de la frente con cuerda.',
      'Tira hacia las orejas rotando externamente los hombros.',
      'Mantén codos altos durante todo el tirón.'
    ]),

    ex('ex-curl-barra-z', 'Curl de bíceps con barra Z', 'Bíceps', 'Barra', 'Fuerza', ['gym', 'home'], 'pull', [
      'Codos pegados a los costados sin balancear.',
      'Flexiona hasta contraer fuerte el bíceps.',
      'Baja controlado extendiendo casi por completo.'
    ]),
    ex('ex-curl-alterno-manc', 'Curl alterno con mancuernas', 'Bíceps', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'pull', [
      'Sube supinando la muñeca (palma hacia arriba).',
      'Evita adelantar demasiado el codo.',
      'Alterna brazos manteniendo postura firme.'
    ]),
    ex('ex-curl-martillo', 'Curl martillo con mancuernas', 'Bíceps', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'pull', [
      'Mantén el agarre neutro durante todo el movimiento.',
      'Sube de forma controlada trabajando braquial.',
      'Desciende lento sin rebotes.'
    ]),
    ex('ex-curl-scott', 'Curl en banco Scott', 'Bíceps', 'Barra', 'Fuerza', ['gym'], 'pull', [
      'Apoya tríceps por completo en el pupitre.',
      'Sube sin despegar los codos del apoyo.',
      'Controla la bajada para evitar tirones.'
    ]),
    ex('ex-curl-polea', 'Curl en polea baja', 'Bíceps', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Mantén tensión constante desde el inicio.',
      'Flexiona codos sin mover los hombros.',
      'Aprieta arriba 1 segundo.'
    ]),

    ex('ex-triceps-cuerda', 'Extensión tríceps en polea con cuerda', 'Tríceps', 'Polea', 'Fuerza', ['gym'], 'press', [
      'Codos fijos pegados al cuerpo.',
      'Extiende abajo abriendo ligeramente las puntas de la cuerda.',
      'Sube hasta 90° sin mover los hombros.'
    ]),
    ex('ex-press-frances', 'Press francés con barra Z', 'Tríceps', 'Barra', 'Fuerza', ['gym', 'home'], 'press', [
      'Túmbate firme y lleva la barra detrás de la frente.',
      'Extiende los codos manteniendo brazos estables.',
      'Evita abrir demasiado los codos hacia fuera.'
    ]),
    ex('ex-fondos-triceps', 'Fondos de tríceps en máquina', 'Tríceps', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Mantén el torso erguido y codos pegados.',
      'Empuja hacia abajo extendiendo tríceps.',
      'Sube controlado.'
    ]),
    ex('ex-ext-cabeza-manc', 'Extensión sobre cabeza con mancuerna', 'Tríceps', 'Mancuernas', 'Fuerza', ['gym', 'home'], 'press', [
      'Sujeta la mancuerna con ambas manos detrás de la cabeza.',
      'Extiende arriba sin arquear la espalda.',
      'Estira al máximo la cabeza larga del tríceps.'
    ]),
    ex('ex-patada-polea', 'Patada de tríceps en polea', 'Tríceps', 'Polea', 'Fuerza', ['gym'], 'press', [
      'Inclina el torso y fija el codo arriba.',
      'Extiende el antebrazo hacia atrás por completo.',
      'Controla el retorno.'
    ]),

    ex('ex-crunch-polea', 'Crunch en polea alta', 'Core', 'Polea', 'Fuerza', ['gym'], 'core', [
      'De rodillas, sujeta la cuerda junto a la cabeza.',
      'Flexiona la columna llevando costillas hacia la pelvis.',
      'Evita tirar con la cadera o los brazos.'
    ]),
    ex('ex-elev-piernas', 'Elevación de piernas colgado', 'Core', 'Peso corporal', 'Fuerza', ['gym', 'box', 'park'], 'core', [
      'Cuelga estable evitando balanceos.',
      'Sube las piernas flexionando la pelvis.',
      'Desciende lento bajo control.'
    ]),
    ex('ex-plancha', 'Plancha abdominal', 'Core', 'Peso corporal', 'Fuerza', ['gym', 'box', 'home', 'park'], 'core', [
      'Codos bajo hombros, glúteos y abdomen contraídos.',
      'Mantén línea recta de cabeza a talones.',
      'Respira de forma continua sin hundir lumbar.'
    ]),
    ex('ex-rueda-ab', 'Rueda abdominal (Ab Wheel)', 'Core', 'Peso corporal', 'Fuerza', ['gym', 'box', 'home'], 'core', [
      'Activa glúteos y abdomen antes de rodar.',
      'Avanza manteniendo pelvis neutra (sin arquear lumbar).',
      'Regresa tirando desde el core.'
    ]),

    // --- MÁQUINAS, POLEAS Y MULTIPOWER (catálogo completo) ---
    ex('ex-remo-pecho-apoyado', 'Remo en máquina con pecho apoyado', 'Espalda', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Ajusta el pecho al apoyo y mantiene la espalda neutra.',
      'Tira de los agarres hacia las costillas juntando escápulas.',
      'Extiende brazos controlado sin despegar el pecho.'
    ], null, 'strength'),
    ex('ex-remo-iso-unilateral', 'Remo en máquina unilateral (iso-lateral)', 'Espalda', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Siéntate centrado y apoya el pecho en el respaldo.',
      'Tira de un lado hacia la cadera manteniendo torso estable.',
      'Regresa lento y alterna lados sin rotar.'
    ], null, 'strength'),
    ex('ex-jalon-ancho', 'Jalón al pecho agarre ancho', 'Espalda', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Agarra la barra más ancho que los hombros.',
      'Tira hacia la parte alta del pecho llevando codos hacia abajo.',
      'Estira los brazos sin perder el control del dorsal.'
    ], null, 'strength'),
    ex('ex-jalon-neutro', 'Jalón al pecho agarre neutro/cerrado', 'Espalda', 'Polea', 'Fuerza', ['gym'], 'pull', [
      'Sujeta el agarre neutro con palmas enfrentadas.',
      'Tira hasta la clavícula llevando codos pegados al torso.',
      'Sube controlado hasta estirar por completo.'
    ], null, 'strength'),
    ex('ex-dominadas-asistidas-maquina', 'Dominadas asistidas en máquina', 'Espalda', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Selecciona el contrapeso que permita rango completo.',
      'Cuelga, activa escápulas y tira hasta pasar la barbilla.',
      'Baja despacio hasta extender brazos.'
    ], null, 'strength'),
    ex('ex-press-pecho-convergente', 'Press de pecho en máquina convergente', 'Pecho', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Ajusta asiento y agarres a la altura media del pecho.',
      'Empuja acercando los brazos en trayectoria convergente.',
      'Controla el retorno manteniendo hombros bajos.'
    ], null, 'strength'),
    ex('ex-press-inclinado-maquina', 'Press inclinado en máquina', 'Pecho', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Regula el respaldo para trabajar la parte alta del pecho.',
      'Empuja sin separar espalda del respaldo.',
      'Regresa controlado hasta sentir estiramiento suave.'
    ], null, 'strength'),
    ex('ex-cruce-poleas-alta', 'Cruce de poleas alta', 'Pecho', 'Polea', 'Fuerza', ['gym'], 'press', [
      'Coloca las poleas por encima de los hombros.',
      'Cierra los brazos hacia abajo y al centro del pecho.',
      'Regresa con codos semiflexionados sin perder control.'
    ], null, 'strength'),
    ex('ex-cruce-poleas-media', 'Cruce de poleas media', 'Pecho', 'Polea', 'Fuerza', ['gym'], 'press', [
      'Ajusta las poleas a la altura del pecho.',
      'Lleva las manos al centro apretando el pectoral.',
      'Abre controlado hasta sentir estiramiento.'
    ], null, 'strength'),
    ex('ex-fondos-asistidos-maquina', 'Fondos asistidos en máquina', 'Pecho', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Apoya rodillas en el contrapeso y sujeta las asas.',
      'Baja con torso ligeramente inclinado hacia delante.',
      'Empuja hasta extender codos sin bloquear.'
    ], null, 'strength'),
    ex('ex-press-hombro-maquina', 'Press de hombro en máquina', 'Hombro', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Ajusta el respaldo para que los agarres queden a la altura de las orejas.',
      'Empuja vertical sin arquear la zona lumbar.',
      'Baja controlado hasta 90° de flexión.'
    ], null, 'strength'),
    ex('ex-elev-laterales-maquina', 'Elevaciones laterales en máquina', 'Hombro', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Apoya brazos y ajusta la altura de los cojines.',
      'Eleva lateralmente liderando con codos.',
      'Regresa lento sin dejar caer la carga.'
    ], null, 'strength'),
    ex('ex-prensa-45', 'Prensa inclinada 45°', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Ajusta el asiento para mantener espalda y cadera pegadas.',
      'Baja la plataforma hasta 90° sin despegar glúteos.',
      'Empuja con toda la planta sin bloquear rodillas.'
    ], null, 'strength'),
    ex('ex-prensa-horizontal', 'Prensa horizontal', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Siéntate con espalda apoyada y pies al ancho de caderas.',
      'Flexiona rodillas llevando la plataforma hacia ti.',
      'Empuja controlado sin bloquear al final.'
    ], null, 'strength'),
    ex('ex-sentadilla-hack', 'Sentadilla Hack en máquina', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Apoya espalda y hombros contra la máquina.',
      'Desciende manteniendo talones y rodillas alineadas.',
      'Empuja desde toda la planta hasta extender.'
    ], null, 'strength'),
    ex('ex-sentadilla-multipower', 'Sentadilla en Multipower (Smith)', 'Pierna', 'Multipower', 'Fuerza', ['gym'], 'squat', [
      'Coloca la barra sobre trapecios y ajusta altura.',
      'Desciende con trayectoria vertical y rodillas alineadas.',
      'Empuja el suelo manteniendo tronco estable.'
    ], null, 'strength'),
    ex('ex-curl-femoral-sentado', 'Curl femoral sentado', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Ajusta el respaldo y coloca tobillos bajo el rodillo.',
      'Flexiona rodillas llevando el rodillo hacia abajo.',
      'Controla el retorno sin perder tensión.'
    ], null, 'strength'),
    ex('ex-hip-thrust-maquina', 'Hip thrust en máquina', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Apoya la cadera y ajusta el rodillo sobre la pelvis.',
      'Extiende cadera apretando glúteos al máximo.',
      'Regresa controlado sin mover la zona lumbar.'
    ], null, 'strength'),
    ex('ex-patada-gluteo-polea', 'Patada de glúteo en polea/máquina', 'Pierna', 'Polea', 'Fuerza', ['gym'], 'squat', [
      'Ajusta el tobillo al cable y apoya manos en el soporte.',
      'Extiende una pierna hacia atrás sin inclinar el torso.',
      'Regresa controlado sin perder la contracción glútea.'
    ], null, 'strength'),
    ex('ex-abductor-maquina', 'Abductor en máquina', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Siéntate con espalda apoyada y rodillas juntas.',
      'Abre las piernas contra el apoyo de la máquina.',
      'Regresa lento manteniendo tensión en glúteo.'
    ], null, 'strength'),
    ex('ex-aductor-maquina', 'Aductor en máquina', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Ajusta el asiento y coloca rodillas separadas.',
      'Cierra las piernas apretando aductores.',
      'Abre controlado sin perder la posición del tronco.'
    ], null, 'strength'),
    ex('ex-gemelos-sentado', 'Gemelos en máquina sentado', 'Pierna', 'Máquina', 'Fuerza', ['gym'], 'squat', [
      'Apoya antepiés y coloca el rodillo sobre los muslos.',
      'Baja talones para estirar el gemelo.',
      'Sube sobre puntas con pausa arriba.'
    ], null, 'strength'),
    ex('ex-curl-scott-maquina', 'Curl de bíceps en máquina predicador (Scott)', 'Bíceps', 'Máquina', 'Fuerza', ['gym'], 'pull', [
      'Apoya tríceps por completo en el pupitre.',
      'Flexiona sin despegar codos del apoyo.',
      'Baja controlado hasta estirar casi por completo.'
    ], null, 'strength'),
    ex('ex-triceps-maquina', 'Tríceps en máquina', 'Tríceps', 'Máquina', 'Fuerza', ['gym'], 'press', [
      'Ajusta asiento y agarres con codos pegados.',
      'Extiende los brazos apretando tríceps.',
      'Regresa controlado hasta 90°.'
    ], null, 'strength'),
    ex('ex-crunch-maquina', 'Crunch abdominal en máquina', 'Core', 'Máquina', 'Fuerza', ['gym'], 'core', [
      'Ajusta el apoyo y coloca hombros bajo el rodillo.',
      'Flexiona el tronco llevando costillas hacia pelvis.',
      'Regresa lento sin estirar por completo.'
    ], null, 'strength'),

    // --- COMBATE (16 nuevos) ---
    ex('ex-saco-combinaciones', 'Saco pesado: combinaciones libres', 'Cardio / Combate', 'Saco', 'Combate', ['box', 'gym'], 'punch', [
      'Mantén guardia alta y desplazamiento ligero sobre punteras.',
      'Lanza series de 3-4 golpes rotando cadera y hombros.',
      'Vuelve rápido a guardia tras cada combinación.'
    ]),
    ex('ex-sombra-tecnica', 'Sombra técnica (3 min asalto)', 'Cardio / Combate', 'Peso corporal', 'Combate', ['box', 'home', 'park', 'gym'], 'punch', [
      'Visualiza un rival real frente a ti.',
      'Combina jab-cross, desplazamientos laterales y esquivas.',
      'Mantén ritmo fluido y respiración nasal controlada.'
    ]),
    ex('ex-saco-potencia', 'Saco: intervalos de potencia (20s/10s)', 'Cardio / Combate', 'Saco', 'Combate', ['box', 'gym'], 'punch', [
      '20 segundos golpeando al máximo ritmo y potencia.',
      '10 segundos de guardia activa respirando profundo.',
      'Repite 6-8 rondas manteniendo técnica limpia.'
    ]),
    ex('ex-comba-boxeo', 'Salto a la comba (ritmo boxeador)', 'Cardio / Combate', 'Comba', 'Combate', ['box', 'home', 'park', 'gym'], 'squat', [
      'Salta bajo alternando apoyos sobre punteras.',
      'Gira la cuerda solo con las muñecas, codos pegados.',
      'Acelera en los últimos 30 segundos del asalto.'
    ]),
    ex('ex-sprawl-defensa', 'Sprawl explosivo (defensa de derribo)', 'Cardio / Combate', 'Peso corporal', 'Combate', ['box', 'home', 'park'], 'squat', [
      'Desde guardia, lanza piernas atrás rápido llevando cadera al suelo.',
      'Pecho alto mirando al frente como en lucha.',
      'Recoge pies explosivo y vuelve a guardia.'
    ]),
    ex('ex-shadow-kicks', 'Sombra con pateo (Muay Thai / K1)', 'Cardio / Combate', 'Peso corporal', 'Combate', ['box', 'home', 'park'], 'punch', [
      'Alterna combinaciones de puños con low-kick y middle-kick.',
      'Pivota el pie de apoyo abriendo la cadera al patear.',
      'Recoge la pierna rápido sin perder equilibrio.'
    ]),
    ex('ex-cuello-isometrico', 'Fortalecimiento de cuello (4 vías)', 'Core', 'Peso corporal', 'Combate', ['box', 'home', 'park', 'gym'], 'core', [
      'Aplica resistencia suave con tus manos (frente, nuca, laterales).',
      'Mantén 10-15 segundos cada dirección sin movimientos bruscos.',
      'Clave para absorber impactos y estabilidad cervical.'
    ]),
    ex('ex-giros-rusos-balon', 'Giros rusos explosivos (rotación golpeo)', 'Core', 'Mancuernas', 'Combate', ['box', 'gym', 'home'], 'core', [
      'Siéntate en V con core tenso.',
      'Rota el tronco explosivamente de lado a lado.',
      'Genera la fuerza desde la cadera y oblicuos.'
    ]),
    ex('ex-pushup-explosiva', 'Flexiones explosivas (con palmada)', 'Pecho', 'Peso corporal', 'Combate', ['box', 'home', 'park', 'gym'], 'press', [
      'Desciende controlado con codos a 45°.',
      'Empuja con máxima velocidad despegando manos del suelo.',
      'Amortigua la caída con flexión suave.'
    ]),
    ex('ex-agilidad-pasos', 'Juego de pies (pivotes y ángulos)', 'Pierna', 'Peso corporal', 'Combate', ['box', 'home', 'park'], 'punch', [
      'Desplázate en guardia sin cruzar los pies.',
      'Practica paso lateral + pivote de 90° tras jab.',
      'Mantén centro de gravedad bajo.'
    ]),
    ex('ex-clinches-rodillas', 'Rodillas al saco / clinch', 'Cardio / Combate', 'Saco', 'Combate', ['box'], 'punch', [
      'Sujeta la parte alta del saco simulando clinch.',
      'Lanza rodillazos clavando cadera hacia delante.',
      'Alterna izquierda y derecha a ritmo constante.'
    ]),
    ex('ex-circuit-asalto-3min', 'Circuito metabólico 3×3 (Asalto)', 'Cardio / Combate', 'Peso corporal', 'Combate', ['box', 'home', 'park'], 'punch', [
      '1 min sombra rápida + 1 min flexiones/sentadillas + 1 min burpees.',
      'Descansa 1 minuto exacto entre asaltos.',
      'Simula la exigencia cardiovascular de un combate.'
    ]),
    ex('ex-hollow-hold', 'Hollow Body Hold (blindaje core)', 'Core', 'Peso corporal', 'Combate', ['box', 'home', 'park', 'gym'], 'core', [
      'Pega la zona lumbar completamente al suelo.',
      'Eleva hombros y piernas extendidas unos centímetros.',
      'Aguanta manteniendo respiración corta y abdomen duro.'
    ]),
    ex('ex-agarre-toalla', 'Dominadas o colgado en toalla (agarre)', 'Espalda', 'Peso corporal', 'Combate', ['box', 'gym', 'park'], 'pull', [
      'Pasa una toalla por la barra y sujétala firme.',
      'Cuelga o realiza dominadas fortaleciendo antebrazos y grip.',
      'Ideal para grappling, judo y BJJ.'
    ]),
    ex('ex-medball-slam', 'Lanzamiento de balón medicinal (Slam)', 'Core', 'Balón', 'Combate', ['box', 'gym'], 'swing', [
      'Eleva el balón por encima de la cabeza extendiendo cuerpo.',
      'Lánzalo contra el suelo con toda tu potencia.',
      'Recógelo en sentadilla manteniendo espalda recta.'
    ]),
    ex('ex-escapes-cadera', 'Shrimps / Fugas de cadera en suelo', 'Core', 'Peso corporal', 'Combate', ['box', 'home', 'park'], 'core', [
      'Túmbate de lado con rodillas flexionadas.',
      'Empuja con el pie y saca la cadera atrás con agilidad.',
      'Movimiento esencial de defensa en suelo / MMA.'
    ]),

    // --- FUNCIONAL (16 nuevos) ---
    ex('ex-kb-swing', 'Kettlebell Swing ruso', 'Pierna', 'Kettlebell', 'Funcional', ['box', 'gym', 'home'], 'swing', [
      'Bisagra de cadera llevando la pesa atrás entre las piernas.',
      'Extiende cadera explosivo apretando glúteos para proyectar la KB.',
      'Los brazos solo guían; no tires con los hombros.'
    ]),
    ex('ex-turkish-getup', 'Levantamiento Turco (Turkish Get-Up)', 'Core', 'Kettlebell', 'Funcional', ['box', 'gym', 'home'], 'press', [
      'Brazo bloqueado vertical mirando siempre la pesa.',
      'Pasa de tumbado a rodilla y a pie paso a paso con control.',
      'Invierte la secuencia para volver al suelo.'
    ]),
    ex('ex-thruster', 'Thruster (Sentadilla + Press)', 'Pierna', 'Mancuernas', 'Funcional', ['box', 'gym', 'home'], 'squat', [
      'Realiza una sentadilla profunda con peso en hombros.',
      'Aprovecha el impulso de subida para empujar sobre la cabeza.',
      'Fluido y exigente a nivel metabólico.'
    ]),
    ex('ex-burpees', 'Burpees completos', 'Cardio / Combate', 'Peso corporal', 'Funcional', ['box', 'home', 'park', 'gym'], 'squat', [
      'Baja manos al suelo y lleva pies atrás a plancha.',
      'Toca el pecho al suelo y sube recogiendo pies.',
      'Termina con un salto vertical y palmada arriba.'
    ]),
    ex('ex-box-jumps', 'Saltos al cajón (Box Jumps)', 'Pierna', 'Cajón', 'Funcional', ['box', 'gym', 'park'], 'squat', [
      'Carga caderas atrás y balancéate con brazos.',
      'Salta aterrizando suave en el cajón con pies completos.',
      'Extiende cadera arriba y baja paso a paso.'
    ]),
    ex('ex-farmers-walk', 'Paseo del granjero (Farmer’s Walk)', 'Espalda', 'Mancuernas', 'Funcional', ['box', 'gym', 'home'], 'pull', [
      'Carga pesas pesadas a ambos lados con postura erguida.',
      'Camina a paso firme con hombros atrás y core activo.',
      'Evita inclinarte hacia los lados.'
    ]),
    ex('ex-clean-and-press', 'Clean & Press con mancuernas', 'Hombro', 'Mancuernas', 'Funcional', ['box', 'gym', 'home'], 'swing', [
      'Cargada explosiva desde cadera hasta hombros.',
      'Estabiliza y empuja vertical sobre la cabeza.',
      'Controla el descenso hasta posición inicial.'
    ]),
    ex('ex-battle-ropes', 'Battle Ropes (Ondas alternas)', 'Hombro', 'Cuerdas', 'Funcional', ['box', 'gym'], 'punch', [
      'Flexiona ligeramente rodillas en posición atlética.',
      'Genera ondas rápidas y continuas con ambos brazos.',
      'Mantén el pecho erguido sin encorvar espalda.'
    ]),
    ex('ex-wall-balls', 'Wall Balls (Lanzamiento a pared)', 'Pierna', 'Balón', 'Funcional', ['box', 'gym'], 'squat', [
      'Sentadilla profunda sujetando el balón frente al pecho.',
      'Sube explosivo y lanza al objetivo en la pared.',
      'Recibe el balón amortiguando directo a la siguiente sentadilla.'
    ]),
    ex('ex-mountain-climbers', 'Mountain Climbers rápidos', 'Core', 'Peso corporal', 'Funcional', ['box', 'home', 'park', 'gym'], 'core', [
      'Posición de plancha alta con manos bajo hombros.',
      'Lleva rodillas al pecho alternando a alta velocidad.',
      'Mantén la cadera baja y estable.'
    ]),
    ex('ex-bear-crawl', 'Paso del oso (Bear Crawl)', 'Core', 'Peso corporal', 'Funcional', ['box', 'home', 'park', 'gym'], 'core', [
      'Rodillas a 3 cm del suelo, espalda plana.',
      'Avanza mano derecha con pie izquierdo de forma coordinada.',
      'No balancees la cadera.'
    ]),
    ex('ex-flexiones-pica', 'Flexiones en pica (Hombro funcional)', 'Hombro', 'Peso corporal', 'Funcional', ['box', 'home', 'park', 'gym'], 'press', [
      'Forma una V invertida elevando la cadera.',
      'Baja la coronilla hacia el suelo delante de tus manos.',
      'Empuja fuerte volviendo a la posición inicial.'
    ]),
    ex('ex-sentadilla-salto', 'Sentadillas con salto (Pliometría)', 'Pierna', 'Peso corporal', 'Funcional', ['box', 'home', 'park', 'gym'], 'squat', [
      'Baja controlado a sentadilla paralela.',
      'Despega explosivo del suelo extendiendo tobillos y cadera.',
      'Aterriza suave absorbiendo el impacto.'
    ]),
    ex('ex-renegade-row', 'Remo renegado (Renegade Row)', 'Espalda', 'Mancuernas', 'Funcional', ['box', 'gym', 'home'], 'pull', [
      'Plancha alta apoyado en mancuernas con pies algo abiertos.',
      'Rema un brazo hacia la cadera sin rotar la pelvis.',
      'Alterna brazos manteniendo el core bloqueado.'
    ]),
    ex('ex-movilidad-toracica', 'Movilidad torácica y cadera (Flow)', 'Core', 'Peso corporal', 'Funcional', ['box', 'home', 'park', 'gym'], 'core', [
      'Desde zancada profunda, rota el brazo hacia el techo.',
      'Respira profundo abriendo pecho y flexores de cadera.',
      'Ideal como calentamiento o descarga activa.'
    ]),
    ex('ex-sled-push', 'Empuje de trineo (Sled Push)', 'Pierna', 'Trineo', 'Funcional', ['box', 'gym'], 'squat', [
      'Inclina el cuerpo a 45° con brazos bloqueados o flexionados.',
      'Da zancadas potentes empujando desde el antepié.',
      'Mantén espalda neutra y ritmo constante.'
    ]),

    // --- CARDIO: ramas independientes ---
    ex('ex-caminar-cinta-inclinacion', 'Inclinación / Power walking (cinta)', 'Cardio / Combate', 'Cinta', 'Cardio', ['gym', 'home'], 'squat', [
      'Ajusta inclinación moderada y velocidad de power walking.',
      'Mantén torso erguido y brazos activos sin agarrarte.',
      'Sostén ritmo cómodo durante 20-30 minutos.'
    ], 'Caminar'),
    ex('ex-caminar-recuperacion-activa', 'Recuperación activa suave (Zona 1-2)', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['gym', 'home', 'park'], 'squat', [
      'Camina a ritmo conversacional sin impacto excesivo.',
      'Mantén respiración nasal o cómoda durante 15-30 minutos.',
      'Usa esta sesión para recuperar sin fatiga acumulada.'
    ], 'Caminar'),
    ex('ex-caminar-cinta-intervalos', 'Intervalos ritmo / pendiente (cinta)', 'Cardio / Combate', 'Cinta', 'Cardio', ['gym', 'home'], 'squat', [
      'Alterna 2 minutos rápidos con 2 minutos suaves.',
      'Varía pendiente sin perder postura ni zancada.',
      'Completa 6-10 bloques según nivel.'
    ], 'Caminar'),
    ex('ex-caminar-calle-constante', 'Caminata rápida constante (calle)', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['park', 'home'], 'squat', [
      'Camina rápido manteniendo ritmo conversacional.',
      'Usa una ruta plana y registra tiempo o distancia.',
      'Termina con 5 minutos suaves.'
    ], 'Caminar'),
    ex('ex-caminar-calle-cuestas', 'Ruta con cuestas (calle)', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['park', 'home'], 'squat', [
      'Busca una ruta con pendientes suaves.',
      'Sube con zancada firme y baja con control.',
      'Alterna cuesta y llano sin correr.'
    ], 'Caminar'),

    ex('ex-running-zona2', 'Rodaje suave (Zona 2)', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['gym', 'park', 'home'], 'squat', [
      'Mantén ritmo conversacional y cadencia estable.',
      'Aterriza suave bajo el centro de gravedad.',
      'Sostén 30-45 minutos sin acelerar.'
    ], 'Running'),
    ex('ex-running-series', 'Series / Intervalos (cinta o pista)', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['gym', 'park'], 'squat', [
      'Calienta 10 minutos antes de las series.',
      'Corre 30-60 segundos rápido y recupera 60-90 segundos.',
      'Mantén técnica limpia durante cada repetición.'
    ], 'Running'),
    ex('ex-running-tempo', 'Tempo / Ritmo umbral', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['gym', 'park'], 'squat', [
      'Inicia con 10 minutos suaves.',
      'Sostén un ritmo exigente pero controlado durante 15-25 minutos.',
      'Finaliza con 10 minutos de enfriamiento.'
    ], 'Running'),
    ex('ex-running-cuestas', 'Cuestas / Progresivo', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['park', 'gym'], 'squat', [
      'Sube con postura erguida y pasos cortos.',
      'Recupera en llano o bajada suave.',
      'Termina con 10 minutos progresivos.'
    ], 'Running'),

    ex('ex-natacion-tecnica', 'Técnica y estilos (crol, espalda, braza)', 'Cardio / Combate', 'Piscina', 'Cardio', ['gym'], 'squat', [
      'Trabaja 25-50 m con técnica y pausas cortas.',
      'Usa tabla o pull buoy solo para aislar el patrón.',
      'Alterna estilos sin perder alineación corporal.'
    ], 'Natación'),
    ex('ex-natacion-series', 'Series de velocidad (25m / 50m / 100m)', 'Cardio / Combate', 'Piscina', 'Cardio', ['gym'], 'squat', [
      'Calienta 300-500 m suaves.',
      'Realiza series de 25, 50 o 100 m a ritmo rápido.',
      'Recupera 30-60 segundos entre series.'
    ], 'Natación'),
    ex('ex-natacion-fondo', 'Fondo continuo aeróbico', 'Cardio / Combate', 'Piscina', 'Cardio', ['gym'], 'squat', [
      'Nada a ritmo continuo y conversacional.',
      'Mantén respiración estable y técnica uniforme.',
      'Sostén 20-45 minutos según nivel.'
    ], 'Natación'),

    ex('ex-ciclismo-zona2', 'Rodaje aeróbico / cadencia', 'Cardio / Combate', 'Bicicleta', 'Cardio', ['gym', 'park', 'home'], 'squat', [
      'Ajusta sillín y mantén cadencia fluida.',
      'Sostén Zona 2 con respiración controlada.',
      'Completa 30-45 minutos sin saltos de intensidad.'
    ], 'Ciclismo'),
    ex('ex-ciclismo-intervalos', 'Intervalos de resistencia / potencia', 'Cardio / Combate', 'Bicicleta', 'Cardio', ['gym', 'park'], 'squat', [
      'Calienta 10 minutos.',
      'Alterna 1-3 minutos fuertes con recuperación suave.',
      'Mantén cadencia estable y postura relajada.'
    ], 'Ciclismo'),
    ex('ex-ciclismo-cuestas', 'Simulación de subida / cuestas', 'Cardio / Combate', 'Bicicleta', 'Cardio', ['gym', 'park'], 'squat', [
      'Sube resistencia o busca pendiente sostenida.',
      'Mantén torso estable y pedaleo circular.',
      'Recupera en llano antes del siguiente bloque.'
    ], 'Ciclismo'),

    ex('ex-maquinas-remo-constante', 'Remo indoor: ritmo constante', 'Cardio / Combate', 'Remo indoor', 'Cardio', ['gym', 'box'], 'pull', [
      'Empuja con piernas, torso y brazos en ese orden.',
      'Mantén ritmo constante y espalda neutra.',
      'Sostén 20-30 minutos a esfuerzo aeróbico.'
    ], 'Máquinas de cardio'),
    ex('ex-maquinas-remo-intervalos', 'Remo indoor: intervalos por metros', 'Cardio / Combate', 'Remo indoor', 'Cardio', ['gym', 'box'], 'pull', [
      'Realiza bloques de 250-500 m a ritmo fuerte.',
      'Recupera 60-90 segundos con remada suave.',
      'Mantén técnica estable durante cada bloque.'
    ], 'Máquinas de cardio'),
    ex('ex-maquinas-air-bike', 'Bici de aire / estática: intervalos o Tabata', 'Cardio / Combate', 'Bici de aire', 'Cardio', ['gym', 'box'], 'punch', [
      'Coordina brazos y piernas en el sprint.',
      'Usa 20s fuertes / 40s suaves o bloques Tabata.',
      'Recupera con pedaleo ligero.'
    ], 'Máquinas de cardio'),
    ex('ex-maquinas-skierg', 'SkiErg: intervalos técnicos', 'Cardio / Combate', 'SkiErg', 'Cardio', ['gym', 'box'], 'pull', [
      'Tira desde hombros y core, sin encoger la espalda.',
      'Realiza 30-60 segundos fuertes y recupera.',
      'Mantén retorno controlado de brazos.'
    ], 'Máquinas de cardio'),
    ex('ex-maquinas-eliptica', 'Elíptica: ritmo continuo', 'Cardio / Combate', 'Elíptica', 'Cardio', ['gym', 'home'], 'squat', [
      'Ajusta resistencia para ritmo sostenido.',
      'Mantén postura erguida y pasos completos.',
      'Sostén 20-40 minutos en Zona 2.'
    ], 'Máquinas de cardio'),

    // --- LEGACY CARDIO (compatibilidad) ---
    ex('ex-rodaje-continuo', 'Rodaje continuo en exterior / cinta', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['gym', 'park', 'home'], 'squat', [
      'Mantén cadencia constante y postura erguida sin tensar hombros.',
      'Respira de forma rítmica manteniendo un esfuerzo aeróbico sostenible.',
      'Aterriza suave bajo tu centro de gravedad.'
    ]),
    ex('ex-series-intervalos', 'Series de velocidad / Intervalos HIIT', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['gym', 'park', 'box'], 'squat', [
      'Calienta 10 minutos antes de iniciar las series intensas.',
      'Corre o pedalea 30-60s al 85-95% y recupera 60-90s suave.',
      'Mantén técnica limpia evitando encorvarte en fatiga.'
    ]),
    ex('ex-zona2-bici', 'Cardio Zona 2 en bicicleta / elíptica', 'Cardio / Combate', 'Máquina', 'Cardio', ['gym', 'home'], 'squat', [
      'Ajusta altura del sillín para extender casi por completo la pierna.',
      'Mantén pulso en Zona 2 (65-75% FCmax, ritmo conversacional).',
      'Pedalea de forma fluida durante 30-45 minutos.'
    ]),
    ex('ex-remo-indoor', 'Remo indoor (Concept2 / Ergómetro)', 'Cardio / Combate', 'Máquina', 'Cardio', ['gym', 'box'], 'pull', [
      'Empuja primero con piernas, inclina torso y termina tirando con brazos.',
      'Vuelve extendiendo brazos, inclinando torso y flexionando rodillas.',
      'Mantén espalda neutra en cada palada.'
    ]),
    ex('ex-comba-resistencia', 'Comba continua / Intervalos 3x3', 'Cardio / Combate', 'Comba', 'Cardio', ['box', 'home', 'park', 'gym'], 'squat', [
      'Salto mínimo suficiente para pasar la cuerda.',
      'Codos pegados y giro desde las muñecas.',
      'Alterna ritmo continuo o intervalos 40s trabajo / 20s descanso.'
    ]),
    ex('ex-assault-bike', 'Air Bike / Assault Bike intervalos', 'Cardio / Combate', 'Máquina', 'Cardio', ['gym', 'box'], 'punch', [
      'Coordina empuje y tracción de brazos con pedalada explosiva.',
      'Realiza sprints de 15-20s con recuperación activa de 40s.',
      'Controla la respiración nasal entre intervalos.'
    ]),
    ex('ex-caminata-inclinada', 'Caminata rápida inclinada (Zona 2)', 'Cardio / Combate', 'Máquina', 'Cardio', ['gym'], 'squat', [
      'Inclinación 8-12% a velocidad moderada sin agarrarte a los laterales.',
      'Activa glúteos y mantén zancada firme.',
      'Ideal para quema de grasa sin impacto articular.'
    ]),
    ex('ex-fartlek-parque', 'Fartlek / Cambios de ritmo al aire libre', 'Cardio / Combate', 'Peso corporal', 'Cardio', ['park'], 'squat', [
      'Alterna 2 minutos de trote cómodo con 1 minuto a ritmo fuerte.',
      'Adapta los cambios según terreno y sensaciones.',
      'Enfría con 5 minutos de caminata al terminar.'
    ], 'Caminar')
  ];

  const INITIAL_ROUTINES = [
    {
      id: 'rt-kronos-push',
      name: 'Empuje Híbrido (Fuerza)',
      notes: 'Pecho, hombro, tríceps y core',
      exercises: [
        { exerciseId: 'ex-press-banca', sets: 4, restSec: 120 },
        { exerciseId: 'ex-press-inclinado-manc', sets: 3, restSec: 90 },
        { exerciseId: 'ex-press-hombro-manc', sets: 3, restSec: 90 },
        { exerciseId: 'ex-elev-laterales-manc', sets: 4, restSec: 60 },
        { exerciseId: 'ex-triceps-cuerda', sets: 3, restSec: 60 }
      ]
    },
    {
      id: 'rt-kronos-combat',
      name: 'Combate & Potencia',
      notes: 'Saco, sombra técnica, sprawl y core',
      exercises: [
        { exerciseId: 'ex-sombra-tecnica', sets: 3, restSec: 60 },
        { exerciseId: 'ex-saco-combinaciones', sets: 4, restSec: 60 },
        { exerciseId: 'ex-sprawl-defensa', sets: 3, restSec: 60 },
        { exerciseId: 'ex-pushup-explosiva', sets: 3, restSec: 90 },
        { exerciseId: 'ex-giros-rusos-balon', sets: 3, restSec: 60 }
      ]
    },
    {
      id: 'rt-kronos-legs',
      name: 'Pierna & Funcional',
      notes: 'Sentadilla, bisagra y acondicionamiento',
      exercises: [
        { exerciseId: 'ex-sentadilla-barra', sets: 4, restSec: 180 },
        { exerciseId: 'ex-peso-muerto-rumano', sets: 3, restSec: 120 },
        { exerciseId: 'ex-kb-swing', sets: 4, restSec: 60 },
        { exerciseId: 'ex-zancadas', sets: 3, restSec: 90 },
        { exerciseId: 'ex-plancha', sets: 3, restSec: 60 }
      ]
    }
  ];

  return {
    MUSCLE_GROUPS,
    DISCIPLINES,
    SPACES,
    INITIAL_EXERCISES,
    INITIAL_ROUTINES,
    EXERCISE_MEDIA_PROVIDER
  };
})();
