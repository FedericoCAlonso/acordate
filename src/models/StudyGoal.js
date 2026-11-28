/**
 * Etiquetas pedagógicas de dificultad (1 a 5) sin bloqueos ni candados.
 */
export const DIFFICULTY_LABELS = Object.freeze({
  1: 'Inicial',
  2: 'Básico',
  3: 'Intermedio',
  4: 'Avanzado',
  5: 'Maestro'
});

/**
 * Devuelve la etiqueta legible de dificultad para un nivel numérico (1–5).
 * @param {number} level Nivel de dificultad (1 a 5).
 * @returns {string} Etiqueta legible (ej. "Inicial", "Intermedio").
 */
export function getDifficultyLabel(level) {
  return DIFFICULTY_LABELS[Number(level)] || DIFFICULTY_LABELS[1];
}

/**
 * Orden pedagógico de etapas dentro de un Camino musical / de estilo.
 */
export const PATH_STAGE_ORDER = Object.freeze([
  { id: 'tecnica', title: '1. Técnica y articulación' },
  { id: 'ritmo', title: '2. Ritmo y lenguaje' },
  { id: 'armonia', title: '3. Armonía, escalas y lectura' },
  { id: 'repertorio', title: '4. Repertorio aplicado' }
]);

/**
 * Etiquetas breves para olas de ampliación curricular planificadas.
 */
export const PLANNED_WAVE_LABELS = Object.freeze({
  'ola-a': 'Ampliación de catálogo en Ola A (Funk, Soul y Neo-Soul)',
  'ola-b': 'Ampliación de catálogo en Ola B (Rock, Hard Rock y Metal)',
  'ola-c': 'Ampliación de repertorio y estudios en Ola C (Piano Clásico)'
});

/**
 * Definición oficial de los 6 Objetivos Técnicos (fundamentos transversales)
 * con foco pedagógico adaptado a cada instrumento.
 */
export const TECHNICAL_GOALS = Object.freeze([
  {
    id: 'mano-derecha',
    kind: 'technical',
    title: 'Mano derecha y articulación',
    shortTitle: 'Mano derecha',
    icon: 'tune',
    subtitles: {
      'guitarra-clasica': 'Arpegios p–i–m–a, apoyando/tirando, trémolo y control de timbre',
      guitarra: 'Púa alterna, string skipping, rasgueo y articulación limpia',
      bajo: 'Alternancia índice–medio (i–m), raking, pulgar móvil y ataque parejo',
      piano: 'Articulación legato/staccato, muñeca libre y pedal de sustain'
    }
  },
  {
    id: 'mano-izquierda',
    kind: 'technical',
    title: 'Mano izquierda e independencia',
    shortTitle: 'Mano izquierda',
    icon: 'layers',
    subtitles: {
      'guitarra-clasica': 'Ligados, media cejilla, traslados con dedo guía y polifonía',
      guitarra: 'Ligados (hammer-on / pull-off), cejillas, dobles paradas y posiciones',
      bajo: 'Digitación Simandl, muting izquierdo, economía de movimiento y 5 cuerdas',
      piano: 'Independencia de manos, paso de pulgar y coordinación polirrítmica'
    }
  },
  {
    id: 'conocimiento-instrumento',
    kind: 'technical',
    title: 'Conocimiento del instrumento y escalas',
    shortTitle: 'Escalas y mapa',
    icon: 'scales',
    subtitles: {
      'guitarra-clasica': 'Posiciones del mástil, escalas en 1–2 octavas y armónicos naturales',
      guitarra: 'Mapa del mástil, CAGED, escalas, modos y arpegios de tríadas',
      bajo: 'Posiciones en el mástil, escalas, modos y arpegios en 4 y 5 cuerdas',
      piano: 'Escalas mayores/menores con teclas negras y arpegios a dos octavas'
    }
  },
  {
    id: 'ritmo-groove',
    kind: 'technical',
    title: 'Ritmo y groove',
    shortTitle: 'Ritmo y groove',
    icon: 'metronome',
    subtitles: {
      'guitarra-clasica': 'Pulso estable, compases 3/4 y 6/8 y patrones de acompañamiento',
      guitarra: 'Pulso, síncopa, comping en semicorcheas y rasgueo rítmico',
      bajo: 'Pulso, groove raíz–octava, ghost notes, shuffle, tango y síncopa',
      piano: 'Pulso estable, comping rítmico, shuffle y coordinación en gran pentagrama'
    }
  },
  {
    id: 'armonia-voicings',
    kind: 'technical',
    title: 'Armonía y voicings',
    shortTitle: 'Armonía y acordes',
    icon: 'chords',
    subtitles: {
      'guitarra-clasica': 'Acordes abiertos, inversiones, cadencias ii–V–I y conducción de voces',
      guitarra: 'Formas, cambios de acorde, inversiones, campo armónico y conducción',
      bajo: 'Walking bass, arpegios de séptima, inversiones y conducción armónica',
      piano: 'Voicings shell y rootless, inversiones, conducción de voces y comping'
    }
  },
  {
    id: 'lectura',
    kind: 'technical',
    title: 'Lectura musical',
    shortTitle: 'Lectura',
    icon: 'book',
    subtitles: {
      'guitarra-clasica': 'Primera vista en 1.ª posición, bajos/primas y estudios a dos voces',
      guitarra: 'Lectura en clave de Sol por posiciones (I, II–III, V y VII)',
      bajo: 'Lectura en clave de Fa: cuerdas al aire, Simandl y registro agudo',
      piano: 'Lectura en gran pentagrama e independencia en clave de Fa'
    }
  }
]);

