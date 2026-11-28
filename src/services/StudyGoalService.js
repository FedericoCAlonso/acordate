import {
  PATH_STAGE_ORDER,
  PLANNED_WAVE_LABELS,
  STYLE_PATHS,
  TECHNICAL_GOALS,
  getGoalSubtitleForInstrument
} from '../models/StudyGoal.js';

/** Normaliza texto eliminando diacríticos y pasando a minúsculas para comparar tags sin fragilidad. */
function normalizeToken(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Extrae el conjunto normalizado de etiquetas + palabras clave relevantes de una práctica. */
function getNormalizedTagSet(practice) {
  const tokens = new Set();
  for (const tag of practice.tags || []) {
    const norm = normalizeToken(tag);
    if (norm) tokens.add(norm);
  }
  return tokens;
}

/** Comprueba si el conjunto de tags contiene alguno de los patrones indicados. */
function hasAnyTag(tagSet, candidates) {
  for (const cand of candidates) {
    const norm = normalizeToken(cand);
    if (tagSet.has(norm)) return true;
    for (const existing of tagSet) {
      if (existing.includes(norm)) return true;
    }
  }
  return false;
}

const RIGHT_HAND_TAGS = [
  'mano-derecha', 'mano derecha', 'pua-alterna', 'pua alternada', 'alternancia',
  'raking', 'p-i-m-a', 'p-a-m-i', 'p-i-m-i', 'apoyando', 'tirando', 'tremolo',
  'string-skipping', 'rasgueo', 'articulacion', 'muneca', 'pedal', 'slap', 'palm-muting'
];

const LEFT_HAND_TAGS = [
  'mano-izquierda', 'mano izquierda', 'ligados', 'hammer-on', 'pull-off', 'cejilla',
  'media-cejilla', 'cambios-posicion', 'cambio de posicion', 'dedo-guia', 'muting',
  'dobles-paradas', 'simandl', 'independencia', 'polirritmia', 'paso-pulgar',
  'economia', 'bajo-5', 'polifonia', 'dos voces', 'dos-voces'
];

const HARMONY_CATEGORIES = new Set([
  'acordes', 'formas', 'inversiones', 'cambios', 'conduccion-de-voces',
  'campo-armonico', 'acompanamiento', 'walking', 'oido'
]);

/**
 * Clasifica una práctica (no repertorio) en uno o más Objetivos Técnicos (relación N a M).
 * Garantiza que toda práctica de estudio quede asignada al menos a un objetivo técnico.
 * @param {import('../models/Practice.js').Practice} practice Práctica a clasificar.
 * @returns {string[]} Lista de IDs de `TECHNICAL_GOALS`.
 */
export function classifyPracticeTechnicalGoals(practice) {
  if (!practice || practice.isRepertoire || practice.category === 'repertorio') {
    return [];
  }

  // Soporte futuro para asignación explícita en el JSON de prácticas
  if (Array.isArray(practice.technicalGoals) && practice.technicalGoals.length > 0) {
    return [...new Set(practice.technicalGoals)];
  }

  const goals = new Set();
  const cat = practice.category;
  const tags = getNormalizedTagSet(practice);

  if (cat === 'lectura') {
    goals.add('lectura');
    if (hasAnyTag(tags, ['polifonia', 'dos voces', 'dos-voces', 'independencia', 'mano-izquierda'])) {
      goals.add('mano-izquierda');
    }
  } else if (cat === 'escala' || cat === 'arpegio' || cat === 'arpegios-de-acorde') {
    goals.add('conocimiento-instrumento');
    if (hasAnyTag(tags, RIGHT_HAND_TAGS)) goals.add('mano-derecha');
    if (hasAnyTag(tags, LEFT_HAND_TAGS)) goals.add('mano-izquierda');
    if (cat === 'arpegios-de-acorde') goals.add('armonia-voicings');
  } else if (cat === 'ritmo') {
    goals.add('ritmo-groove');
    if (hasAnyTag(tags, RIGHT_HAND_TAGS)) goals.add('mano-derecha');
    if (hasAnyTag(tags, ['polirritmia', 'independencia', 'muting', 'bajo-5'])) goals.add('mano-izquierda');
  } else if (HARMONY_CATEGORIES.has(cat)) {
    goals.add('armonia-voicings');
    if (hasAnyTag(tags, ['arpegio', 'p-i-m-a', 'p-i-m-i', 'rasgueo'])) goals.add('mano-derecha');
    if (hasAnyTag(tags, ['cejilla', 'cambios de acorde', 'cambio de posicion'])) goals.add('mano-izquierda');
    if (cat === 'walking' || hasAnyTag(tags, ['groove', 'swing', 'bossa', 'comping'])) goals.add('ritmo-groove');
  } else if (cat === 'tecnica') {
    if (hasAnyTag(tags, RIGHT_HAND_TAGS)) goals.add('mano-derecha');
    if (hasAnyTag(tags, LEFT_HAND_TAGS)) goals.add('mano-izquierda');
    if (hasAnyTag(tags, ['armonicos', 'posicion-5', 'dos-octavas', 'fusion', 'arpegios', 'caged'])) {
      goals.add('conocimiento-instrumento');
    }
    if (hasAnyTag(tags, ['ghost-notes', 'groove', 'muting', 'raking'])) goals.add('ritmo-groove');
  }

  // Fallback seguro: ninguna práctica de estudio queda huérfana
  if (goals.size === 0) {
    goals.add('mano-derecha');
  }

  return [...goals];
}

/**
 * Determina en qué etapa pedagógica de un Camino de estilo cae una práctica.
 * @param {import('../models/Practice.js').Practice} practice Práctica.
 * @returns {'tecnica'|'ritmo'|'armonia'|'repertorio'} Etapa del camino.
 */
export function resolvePathStageForPractice(practice) {
  if (practice.isRepertoire || practice.category === 'repertorio') return 'repertorio';
  if (practice.category === 'tecnica') return 'tecnica';
  if (practice.category === 'ritmo' || practice.category === 'walking') return 'ritmo';
  return 'armonia';
}

/**
 * Determina si una práctica pertenece a un Camino de estilo concreto para un instrumento dado.
 * Permite relación N a M: una práctica técnica/armónica puede alimentar varios caminos donde se aplica.
 * @param {import('../models/Practice.js').Practice} practice Práctica candidata.
 * @param {object} pathDef Definición de `STYLE_PATHS`.
 * @param {string} instrument Instrumento activo.
 * @returns {boolean} True si la práctica integra el camino.
 */
export function matchesStylePath(practice, pathDef, instrument) {
  if (!practice || !pathDef) return false;
  if (!practice.instruments.includes(instrument)) return false;

  // Soporte explícito futuro en el esquema JSON
  if (Array.isArray(practice.pathIds) && practice.pathIds.includes(pathDef.id)) {
    return true;
  }

  const tags = getNormalizedTagSet(practice);
  const titleNorm = normalizeToken(practice.title);
  const style = practice.style || '';

  // Coincidencia directa por estilo declarado en el repertorio o práctica
  if (style && Array.isArray(pathDef.styles) && pathDef.styles.includes(style)) {
    return true;
  }

  // Si es repertorio con otro estilo declarado, no mezclarla en caminos ajenos
  if (practice.isRepertoire && style) {
    return false;
  }

  switch (pathDef.id) {
    case 'camino-barroco':
      if (instrument === 'guitarra-clasica') {
        return (
          hasAnyTag(tags, ['barroco', 'polifonia', 'dos voces', 'dos-voces', 'p-i-m-a', 'arpegio', 'ligados']) ||
          practice.category === 'lectura'
        );
      }
      if (instrument === 'piano') {
        return (
          hasAnyTag(tags, ['barroco', 'independencia', 'clave-de-fa', 'articulacion', 'polirritmia']) ||
          practice.category === 'lectura' ||
          practice.category === 'escala'
        );
      }
      if (instrument === 'bajo') {
        return (
          hasAnyTag(tags, ['barroco', 'bach', 'simandl', 'alternancia', 'arpegio', 'registro-agudo']) ||
          practice.category === 'lectura' ||
          practice.category === 'arpegios-de-acorde'
        );
      }
      return false;

    case 'camino-clasico-romantico':
      if (instrument === 'guitarra-clasica') {
        return (
          hasAnyTag(tags, [
            'carcassi', 'clasico', 'tremolo', 'media-cejilla', 'cambios-posicion',
            'armonicos', 'apoyando', 'arpegio', 'vals', 'legato', 'dos octavas'
          ]) ||
          practice.category === 'tecnica' ||
          practice.category === 'escala'
        );
      }
      if (instrument === 'piano') {
        return (
          hasAnyTag(tags, ['articulacion', 'pedal', 'paso-pulgar', 'dos-octavas', 'digitacion', 'teclas-negras']) ||
          practice.category === 'escala' ||
          practice.category === 'arpegio' ||
          practice.category === 'tecnica'
        );
      }
      return false;

    case 'camino-jazz':
      return (
        hasAnyTag(tags, [
          'jazz', 'ii-v-i', 'walking', 'swing', 'dorico', 'mixolidio', 'septimas',
          'shell', 'rootless', 'drop2', 'extension', 'conduccion', 'fusion', 'rhythm changes'
        ]) ||
        titleNorm.includes('ii-v-i') ||
        titleNorm.includes('ii–v–i') ||
        titleNorm.includes('walking') ||
        practice.category === 'walking' ||
        practice.category === 'conduccion-de-voces' ||
        practice.category === 'arpegios-de-acorde' ||
        practice.category === 'inversiones'
      );

    case 'camino-blues':
      return (
        hasAnyTag(tags, ['blues', 'shuffle', '12-8', 'pentatonica', 'dobles-paradas', 'mixolidio']) ||
        titleNorm.includes('blues') ||
        titleNorm.includes('shuffle')
      );

    case 'camino-funk':
      return (
        hasAnyTag(tags, [
          'funk', 'muting', 'muteo', 'ghost-notes', 'semicorcheas', 'sincopa',
          'groove', 'raiz y octava', 'dorico', 'comping', 'alternancia'
        ]) ||
        titleNorm.includes('funk') ||
        (instrument === 'bajo' && practice.category === 'ritmo' && hasAnyTag(tags, ['groove', 'muteo', 'sincopa']))
      );

    case 'camino-soul-neosoul':
      return (
        hasAnyTag(tags, [
          'soul', 'neosoul', 'dobles-paradas', 'voicings-abiertos', 'pedal',
          'muting', 'ghost-notes', 'groove', 'ligados', 'septimas'
        ]) ||
        titleNorm.includes('soul') ||
        practice.category === 'conduccion-de-voces' ||
        (instrument === 'piano' && (practice.category === 'acompanamiento' || practice.category === 'inversiones'))
      );

    case 'camino-rock-metal':
      if (instrument === 'guitarra') {
        return (
          hasAnyTag(tags, [
            'rock', 'hard-rock', 'metal', 'pua-alterna', 'pua alternada', 'ligados',
            'hammer-on', 'pull-off', 'string-skipping', 'pentatonica', 'cejilla', 'power'
          ]) ||
          titleNorm.includes('rock') ||
          titleNorm.includes('metal')
        );
      }
      if (instrument === 'bajo') {
        return (
          hasAnyTag(tags, ['rock', 'pop', 'bajo-5', 'alternancia', 'raking', 'raiz y quinta', 'raiz y octava', 'pentatonica']) ||
          titleNorm.includes('rock')
        );
      }
      return false;

    case 'camino-popular':
      return (
        hasAnyTag(tags, ['bossa', 'tango', 'bordoneo', 'tradicional', 'folclore', 'pop', 'i-iv-v', 'i-vi-iv-v', 'vals']) ||
        titleNorm.includes('bossa') ||
        titleNorm.includes('tango')
      );

    default:
      return false;
  }
}

/** Ordena prácticas progresivamente por dificultad (level 1–5) y luego por título. */
function sortByDifficulty(a, b) {
  return (a.level - b.level) || a.title.localeCompare(b.title, 'es-AR');
}

/** Calcula métricas de avance y la próxima práctica pendiente de un conjunto ordenado. */
function computeGoalProgress(practices, progress) {
  let masteredCount = 0;
  let inProgressCount = 0;
  let nextPractice = null;

  for (const pr of practices) {
    const status = progress ? progress.getPracticeStatus(pr.id, pr.tempo.target) : 'nueva';
    if (status === 'dominada') {
      masteredCount += 1;
    } else {
      if (status === 'en-curso') inProgressCount += 1;
      if (!nextPractice) nextPractice = pr;
    }
  }

  // Si ya hay alguna "en-curso", priorizarla como próxima recomendada
  if (progress) {
    const activeInProg = practices.find((pr) => progress.getPracticeStatus(pr.id, pr.tempo.target) === 'en-curso');
    if (activeInProg) nextPractice = activeInProg;
  }

  const totalCount = practices.length;
  const progressPct = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

  return {
    masteredCount,
    inProgressCount,
    totalCount,
    progressPct,
    completed: totalCount > 0 && masteredCount >= totalCount,
    nextPractice: nextPractice || practices[0] || null
  };
}

/**
 * Construye los 6 Objetivos Técnicos para un instrumento con sus prácticas ordenadas por dificultad
 * y sus métricas de avance en vivo.
 * @param {string} instrument Instrumento activo.
 * @param {import('../models/Practice.js').Practice[]} instrumentPractices Prácticas del instrumento.
 * @param {import('../models/UserProgress.js').UserProgress|null} progress Progreso actual.
 * @returns {Array<object>} Lista de objetivos técnicos enriquecidos.
 */
export function getTechnicalGoalsForInstrument(instrument, instrumentPractices, progress = null) {
  const list = (instrumentPractices || []).filter((p) => !p.isRepertoire && p.category !== 'repertorio');

  return TECHNICAL_GOALS.map((goalDef) => {
    const practices = list
      .filter((pr) => classifyPracticeTechnicalGoals(pr).includes(goalDef.id))
      .sort(sortByDifficulty);

    const metrics = computeGoalProgress(practices, progress);
    return {
      ...goalDef,
      subtitle: getGoalSubtitleForInstrument(goalDef, instrument),
      practices,
      ...metrics
    };
  });
}

/**
 * Construye los Caminos de estilo pertinentes al instrumento activo, organizados en etapas pedagógicas
 * (Técnica → Ritmo → Armonía/Lectura → Repertorio), cada una ordenada de menor a mayor dificultad.
 * @param {string} instrument Instrumento activo.
 * @param {import('../models/Practice.js').Practice[]} instrumentPractices Prácticas del instrumento.
 * @param {import('../models/UserProgress.js').UserProgress|null} progress Progreso actual.
 * @returns {Array<object>} Lista de caminos de estilo enriquecidos.
 */
export function getStylePathsForInstrument(instrument, instrumentPractices, progress = null) {
  const list = instrumentPractices || [];

  return STYLE_PATHS
    .filter((pathDef) => pathDef.instruments.includes(instrument))
    .map((pathDef) => {
      const matched = list.filter((pr) => matchesStylePath(pr, pathDef, instrument));
      const stages = PATH_STAGE_ORDER
        .map((stage) => ({
          id: stage.id,
          title: stage.title,
          practices: matched
            .filter((pr) => resolvePathStageForPractice(pr) === stage.id)
            .sort(sortByDifficulty)
        }))
        .filter((st) => st.practices.length > 0);

      const orderedPractices = stages.flatMap((st) => st.practices);
      const metrics = computeGoalProgress(orderedPractices, progress);

      const waveApplies =
        Boolean(pathDef.plannedWave) &&
        (!Array.isArray(pathDef.plannedWaveInstruments) || pathDef.plannedWaveInstruments.includes(instrument));

      return {
        ...pathDef,
        subtitle: getGoalSubtitleForInstrument(pathDef, instrument),
        plannedWaveLabel: waveApplies ? PLANNED_WAVE_LABELS[pathDef.plannedWave] || null : null,
        stages,
        practices: orderedPractices,
        ...metrics
      };
    });
}

/**
 * Resuelve el objetivo activo del usuario para el instrumento dado (técnico o camino de estilo).
 * Si el usuario todavía no eligió uno explícito, selecciona inteligentemente el primer objetivo con
 * progreso en curso o el primer objetivo técnico con prácticas disponibles.
 * @param {string} instrument Instrumento activo.
 * @param {{ kind?: 'technical'|'path', id?: string }|null} activeGoalRef Preferencia guardada.
 * @param {import('../models/Practice.js').Practice[]} instrumentPractices Prácticas del instrumento.
 * @param {import('../models/UserProgress.js').UserProgress|null} progress Progreso actual.
 * @returns {object|null} Objetivo resuelto con sus prácticas y métricas.
 */
export function resolveActiveGoal(instrument, activeGoalRef, instrumentPractices, progress = null) {
  const techGoals = getTechnicalGoalsForInstrument(instrument, instrumentPractices, progress);
  const stylePaths = getStylePathsForInstrument(instrument, instrumentPractices, progress);

  if (activeGoalRef?.id) {
    const pool = activeGoalRef.kind === 'path' ? stylePaths : activeGoalRef.kind === 'technical' ? techGoals : [...stylePaths, ...techGoals];
    const exact = pool.find((g) => g.id === activeGoalRef.id && g.practices.length > 0);
    if (exact) return exact;
  }

  // Por defecto: si algún camino o meta técnica ya tiene actividad "en-curso", destacarlo
  const withActivity = [...stylePaths, ...techGoals].find((g) => g.inProgressCount > 0 && !g.completed);
  if (withActivity) return withActivity;

  // Sino, el primer camino con prácticas o primer objetivo técnico con prácticas
  return (
    stylePaths.find((g) => g.practices.length > 0) ||
    techGoals.find((g) => g.practices.length > 0) ||
    techGoals[0] ||
    null
  );
}

/**
 * Construye una rutina guiada (~15 minutos) enfocada en un Objetivo Técnico o Camino de Estilo.
 * Prioriza ejercicios pendientes ordenados de menor a mayor dificultad y completa con variedad musical.
 * @param {object|null} goal Objetivo técnico o camino resuelto.
 * @param {import('../models/Practice.js').Practice[]} instrumentPractices Todas las prácticas del instrumento.
 * @param {import('../models/UserProgress.js').UserProgress|null} progress Progreso del usuario.
 * @returns {{ title: string, goalId: string|null, goalKind: string|null, totalMinutes: number, items: Array<object> }} Rutina guiada.
 */
export function buildGoalRoutine(goal, instrumentPractices, progress = null) {
  const all = instrumentPractices || [];
  if (all.length === 0) {
    return { title: 'Sesión de hoy', goalId: goal?.id || null, goalKind: goal?.kind || null, totalMinutes: 0, items: [] };
  }

  const pickPending = (pool, usedIds) => {
    const avail = (pool || []).filter((p) => !usedIds.has(p.id));
    if (avail.length === 0) return null;
    if (!progress) return avail[0];
    return (
      avail.find((p) => progress.getPracticeStatus(p.id, p.tempo.target) === 'en-curso') ||
      avail.find((p) => progress.getPracticeStatus(p.id, p.tempo.target) === 'nueva') ||
      avail[0]
    );
  };

  const items = [];
  const usedIds = new Set();

  if (goal && goal.kind === 'path' && Array.isArray(goal.stages) && goal.stages.length > 0) {
    const stageMinutes = { tecnica: 3, ritmo: 4, armonia: 4, repertorio: 4 };
    const stageRole = { tecnica: 'Técnica base', ritmo: 'Ritmo / Lenguaje', armonia: 'Armonía / Lectura', repertorio: 'Repertorio' };
    for (const st of goal.stages) {
      const picked = pickPending(st.practices, usedIds);
      if (picked) {
        usedIds.add(picked.id);
        items.push({
          role: stageRole[st.id] || st.title,
          practice: picked,
          practiceId: picked.id,
          minutes: stageMinutes[st.id] || 4
        });
      }
      if (items.length >= 4) break;
    }
  } else if (goal && Array.isArray(goal.practices) && goal.practices.length > 0) {
    // Objetivo técnico: 2 ejercicios principales del objetivo + 1 complemento de lectura/ritmo + 1 aplicación
    const first = pickPending(goal.practices, usedIds);
    if (first) {
      usedIds.add(first.id);
      items.push({ role: 'Foco principal', practice: first, practiceId: first.id, minutes: 5 });
    }
    const second = pickPending(goal.practices, usedIds);
    if (second) {
      usedIds.add(second.id);
      items.push({ role: 'Consolidación', practice: second, practiceId: second.id, minutes: 4 });
    }
    const repPool = all.filter((p) => p.isRepertoire).sort(sortByDifficulty);
    const rep = pickPending(repPool, usedIds);
    if (rep) {
      usedIds.add(rep.id);
      items.push({ role: 'Aplicación musical', practice: rep, practiceId: rep.id, minutes: 5 });
    }
  }

  // Si quedaron menos de 3 bloques (por ejemplo, un catálogo pequeño en pruebas), completar desde el pool del instrumento
  if (items.length < 3) {
    const remaining = [...all].sort(sortByDifficulty);
    while (items.length < Math.min(3, remaining.length)) {
      const next = pickPending(remaining, usedIds);
      if (!next) break;
      usedIds.add(next.id);
      items.push({
        role: items.length === 0 ? 'Calentamiento' : 'Práctica complementaria',
        practice: next,
        practiceId: next.id,
        minutes: 4
      });
    }
  }

  return {
    title: goal ? `Sesión: ${goal.shortTitle || goal.title}` : 'Sesión de hoy',
    goalId: goal?.id || null,
    goalKind: goal?.kind || null,
    totalMinutes: items.reduce((acc, it) => acc + it.minutes, 0),
    items
  };
}