/**
 * Definición oficial de los Caminos de estilo (objetivos musicales integradores).
 * Cada instrumento muestra únicamente los caminos pertinentes a su lenguaje.
 */
export const STYLE_PATHS = Object.freeze([
  {
    id: 'camino-barroco',
    kind: 'path',
    title: 'Dominar el Barroco',
    shortTitle: 'Barroco',
    icon: 'book',
    instruments: ['guitarra-clasica', 'piano', 'bajo'],
    styles: ['barroco'],
    plannedWave: null,
    subtitles: {
      'guitarra-clasica': 'Polifonía a dos voces, arpegios y obras de Bach, Weiss, Sanz y Visée',
      piano: 'Independencia de manos, contrapunto e invenciones y minuetos de Bach',
      bajo: 'Bach y Barroco en bajo eléctrico: lectura en clave de Fa, arpegios y Suites para cello'
    }
  },
  {
    id: 'camino-clasico-romantico',
    kind: 'path',
    title: 'Clásico y Romántico',
    shortTitle: 'Clásico / Romántico',
    icon: 'music',
    instruments: ['guitarra-clasica', 'piano'],
    styles: ['clasico-romantico'],
    plannedWave: null,
    subtitles: {
      'guitarra-clasica': 'Estudios de Carcassi, Sor, Giuliani, Tárrega y repertorio de concierto',
      piano: 'Articulación, escalas con paso de pulgar, pedal y repertorio clásico-romántico'
    }
  },
  {
    id: 'camino-jazz',
    kind: 'path',
    title: 'Lenguaje Jazz',
    shortTitle: 'Jazz',
    icon: 'target',
    instruments: ['guitarra', 'bajo', 'piano'],
    styles: ['jazz'],
    plannedWave: null,
    subtitles: {
      guitarra: 'Voicings shell y drop-2, ii–V–I, conducción de voces y standards',
      bajo: 'Walking bass, arpegios de séptima, aproximación cromática y standards',
      piano: 'Voicings shell y rootless, comping swing, ii–V–I y standards'
    }
  },
  {
    id: 'camino-blues',
    kind: 'path',
    title: 'Blues y Shuffle',
    shortTitle: 'Blues',
    icon: 'flame',
    instruments: ['guitarra', 'bajo', 'piano'],
    styles: ['blues'],
    plannedWave: null,
    subtitles: {
      guitarra: 'Pentatónica, dobles paradas, forma de 12 compases y standards de blues',
      bajo: 'Blues shuffle 12/8, walking sobre dominantes y líneas de 12 compases',
      piano: 'Shuffle en gran pentagrama, acordes dominantes y standards de blues'
    }
  },
  {
    id: 'camino-funk',
    kind: 'path',
    title: 'Groove Funk',
    shortTitle: 'Funk',
    icon: 'metronome',
    instruments: ['guitarra', 'bajo', 'piano'],
    styles: ['funk'],
    plannedWave: null,
    subtitles: {
      guitarra: 'Semicorcheas constantes, muteo/chicks, síncopa y tríadas agudas',
      bajo: 'Muting, ghost notes, síncopa en semicorcheas y groove compacto',
      piano: 'Comping sincopado tipo Clavinet/Rhodes y control rítmico preciso'
    }
  },
  {
    id: 'camino-soul-neosoul',
    kind: 'path',
    title: 'Soul y Neo-Soul',
    shortTitle: 'Soul / Neo-Soul',
    icon: 'star',
    instruments: ['guitarra', 'bajo', 'piano'],
    styles: ['soul', 'neosoul'],
    plannedWave: null,
    subtitles: {
      guitarra: 'Dobles paradas en terceras y sextas, ligados y voicings extendidos',
      bajo: 'Pocket atrasado, líneas melódicas con notas de paso y groove soul',
      piano: 'Voicings extendidos, pedal sincopado y conducción cromática suave'
    }
  },
  {
    id: 'camino-rock-metal',
    kind: 'path',
    title: 'Rock, Hard Rock y Metal',
    shortTitle: 'Rock / Metal',
    icon: 'wand',
    instruments: ['guitarra', 'bajo'],
    styles: ['rock', 'hard-rock', 'metal'],
    plannedWave: null,
    subtitles: {
      guitarra: 'Púa alterna, ligados, string skipping, riffs y técnica de rock/metal',
      bajo: 'Ataque veloz, groove rock moderno, octavas y líneas en 4 y 5 cuerdas'
    }
  },
  {
    id: 'camino-popular',
    kind: 'path',
    title: 'Bossa, Tango y Popular',
    shortTitle: 'Popular / Bossa',
    icon: 'music',
    instruments: ['guitarra-clasica', 'guitarra', 'bajo', 'piano'],
    styles: ['bossa', 'tango', 'tradicional'],
    plannedWave: null,
    subtitles: {
      'guitarra-clasica': 'Folclore, temas tradicionales y tango arreglado para guitarra clásica',
      guitarra: 'Bossa nova, tango, folclore y acompañamientos populares',
      bajo: 'Tango rioplatense (bordoneo), bossa nova y bases de música popular',
      piano: 'Bossa nova, acompañamiento popular y conducción armónica fluida'
    }
  }
]);

/**
 * Busca la definición de un objetivo técnico por su ID.
 * @param {string} id Identificador del objetivo técnico.
 * @returns {object|null} Definición o null.
 */
export function getTechnicalGoalById(id) {
  return TECHNICAL_GOALS.find((g) => g.id === id) || null;
}

/**
 * Busca la definición de un camino de estilo por su ID.
 * @param {string} id Identificador del camino.
 * @returns {object|null} Definición o null.
 */
export function getStylePathById(id) {
  return STYLE_PATHS.find((p) => p.id === id) || null;
}

/**
 * Devuelve el subtítulo pedagógico adaptado al instrumento para un objetivo o camino.
 * @param {object} goalDef Definición de objetivo técnico o camino.
 * @param {string} instrument Instrumento activo.
 * @returns {string} Subtítulo localizado al instrumento.
 */
export function getGoalSubtitleForInstrument(goalDef, instrument) {
  if (!goalDef?.subtitles) return '';
  return goalDef.subtitles[instrument] || Object.values(goalDef.subtitles)[0] || '';
}
