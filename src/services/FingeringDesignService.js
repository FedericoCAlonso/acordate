import { getCuratedVoicingsForChord } from '../data/voicings.js';
import { Chord } from '../models/Chord.js';
import { PRESET_TUNINGS, Tuning } from '../models/Tuning.js';
import { Voicing } from '../models/Voicing.js';
import { computePianoVoiceLeading, generatePianoVoicings } from './PianoVoicingService.js';
import { VoicingGenerator } from './VoicingGenerator.js';

/**
 * Instrumentos seleccionables para el diseño y visualización de digitaciones de acordes.
 */
export const VOICING_INSTRUMENT_OPTIONS = [
  { id: 'guitarra', label: 'Guitarra (6c)', tuningId: 'guitar-standard', baseInstrument: 'guitar' },
  { id: 'guitarra-clasica', label: 'Guitarra clásica', tuningId: 'guitar-standard', baseInstrument: 'guitar' },
  { id: 'bajo', label: 'Bajo (4c)', tuningId: 'bass-4-standard', baseInstrument: 'bass' },
  { id: 'bajo-5', label: 'Bajo (5c)', tuningId: 'bass-5-standard', baseInstrument: 'bass' },
  { id: 'piano', label: 'Piano', tuningId: null, baseInstrument: 'piano' }
];

/**
 * Catálogo de criterios musicales y técnicos para plantear distintos diseños de digitación
 * sobre una misma progresión de acordes, según el especialista en teoría y técnica instrumental.
 */
export const FINGERING_DESIGN_CRITERIA = {
  'conduccion-minima': {
    id: 'conduccion-minima',
    label: 'Conducción mínima de voces',
    shortLabel: 'Conducción mínima',
    instruments: ['guitarra', 'guitarra-clasica', 'bajo', 'bajo-5'],
    description: 'Minimiza el movimiento total de semitonos entre acordes consecutivos, conservando notas comunes y enlaces por semitono/tono.',
    pedagogicalTip: 'Observá qué dedos pueden quedar apoyados como pivote entre un acorde y el siguiente.'
  },
  'posicion-abierta': {
    id: 'posicion-abierta',
    label: 'Posición abierta (trastes 1–4)',
    shortLabel: 'Posición abierta',
    instruments: ['guitarra', 'guitarra-clasica'],
    description: 'Prioriza cuerdas al aire y primera posición para máxima resonancia acústica, arpegios p-i-m-a y baja tensión en mano izquierda.',
    pedagogicalTip: 'Dejá resonar las cuerdas al aire mientras anticipás los dedos del siguiente acorde.'
  },
  'zona-fija-media': {
    id: 'zona-fija-media',
    label: 'Zona fija del mango (trastes 5–9)',
    shortLabel: 'Zona fija (5–9)',
    instruments: ['guitarra', 'guitarra-clasica', 'bajo', 'bajo-5'],
    description: 'Mantiene toda la progresión dentro de la región central del mango para evitar traslados bruscos de mano izquierda.',
    pedagogicalTip: 'Pensá en una «caja» de 4–5 trastes y resolvé cada cambio dentro de esa misma zona.'
  },
  'shell-guia': {
    id: 'shell-guia',
    label: 'Acordes Shell / Notas guía (3.ª y 7.ª)',
    shortLabel: 'Shell / Guía',
    instruments: ['guitarra', 'bajo', 'bajo-5'],
    description: 'Voicings económicos de 2–3 notas (R–3–7 / R–7–3 o díadas en bajo), ideales para swing, bossa, tempos rápidos y no invadir al solista.',
    pedagogicalTip: 'Escuchá cómo la 7.ª de cada acorde resuelve medio tono hacia la 3.ª del siguiente.'
  },
  'drop-2-cantable': {
    id: 'drop-2-cantable',
    label: 'Drop 2 / Voz superior cantable',
    shortLabel: 'Drop 2 cantable',
    instruments: ['guitarra', 'guitarra-clasica'],
    description: 'Prioriza voicings Drop 2 y bloques en cuerdas agudas buscando que la voz más aguda trace una melodía suave (estilo chord-melody).',
    pedagogicalTip: 'Proyectá suavemente la nota más aguda para que la progresión suene con sentido melódico.'
  },
  'bajo-enlazado': {
    id: 'bajo-enlazado',
    label: 'Bajo enlazado por grado conjunto',
    shortLabel: 'Bajo enlazado',
    instruments: ['guitarra', 'guitarra-clasica', 'bajo', 'bajo-5'],
    description: 'Elige inversiones y posiciones donde la nota más grave avance por grados conjuntos o semitonos, generando una línea de bajo fluida.',
    pedagogicalTip: 'Seguí con el oído la línea del bajo independiente como si fuera una segunda melodía.'
  },
  'bajo-acordes-altos': {
    id: 'bajo-acordes-altos',
    label: 'Acordes de bajo (registro medio-agudo)',
    shortLabel: 'Acordes de bajo',
    instruments: ['bajo', 'bajo-5'],
    description: 'Voicings idiomáticos para bajo eléctrico (décimas, shells en cuerdas A–D–G y tríadas desde traste 5+) respetando el Low Interval Limit.',
    pedagogicalTip: 'Evitá intervalos cerrados debajo del traste 5 en cuerdas graves para mantener claridad armónica.'
  },
  'piano-enlazado': {
    id: 'piano-enlazado',
    label: 'Piano: conducción suave (inversiones)',
    shortLabel: 'Enlazado',
    instruments: ['piano'],
    pianoStyle: 'cerrado',
    description: 'Enlaza tríadas y cuatríadas con inversiones cerradas en mano derecha y bajo claro en mano izquierda, manteniendo notas comunes.',
    pedagogicalTip: 'Dejá apoyadas las notas comunes entre acordes y mové solo los dedos necesarios.'
  },
  'piano-shell': {
    id: 'piano-shell',
    label: 'Piano: Shell / Drop 2 (dos manos)',
    shortLabel: 'Shell / Drop 2',
    instruments: ['piano'],
    pianoStyle: 'shell',
    description: 'Combina esqueletos R–7 / R–5 en mano izquierda con 3.ª, color y tensiones limpias en mano derecha respetando el Low Interval Limit.',
    pedagogicalTip: 'Escuchá el enlace por semitono entre la 7.ª de un acorde y la 3.ª del siguiente.'
  },
  'piano-rootless': {
    id: 'piano-rootless',
    label: 'Piano: Rootless Jazz (Bill Evans MI)',
    shortLabel: 'Rootless MI',
    instruments: ['piano'],
    pianoStyle: 'rootless',
    description: 'Voicings Tipo A y B en mano izquierda sin fundamental, dejando la mano derecha libre para melodía o improvisación.',
    pedagogicalTip: 'Alterná entre Tipo A (3–5–7–9) y Tipo B (7–9–3–5) sobre los ii–V–I.'
  }
};

/**
 * Normaliza un identificador de instrumento hacia uno de los 5 instrumentos de digitación soportados.
 * @param {string} instrument Identificador de instrumento.
 * @returns {'guitarra'|'guitarra-clasica'|'bajo'|'bajo-5'|'piano'} Instrumento normalizado.
 */
export function normalizeVoicingInstrument(instrument) {
  if (instrument === 'piano') return 'piano';
  if (instrument === 'bajo-5' || instrument === 'bass-5') return 'bajo-5';
  if (instrument === 'bajo' || instrument === 'bass') return 'bajo';
  if (instrument === 'guitarra-clasica' || instrument === 'classical') return 'guitarra-clasica';
  return 'guitarra';
}

/**
 * Devuelve la afinación Tuning correspondiente al instrumento de digitación elegido (en piano usa respaldo neutro).
 * @param {string} voicingInstrument Instrumento ('guitarra' | 'guitarra-clasica' | 'bajo' | 'bajo-5' | 'piano').
 * @returns {Tuning} Afinación estándar del instrumento.
 */
export function getTuningForVoicingInstrument(voicingInstrument) {
  const norm = normalizeVoicingInstrument(voicingInstrument);
  const opt = VOICING_INSTRUMENT_OPTIONS.find((o) => o.id === norm) || VOICING_INSTRUMENT_OPTIONS[0];
  return new Tuning(PRESET_TUNINGS[opt.tuningId] || PRESET_TUNINGS['guitar-standard']);
}

/**
 * Servicio de dominio puro que implementa los criterios del especialista en teoría musical
 * y técnica instrumental para diseñar, evaluar y comparar distintas digitaciones sobre un mismo tema.
 */
export class FingeringDesignService {
  /**
   * Inicializa el diseñador con un generador de voicings inyectable.
   * @param {VoicingGenerator} [voicingGenerator] Generador algorítmico de voicings.
   */
  constructor(voicingGenerator = new VoicingGenerator()) {
    /** Generador algorítmico de voicings para ampliar candidatos cuando hace falta. */
    this._gen = voicingGenerator;
  }

  /**
   * Lista los criterios de diseño de digitación disponibles para el instrumento seleccionado.
   * @param {string} voicingInstrument Instrumento elegido.
   * @returns {Array<object>} Lista de criterios ordenados pedagógicamente.
   */
  getAvailableCriteria(voicingInstrument) {
    const norm = normalizeVoicingInstrument(voicingInstrument);
    return Object.values(FINGERING_DESIGN_CRITERIA).filter((c) => c.instruments.includes(norm));
  }

  /**
   * Devuelve el criterio de digitación predeterminado más adecuado para el instrumento y estilo de práctica.
   * @param {string} voicingInstrument Instrumento elegido.
   * @param {object|null} [practice=null] Práctica actual (para adaptar al estilo jazz/clásica/nivel).
   * @returns {string} ID del criterio recomendado.
   */
  getRecommendedCriterion(voicingInstrument, practice = null) {
    const norm = normalizeVoicingInstrument(voicingInstrument);
    if (norm === 'piano') {
      if (practice?.style === 'jazz' || practice?.style === 'bossa') return 'piano-shell';
      return 'piano-enlazado';
    }
    if (norm === 'bajo' || norm === 'bajo-5') {
      return 'bajo-acordes-altos';
    }
    if (norm === 'guitarra-clasica') {
      return practice?.level && practice.level >= 4 ? 'conduccion-minima' : 'posicion-abierta';
    }
    if (practice?.style === 'jazz' || practice?.style === 'bossa') {
      return 'shell-guia';
    }
    if (practice?.level && practice.level <= 2) {
      return 'posicion-abierta';
    }
    return 'conduccion-minima';
  }

  /**
   * Reúne todos los voicings candidatos (curados, propios del usuario y sugeridos algorítmicamente)
   * para un acorde concreto en el instrumento elegido, sin duplicados.
   * @param {string} chordSymbol Símbolo de acorde americano.
   * @param {string} voicingInstrument Instrumento destino.
   * @param {Array<object>} [customChords=[]] Acordes propios guardados en UserProgress.
   * @returns {Voicing[]} Lista deduplicada de voicings ejecutables.
   */
  getCandidateVoicingsForChord(chordSymbol, voicingInstrument, customChords = []) {
    const norm = normalizeVoicingInstrument(voicingInstrument);
    if (norm === 'piano') {
      try {
        return generatePianoVoicings(chordSymbol);
      } catch {
        return [];
      }
    }
    const tuning = getTuningForVoicingInstrument(norm);
    const isBass = tuning.instrument === 'bass';
    const baseInst = isBass ? 'bass' : 'guitar';

    const pool = [];
    const seenKeys = new Set();

    const pushUnique = (v) => {
      if (!v) return;
      const inst = v instanceof Voicing ? v : new Voicing(v);
      if (inst.frets.length !== tuning.stringCount) return;
      const key = inst.frets.map((f) => (f === null ? 'x' : f)).join('-');
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      pool.push(inst);
    };

    // 1) Acordes propios del usuario que coincidan con el acorde y cantidad de cuerdas
    const targetChord = Chord.parse(chordSymbol).americanSymbol;
    for (const raw of customChords || []) {
      try {
        if (Chord.parse(raw.chord).americanSymbol === targetChord) {
          pushUnique(raw);
        }
      } catch {
        // Ignora acordes mal formados
      }
    }

    // 2) Voicings curados de la biblioteca para la afinación exacta (4c, 5c o guitarra 6c)
    const curated = getCuratedVoicingsForChord(chordSymbol, baseInst, tuning);
    for (const v of curated) pushUnique(v);

    // 3) Si hay pocos candidatos (o para ofrecer más inversiones/zonas), complementa con el generador
    if (pool.length < 6) {
      try {
        const sets = isBass
          ? (tuning.stringCount === 5 ? [[1, 3, 4], [2, 3, 4], [1, 4], [0, 2, 3]] : [[0, 2, 3], [1, 2, 3], [0, 3]])
          : [[1, 2, 3, 4], [2, 3, 4, 5], [0, 2, 3, 4]];
        for (const stringSet of sets) {
          const generated = this._gen.generate(chordSymbol, {
            tuning,
            stringSet,
            minFret: isBass ? 3 : 0,
            maxFret: isBass ? 16 : 12,
            allowSkippedStrings: true,
            limit: 4
          });
          for (const g of generated) pushUnique(g);
        }
      } catch {
        // Si algún acorde raro falla en generación, conserva los curados
      }
    }

    return pool;
  }

  /**
   * Diseña la secuencia óptima de digitaciones para una progresión completa según el criterio elegido,
   * usando programación dinámica (camino de costo mínimo) para equilibrar idoneidad individual
   * y fluidez de transición entre acordes consecutivos.
   * @param {object} params Parámetros de diseño.
   * @param {Array<object>} params.steps Pasos de la progresión ({ chord, bars, section, voicingId }).
   * @param {string} [params.voicingInstrument='guitarra'] Instrumento de digitación.
   * @param {string} [params.criterionId='conduccion-minima'] Criterio musical/técnico a aplicar.
   * @param {Array<object>} [params.customChords=[]] Voicings propios del usuario.
   * @param {Record<number, Voicing|string>} [params.overrides={}] Anulaciones manuales por índice de paso.
   * @returns {object} Plan de digitación completo con pasos enriquecidos, candidatos y métricas.
   */
  designProgression({
    steps = [],
    voicingInstrument = 'guitarra',
    criterionId = 'conduccion-minima',
    customChords = [],
    overrides = {}
  }) {
    const normInst = normalizeVoicingInstrument(voicingInstrument);
    const tuning = getTuningForVoicingInstrument(normInst);
    const available = this.getAvailableCriteria(normInst);
    const criterion =
      available.find((c) => c.id === criterionId) ||
      available[0] ||
      FINGERING_DESIGN_CRITERIA['conduccion-minima'];

    if (!Array.isArray(steps) || steps.length === 0) {
      return {
        criterion,
        voicingInstrument: normInst,
        tuning,
        steps: [],
        metrics: {
          averageFret: 0,
          maxShiftFrets: 0,
          totalVoiceLeadingSemitones: 0,
          avgVoiceLeadingSemitones: 0,
          commonTonesTotal: 0,
          bassMotionSemitones: 0,
          summaryLabel: 'Sin acordes'
        }
      };
    }

    // Ruta nativa de Piano: conducción de voces Viterbi sobre voicings pianísticos (MI + MD)
    if (normInst === 'piano') {
      const pianoStyle = criterion.pianoStyle || 'todos';
      const led = computePianoVoiceLeading(
        steps.map((s) => s.chord),
        { style: pianoStyle }
      );
      let cursorBar = 1;
      let totalVl = 0;
      let commonTotal = 0;
      const enrichedSteps = steps.map((step, idx) => {
        const candidates = this.getCandidateVoicingsForChord(step.chord, 'piano');
        const override = overrides[idx];
        const manualVoicing = override
          ? (override?.isPianoVoicing ? override : candidates.find((c) => c.id === override) || null)
          : null;
        const autoEntry = led[idx] || null;
        const voicing = manualVoicing || autoEntry?.voicing || candidates[0] || null;
        const startMeasure = cursorBar;
        cursorBar += Number(step.bars) || 1;
        if (idx > 0 && autoEntry) {
          totalVl += autoEntry.voiceLeadingCost || 0;
          commonTotal += autoEntry.commonTones || 0;
        }
        return {
          ...step,
          startMeasure: Math.floor(startMeasure),
          voicing,
          midis: voicing ? voicing.getMidiNotes() : [],
          candidates,
          isManualOverride: Boolean(manualVoicing),
          rationale: voicing ? voicing.label : ''
        };
      });
      const avgVl = steps.length > 1 ? Math.round((totalVl / (steps.length - 1)) * 10) / 10 : 0;
      return {
        criterion,
        voicingInstrument: 'piano',
        tuning: null,
        steps: enrichedSteps,
        metrics: {
          averageFret: 0,
          maxShiftFrets: 0,
          totalVoiceLeadingSemitones: totalVl,
          avgVoiceLeadingSemitones: avgVl,
          commonTonesTotal: commonTotal,
          bassMotionSemitones: 0,
          summaryLabel: `Piano · enlace ~${avgVl} st · ${commonTotal} notas comunes`
        }
      };
    }

    // 1) Obtiene los candidatos por paso (respetando overrides manuales si los hay)
    const candidatesPerStep = steps.map((step, idx) => {
      const all = this.getCandidateVoicingsForChord(step.chord, normInst, customChords);
      const override = overrides[idx];
      if (override) {
        const chosen = override instanceof Voicing
          ? override
          : all.find((v) => v.id === override) || null;
        if (chosen) {
          return { all, pool: [chosen] };
        }
      }
      return { all, pool: all.length > 0 ? all : [null] };
    });

    // 2) Programación dinámica (Viterbi) para optimizar costo individual + costo de transición
    const dpCosts = [];
    const dpBack = [];

    for (let i = 0; i < steps.length; i++) {
      const pool = candidatesPerStep[i].pool;
      const costs = new Array(pool.length).fill(Infinity);
      const back = new Array(pool.length).fill(-1);

      for (let j = 0; j < pool.length; j++) {
        const v = pool[j];
        const unary = this._unaryScore(v, criterion.id, normInst, tuning);
        if (i === 0) {
          costs[j] = unary;
        } else {
          const prevPool = candidatesPerStep[i - 1].pool;
          for (let k = 0; k < prevPool.length; k++) {
            const trans = this._transitionScore(prevPool[k], v, criterion.id, tuning);
            const total = dpCosts[i - 1][k] + unary + trans;
            if (total < costs[j]) {
              costs[j] = total;
              back[j] = k;
            }
          }
        }
      }
      dpCosts.push(costs);
      dpBack.push(back);
    }

    // Reconstruye el camino de costo mínimo desde el último paso
    const chosenIndices = new Array(steps.length).fill(0);
    let bestLast = 0;
    const lastRow = dpCosts[steps.length - 1];
    for (let j = 1; j < lastRow.length; j++) {
      if (lastRow[j] < lastRow[bestLast]) bestLast = j;
    }
    chosenIndices[steps.length - 1] = bestLast;
    for (let i = steps.length - 1; i > 0; i--) {
      chosenIndices[i - 1] = Math.max(0, dpBack[i][chosenIndices[i]]);
    }

    // 3) Construye pasos enriquecidos + métricas pedagógicas transparentes
    let fretSum = 0;
    let fretCount = 0;
    let maxShiftFrets = 0;
    let totalVoiceLeadingSemitones = 0;
    let commonTonesTotal = 0;
    let bassMotionSemitones = 0;
    let transitions = 0;

    const enrichedSteps = steps.map((step, idx) => {
      const voicing = candidatesPerStep[idx].pool[chosenIndices[idx]] || null;
      const prevVoicing = idx > 0 ? candidatesPerStep[idx - 1].pool[chosenIndices[idx - 1]] : null;
      const avgFret = this._averagePlayedFret(voicing);

      if (avgFret !== null) {
        fretSum += avgFret;
        fretCount += 1;
      }

      let linkInfo = null;
      if (prevVoicing && voicing) {
        linkInfo = this._measureTransition(prevVoicing, voicing, tuning);
        maxShiftFrets = Math.max(maxShiftFrets, linkInfo.fretShift);
        totalVoiceLeadingSemitones += linkInfo.voiceDistance;
        commonTonesTotal += linkInfo.commonTones;
        bassMotionSemitones += linkInfo.bassJump;
        transitions += 1;
      }

      return {
        ...step,
        voicing,
        voicingId: voicing?.id || step.voicingId || null,
        candidates: candidatesPerStep[idx].all,
        isManualOverride: Boolean(overrides[idx]),
        rationale: this._buildStepRationale(voicing, linkInfo, criterion.id, tuning)
      };
    });

    const averageFret = fretCount > 0 ? Math.round((fretSum / fretCount) * 10) / 10 : 0;
    const avgVoiceLeadingSemitones =
      transitions > 0 ? Math.round((totalVoiceLeadingSemitones / transitions) * 10) / 10 : 0;

    return {
      criterion,
      voicingInstrument: normInst,
      tuning,
      steps: enrichedSteps,
      metrics: {
        averageFret,
        maxShiftFrets: Math.round(maxShiftFrets * 10) / 10,
        totalVoiceLeadingSemitones,
        avgVoiceLeadingSemitones,
        commonTonesTotal,
        bassMotionSemitones,
        summaryLabel: `Traste medio ${averageFret || 1} · salto máx. ${Math.round(maxShiftFrets)} tr. · enlace ${avgVoiceLeadingSemitones} st`
      }
    };
  }

  /**
   * Resuelve una digitación físicamente ejecutable con economía de movimiento para un acorde
   * agregado o variación en vivo (`color9`, `color13`, `bluesNeighbor`, `invUp`, `sideSlipUp`,
   * `sideSlipDown` o `anticipation`), anclada a la posición actual (`baseVoicing`) y orientada
   * suavemente hacia el siguiente acorde (`nextVoicing`).
   *
   * @param {object} params Parámetros de resolución.
   * @param {string} params.chordSymbol Símbolo americano de la variación (ej. 'A13', 'D/A', 'Bb7').
   * @param {object|null} [params.baseVoicing=null] Voicing base del paso actual (Voicing o PianoVoicing).
   * @param {object|null} [params.nextVoicing=null] Voicing base del paso siguiente (para anticipaciones y enlace).
   * @param {string} [params.variant='base'] Tipo de variación armónica aplicada.
   * @param {string} [params.voicingInstrument='guitarra'] Instrumento activo.
   * @param {string} [params.criterionId='conduccion-minima'] Criterio de diseño activo.
   * @param {Array<object>} [params.customChords=[]] Acordes propios del usuario.
   * @returns {{ voicing: object, motionHint: string, fretShift: number, commonTones: number, sharedGrips: number, voiceDistance: number }|null} Resultado anclado o null.
   */
  resolveAnchoredVariationVoicing({
    chordSymbol,
    baseVoicing = null,
    nextVoicing = null,
    variant = 'base',
    voicingInstrument = 'guitarra',
    criterionId = 'conduccion-minima',
    customChords = []
  }) {
    if (!chordSymbol) return null;
    const normInst = normalizeVoicingInstrument(voicingInstrument);
    const isAnticipation = variant === 'anticipation';

    // 0) Anticipación: reutiliza directamente el voicing elegido del paso siguiente (0 movimiento extra)
    if (isAnticipation && nextVoicing) {
      if (normInst === 'piano') {
        const dist = baseVoicing ? this._pianoVoiceDistance(baseVoicing, nextVoicing) : 0;
        const common = baseVoicing ? this._pianoCommonTones(baseVoicing, nextVoicing) : 0;
        return {
          voicing: nextVoicing,
          motionHint: 'Anticipa el siguiente',
          fretShift: 0,
          commonTones: common,
          sharedGrips: 0,
          voiceDistance: dist
        };
      }
      const tuning = getTuningForVoicingInstrument(normInst);
      const m = baseVoicing ? this._measureTransition(baseVoicing, nextVoicing, tuning) : null;
      return {
        voicing: nextVoicing,
        motionHint: 'Anticipa el siguiente',
        fretShift: m ? Math.round(m.fretShift * 10) / 10 : 0,
        commonTones: m ? m.commonTones : 0,
        sharedGrips: baseVoicing ? this._countSharedGrips(baseVoicing, nextVoicing) : 0,
        voiceDistance: m ? m.voiceDistance : 0
      };
    }

    // 1) Piano: conducción de voces anclada al voicing actual respetando estilo (cerrado / shell / rootless)
    if (normInst === 'piano') {
      return this._resolveAnchoredPianoVariation({
        chordSymbol,
        baseVoicing,
        nextVoicing,
        variant,
        criterionId
      });
    }

    // 2) Instrumentos con trastes (Guitarra, Guitarra clásica, Bajo 4c/5c)
    const tuning = getTuningForVoicingInstrument(normInst);
    const isBass = tuning.instrument === 'bass';
    const maxAllowedFret = isBass ? 18 : 15;

    // 2a) Traslado cromático paralelo ±1 traste si el voicing base es transportable (sin cuerdas al aire)
    if ((variant === 'sideSlipUp' || variant === 'sideSlipDown') && baseVoicing && Array.isArray(baseVoicing.frets)) {
      const delta = variant === 'sideSlipUp' ? 1 : -1;
      const isMovable = baseVoicing.frets.every((f) => f === null || f > 0);
      if (isMovable) {
        const shiftedFrets = baseVoicing.frets.map((f) => (f === null ? null : f + delta));
        const fretted = shiftedFrets.filter((f) => typeof f === 'number');
        const inBounds = fretted.length >= 2 && fretted.every((f) => f >= 1 && f <= maxAllowedFret);
        if (inBounds) {
          const shiftedBarres = (baseVoicing.barres || []).map((b) => ({
            ...b,
            fret: b.fret + delta
          }));
          const minShifted = Math.min(...fretted);
          const maxShifted = Math.max(...fretted);
          const shiftedVoicing = new Voicing({
            id: `slide-${baseVoicing.id || 'base'}-${delta > 0 ? 'up' : 'dn'}`,
            chord: chordSymbol,
            instrument: baseVoicing.instrument || tuning.instrument,
            frets: shiftedFrets,
            fingers: Array.isArray(baseVoicing.fingers) ? [...baseVoicing.fingers] : shiftedFrets.map(() => null),
            barres: shiftedBarres,
            baseFret: maxShifted > 4 ? minShifted : 1,
            inversion: baseVoicing.inversion || 0,
            tags: [...new Set([...(baseVoicing.tags || []), 'cromatica'])],
            label: delta > 0 ? 'Traslado cromático +1 traste' : 'Traslado cromático −1 traste',
            suggested: true
          });
          return {
            voicing: shiftedVoicing,
            motionHint: delta > 0 ? 'Deslizá +1 traste' : 'Deslizá −1 traste',
            fretShift: 1,
            commonTones: 0,
            sharedGrips: 0,
            voiceDistance: 1
          };
        }
      }
    }

    // 2b) Reúne candidatos curados + generación local en la ventana exacta del voicing base
    const pool = [];
    const seenKeys = new Set();
    const pushUnique = (v) => {
      if (!v) return;
      const inst = v instanceof Voicing ? v : new Voicing(v);
      if (!Array.isArray(inst.frets) || inst.frets.length !== tuning.stringCount) return;
      const key = inst.frets.map((f) => (f === null ? 'x' : f)).join('-');
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      pool.push(inst);
    };

    const baseCandidates = this.getCandidateVoicingsForChord(chordSymbol, normInst, customChords);
    for (const c of baseCandidates) pushUnique(c);

    // Búsqueda local alrededor de la zona de la mano izquierda para encontrar digitaciones muy cercanas
    // garantizando SIEMPRE que el acorde incluya sus tensiones/notas características (ej. 9.ª en Cm9, 13.ª en G13)
    const targetChord = (() => {
      try {
        return Chord.parse(chordSymbol);
      } catch {
        return null;
      }
    })();
    const requiredColorPcs = this._getCharacteristicVariationPcs(targetChord, variant);
    const needsFourOrRootless = requiredColorPcs.length >= 3 || (targetChord?.quality?.intervals || []).some((iv) => iv > 12);

    const baseAvg = baseVoicing ? (this._averagePlayedFret(baseVoicing) ?? 3) : (isBass ? 7 : 3);
    const localMinFret = Math.max(0, Math.floor(baseAvg) - 3);
    const localMaxFret = Math.min(isBass ? 17 : 14, Math.ceil(baseAvg) + (variant === 'invUp' ? 6 : 4));

    const stringSets = [];
    if (baseVoicing && Array.isArray(baseVoicing.frets)) {
      const used = [];
      baseVoicing.frets.forEach((f, idx) => {
        if (f !== null) used.push(idx);
      });
      // Si el voicing base es un shell de 3 cuerdas (ej. Cm7 = R-b3-b7), agrega supersets de 4 cuerdas
      // conservando las 3 cuerdas pivote y sumando 1 cuerda más para pisar la tensión (9.ª, 13.ª, 6.ª)
      if (used.length === 3) {
        for (let extra = tuning.stringCount - 1; extra >= 0; extra--) {
          if (!used.includes(extra)) {
            stringSets.push([...used, extra].sort((a, b) => a - b));
          }
        }
        stringSets.push(used);
      } else if (used.length >= 2 && used.length <= 4) {
        stringSets.push(used);
      } else if (used.length >= 5) {
        stringSets.push(used.slice(0, 4), used.slice(used.length - 4));
      }
    }
    if (isBass) {
      if (tuning.stringCount === 5) {
        stringSets.push([1, 2, 3, 4], [0, 2, 3, 4], [1, 3, 4], [2, 3, 4], [1, 2, 3]);
      } else {
        stringSets.push([0, 1, 2, 3], [0, 2, 3], [1, 2, 3]);
      }
    } else {
      stringSets.push(
        [0, 2, 3, 4],
        [0, 2, 3, 5],
        [1, 2, 3, 4],
        [1, 2, 3, 5],
        [2, 3, 4, 5],
        [1, 2, 3],
        [2, 3, 4],
        [3, 4, 5]
      );
    }

    const runWindowGeneration = (minF, maxF) => {
      const seenSets = new Set();
      for (const set of stringSets) {
        const setKey = set.join(',');
        if (seenSets.has(setKey)) continue;
        seenSets.add(setKey);
        try {
          const localGenerated = this._gen.generate(chordSymbol, {
            tuning,
            stringSet: set,
            minFret: minF,
            maxFret: Math.max(minF + 4, maxF),
            maxSpan: 4,
            allowSkippedStrings: true,
            allowRootless: false,
            limit: 6
          });
          for (const g of localGenerated) pushUnique(g);
        } catch {
          // Ignora juegos de cuerdas incompatibles con el acorde
        }
        // En acordes con tensión sobre 3 cuerdas (o bajo), genera también voicings rootless 3–7–9 / 3–7–13
        // que SÍ contienen la tensión característica (el bajo del acompañamiento aporta la fundamental)
        if (needsFourOrRootless && set.length === 3) {
          try {
            const rootlessGen = this._gen.generate(chordSymbol, {
              tuning,
              stringSet: set,
              minFret: minF,
              maxFret: Math.max(minF + 4, maxF),
              maxSpan: 4,
              allowSkippedStrings: true,
              allowRootless: true,
              limit: 6
            });
            for (const g of rootlessGen) pushUnique(g);
          } catch {
            // Ignora si no hay rootless ergonómico en este juego de cuerdas
          }
        }
      }
    };

    runWindowGeneration(localMinFret, localMaxFret);

    // 2c) Filtra candidatos que realmente toquen las notas características de la variación (no repetir Cm7 para Cm9)
    const baseKey = baseVoicing?.frets ? baseVoicing.frets.map((f) => (f === null ? 'x' : f)).join('-') : '';
    const hasAllCharacteristicTones = (cand) => {
      const midis = cand.getMidiNotes(tuning);
      if (midis.length === 0) return false;
      if (variant !== 'base' && baseKey) {
        const key = cand.frets.map((f) => (f === null ? 'x' : f)).join('-');
        if (key === baseKey) return false;
      }
      if (requiredColorPcs.length === 0) return true;
      const present = new Set(midis.map((m) => ((m % 12) + 12) % 12));
      return requiredColorPcs.every((pc) => present.has(pc));
    };

    let validPool = pool.filter(hasAllCharacteristicTones);

    // Si en la ventana estrecha no apareció ningún voicing con la tensión real, amplía la búsqueda en el mango
    if (validPool.length === 0 && requiredColorPcs.length > 0) {
      runWindowGeneration(isBass ? 3 : 0, isBass ? 17 : 13);
      validPool = pool.filter(hasAllCharacteristicTones);
    }

    const scoringPool = validPool.length > 0 ? validPool : pool;
    if (scoringPool.length === 0) return null;

    // 2d) Evalúa cada candidato válido por economía de movimiento real respecto de baseVoicing (y hacia nextVoicing)
    const baseMidis = baseVoicing ? baseVoicing.getMidiNotes(tuning) : [];
    const baseTopMidi = baseMidis.length > 0 ? baseMidis[baseMidis.length - 1] : 0;
    const baseMeanMidi = baseMidis.length > 0 ? baseMidis.reduce((s, m) => s + m, 0) / baseMidis.length : 0;

    let best = null;
    let bestScore = Infinity;

    for (const cand of scoringPool) {
      const candKey = cand.frets.map((f) => (f === null ? 'x' : f)).join('-');
      const candMidis = cand.getMidiNotes(tuning);
      if (candMidis.length === 0) continue;

      const candFretted = cand.frets.filter((f) => typeof f === 'number' && f > 0);
      const span = candFretted.length >= 2 ? Math.max(...candFretted) - Math.min(...candFretted) : 0;
      const candAvg = this._averagePlayedFret(cand) ?? 1;

      const mBase = baseVoicing
        ? this._measureTransition(baseVoicing, cand, tuning)
        : { voiceDistance: 0, commonTones: 0, fretShift: 0, topMotion: 0, bassJump: 0 };
      const sharedGrips = baseVoicing ? this._countSharedGrips(baseVoicing, cand) : 0;
      const mNext = nextVoicing ? this._measureTransition(cand, nextVoicing, tuning) : null;
      const unary = this._unaryScore(cand, criterionId, normInst, tuning);

      // Penalización ergonómica por estiramiento excesivo o cejilla innecesaria en adorno breve
      let ergoPenalty = 0;
      if (span > 4) ergoPenalty += (span - 4) * 14;
      if (normInst === 'guitarra-clasica' && span > 3) ergoPenalty += 2.5;
      if ((cand.barres || []).length > 0 && !(baseVoicing?.barres?.length > 0)) {
        ergoPenalty += 1.4;
      }

      // En 'invUp' buscamos una inversión genuinamente más aguda cerca de la mano (no repetir la misma forma)
      let invUpPenalty = 0;
      if (variant === 'invUp' && baseVoicing) {
        if (candKey === baseKey) {
          invUpPenalty += 30;
        } else {
          const candTop = candMidis[candMidis.length - 1];
          const candMean = candMidis.reduce((s, m) => s + m, 0) / candMidis.length;
          if (candMean <= baseMeanMidi + 0.4 && candTop <= baseTopMidi) {
            invUpPenalty += 16;
          }
          if (candAvg < baseAvg - 1) invUpPenalty += 6;
        }
      }

      // Costo combinado: prioriza fuertemente no saltar en el mango y conservar dedos pivote
      const score =
        mBase.fretShift * 2.8 +
        mBase.voiceDistance * 1.35 -
        sharedGrips * 2.5 -
        mBase.commonTones * 1.25 +
        (mNext ? mNext.fretShift * 0.42 + mNext.voiceDistance * 0.2 : 0) +
        unary * 0.32 +
        ergoPenalty +
        invUpPenalty;

      if (score < bestScore) {
        bestScore = score;
        best = { cand, mBase, sharedGrips, candAvg };
      }
    }

    if (!best) return null;

    const deltaFrets = baseVoicing ? Math.round(best.candAvg - baseAvg) : 0;
    let motionHint = 'Misma zona';
    if (!baseVoicing) {
      motionHint = best.cand.getPositionLabel();
    } else if (variant === 'invUp' && deltaFrets >= 0 && deltaFrets <= 4) {
      motionHint = deltaFrets === 0 ? 'Inversión misma zona' : `Inversión +${deltaFrets} traste${deltaFrets === 1 ? '' : 's'}`;
    } else if (best.sharedGrips >= 2 && Math.abs(deltaFrets) <= 1) {
      motionHint = 'Misma posición';
    } else if (deltaFrets === 0) {
      motionHint = best.sharedGrips >= 1 ? 'Misma posición' : 'Misma zona';
    } else if (Math.abs(deltaFrets) <= 2) {
      motionHint = `${deltaFrets > 0 ? '+' : '−'}${Math.abs(deltaFrets)} traste${Math.abs(deltaFrets) === 1 ? '' : 's'}`;
    } else {
      motionHint = `Traslado ${deltaFrets > 0 ? '+' : '−'}${Math.abs(deltaFrets)} trastes`;
    }

    return {
      voicing: best.cand,
      motionHint,
      fretShift: Math.round(best.mBase.fretShift * 10) / 10,
      commonTones: best.mBase.commonTones,
      sharedGrips: best.sharedGrips,
      voiceDistance: best.mBase.voiceDistance
    };
  }

  /**
   * Resuelve una variación anclada para Piano minimizando el movimiento de voces y manteniendo
   * la familia textural del criterio activo (cerrado, shell/drop2 o rootless).
   */
  _resolveAnchoredPianoVariation({ chordSymbol, baseVoicing, nextVoicing, variant, criterionId }) {
    let all = [];
    try {
      all = generatePianoVoicings(chordSymbol);
    } catch {
      return null;
    }
    if (all.length === 0) return null;

    const criterion = FINGERING_DESIGN_CRITERIA[criterionId] || FINGERING_DESIGN_CRITERIA['piano-enlazado'];
    const style = criterion?.pianoStyle || 'todos';
    let filtered = all;
    if (style === 'shell') {
      const f = all.filter((v) => v.family === 'shell' || v.family === 'drop2');
      if (f.length > 0) filtered = f;
    } else if (style === 'rootless') {
      const f = all.filter((v) => v.family === 'rootless' || v.family === 'shell');
      if (f.length > 0) filtered = f;
    } else if (style === 'cerrado') {
      const f = all.filter((v) => v.family === 'fundamental' || v.family === 'inversion');
      if (f.length > 0) filtered = f;
    }

    const baseMain = baseVoicing ? this._pianoMainVoices(baseVoicing) : [];
    const baseMean = baseMain.length > 0 ? baseMain.reduce((s, m) => s + m, 0) / baseMain.length : 64;
    const baseTop = baseMain.length > 0 ? baseMain[baseMain.length - 1] : 72;

    const targetChord = (() => {
      try {
        return Chord.parse(chordSymbol);
      } catch {
        return null;
      }
    })();
    const requiredColorPcs = this._getCharacteristicVariationPcs(targetChord, variant);
    const hasPianoColor = (cand) => {
      if (variant !== 'base' && baseVoicing && cand.id === baseVoicing.id) return false;
      if (requiredColorPcs.length === 0) return true;
      const allMidis = typeof cand.getMidiNotes === 'function' ? cand.getMidiNotes() : (cand.midis || []);
      const present = new Set(allMidis.map((m) => ((m % 12) + 12) % 12));
      return requiredColorPcs.every((pc) => present.has(pc));
    };
    const strictFiltered = filtered.filter(hasPianoColor);
    const strictAll = strictFiltered.length > 0 ? strictFiltered : all.filter(hasPianoColor);
    const candidatesToScore = strictAll.length > 0 ? strictAll : filtered;

    let best = null;
    let bestScore = Infinity;

    for (const cand of candidatesToScore) {
      const candMain = this._pianoMainVoices(cand);
      const candMean = candMain.length > 0 ? candMain.reduce((s, m) => s + m, 0) / candMain.length : 64;
      const candTop = candMain.length > 0 ? candMain[candMain.length - 1] : 72;

      const distBase = baseVoicing ? this._pianoVoiceDistance(baseVoicing, cand) : 0;
      const common = baseVoicing ? this._pianoCommonTones(baseVoicing, cand) : 0;
      const distNext = nextVoicing ? this._pianoVoiceDistance(cand, nextVoicing) : 0;
      const familyPenalty =
        baseVoicing && (baseVoicing.family === 'rootless') !== (cand.family === 'rootless') ? 5 : 0;

      let variantPenalty = 0;
      if (variant === 'invUp' && baseVoicing) {
        if (cand.id === baseVoicing.id) variantPenalty += 25;
        else if (candMean <= baseMean + 0.5 && candTop <= baseTop) variantPenalty += 12;
      }

      const score = distBase * 1.4 - common * 1.5 + distNext * 0.25 + familyPenalty + variantPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = { cand, distBase, common, meanDelta: candMean - baseMean };
      }
    }

    if (!best) return null;
    let motionHint = 'Enlace cercano';
    if (variant === 'sideSlipUp') motionHint = 'Deslizá +½ tono';
    else if (variant === 'sideSlipDown') motionHint = 'Deslizá −½ tono';
    else if (variant === 'invUp' && best.meanDelta > 0.5) motionHint = 'Inversión más aguda';
    else if (best.common >= 2) motionHint = 'Misma zona (notas comunes)';
    else if (best.distBase <= 3) motionHint = 'Mínimo movimiento';

    return {
      voicing: best.cand,
      motionHint,
      fretShift: 0,
      commonTones: best.common,
      sharedGrips: 0,
      voiceDistance: best.distBase
    };
  }

  _pianoMainVoices(v) {
    if (!v) return [];
    if (Array.isArray(v.rhMidis) && v.rhMidis.length >= 2) return v.rhMidis;
    if (Array.isArray(v.lhMidis) && v.lhMidis.length >= 2) return v.lhMidis;
    return Array.isArray(v.midis) ? v.midis : [];
  }

  _pianoVoiceDistance(a, b) {
    const va = this._pianoMainVoices(a);
    const vb = this._pianoMainVoices(b);
    if (va.length === 0 || vb.length === 0) return 0;
    const len = Math.max(va.length, vb.length);
    let cost = 0;
    for (let k = 0; k < len; k++) {
      const na = va[Math.min(k, va.length - 1)];
      const nb = vb[Math.min(k, vb.length - 1)];
      cost += Math.abs(nb - na);
    }
    return Math.round((cost / len) * 10) / 10;
  }

  _pianoCommonTones(a, b) {
    const setA = new Set(this._pianoMainVoices(a));
    return this._pianoMainVoices(b).filter((m) => setA.has(m)).length;
  }

  /**
   * Devuelve las clases de altura (0..11) que definen el color distintivo de un acorde de variación
   * y que nunca deben omitirse por economía de movimiento (ej. 9.ª + 3.ª en Cm9, 13.ª + 3.ª + b7 en G13,
   * 6.ª + 9.ª en C6/9, notas del acorde IV en un adorno blues D/A).
   * @param {Chord|null} chord Acorde parseado.
   * @param {string} variant Variante aplicada.
   * @returns {number[]} Clases de altura obligatorias.
   */
  _getCharacteristicVariationPcs(chord, variant = 'base') {
    if (!chord) return [];
    const intervals = chord.quality?.intervals || [];
    const pcOf = (iv) => (((chord.rootPc + iv) % 12) + 12) % 12;
    const required = [];

    // Extensión definitoria más alta (> 12: 9 en m9/9/maj9/add9/6/9, 13 en 13/maj13/m13, b9/#9/#11/11)
    const extensions = intervals.filter((iv) => iv > 12);
    if (extensions.length > 0) {
      required.push(pcOf(extensions[extensions.length - 1]));
    }
    // 6.ª en acordes 6, m6, 6/9
    if (intervals.includes(9) && !chord.quality?.id?.includes('dim')) {
      required.push(pcOf(9));
    }
    // 3.ª (o suspensión) y 7.ª guía: preservan la cualidad exacta (ej. Cm9 mantiene b3 + b7 + 9, G13 mantiene 3 + b7 + 13)
    const thirdOrSus = intervals.find((iv) => [2, 3, 4, 5].includes(iv));
    if (thirdOrSus !== undefined && (required.length > 0 || variant === 'bluesNeighbor')) {
      required.push(pcOf(thirdOrSus));
    }
    const seventh = intervals.find((iv) => iv === 10 || iv === 11);
    if (seventh !== undefined && extensions.length > 0) {
      required.push(pcOf(seventh));
    }
    // En slash chords / adorno blues IV/I (ej. D/A): exigir la tríada superior (raíz + 3.ª del IV) y el bajo
    if (chord.bassPc !== null) {
      required.push(pcOf(0));
      if (thirdOrSus !== undefined) required.push(pcOf(thirdOrSus));
    }

    return [...new Set(required)];
  }

  /** Cuenta cuántas cuerdas mantienen exactamente el mismo traste (dedos pivote reales). */
  _countSharedGrips(a, b) {
    if (!a?.frets || !b?.frets) return 0;
    const len = Math.min(a.frets.length, b.frets.length);
    let shared = 0;
    for (let i = 0; i < len; i++) {
      if (a.frets[i] !== null && a.frets[i] === b.frets[i]) shared++;
    }
    return shared;
  }

  /**
   * Calcula y compara todos los criterios de diseño disponibles para una misma progresión e instrumento.
   * @param {object} params Parámetros ({ steps, voicingInstrument, customChords }).
   * @returns {Array<object>} Lista de planes diseñados listos para comparar lado a lado.
   */
  compareDesigns({ steps = [], voicingInstrument = 'guitarra', customChords = [] }) {
    const criteria = this.getAvailableCriteria(voicingInstrument);
    return criteria.map((c) =>
      this.designProgression({
        steps,
        voicingInstrument,
        criterionId: c.id,
        customChords
      })
    );
  }

  /**
   * Calcula el costo individual (menor = mejor) de un voicing según el criterio y técnica del instrumento.
   * @param {Voicing|null} voicing Voicing candidato.
   * @param {string} criterionId Criterio activo.
   * @param {string} normInst Instrumento normalizado.
   * @param {Tuning} tuning Afinación activa.
   * @returns {number} Costo heurístico.
   */
  _unaryScore(voicing, criterionId, normInst, tuning) {
    if (!voicing) return 100;
    const tags = new Set((voicing.tags || []).map((t) => String(t).toLowerCase()));
    const avgFret = this._averagePlayedFret(voicing) ?? 5;
    const hasOpen = voicing.frets.some((f) => f === 0);
    const hasBarre = (voicing.barres || []).length > 0;
    const midis = voicing.getMidiNotes(tuning);
    const lowMidi = midis[0] ?? 40;
    const isBass = tuning.instrument === 'bass';

    // Penalización base por comodidad en guitarra clásica (evitar posiciones muy altas innecesarias)
    let score = normInst === 'guitarra-clasica' && avgFret > 9 ? (avgFret - 9) * 1.5 : 0;

    if (criterionId === 'posicion-abierta') {
      score += avgFret * 2.4;
      if (hasOpen || tags.has('abierto')) score -= 6;
      if (hasBarre) score += 2.5;
      if (normInst === 'guitarra-clasica' && tags.has('clásica')) score -= 2.5;
      return score;
    }

    if (criterionId === 'zona-fija-media') {
      // Centro ideal en traste 7 (zona 5–9)
      score += Math.abs(avgFret - 7) * 2.2;
      if (avgFret < 4 || avgFret > 10) score += 4;
      return score;
    }

    if (criterionId === 'shell-guia') {
      if (tags.has('shell') || tags.has('guias') || tags.has('diada')) score -= 9;
      if (midis.length >= 2 && midis.length <= 3) score -= 3;
      if (midis.length >= 5) score += 4;
      score += Math.abs(avgFret - 6) * 0.6;
      return score;
    }

    if (criterionId === 'drop-2-cantable') {
      if (tags.has('drop2') || tags.has('drop3')) score -= 9;
      if (tags.has('triada')) score -= 2.5;
      // Prefiere las 4 cuerdas más agudas para que cante la melodía superior
      const highestStr = voicing.frets.reduce((acc, f, i) => (f !== null ? i : acc), 0);
      if (highestStr === tuning.stringCount - 1) score -= 2;
      score += Math.abs(avgFret - 6.5) * 0.5;
      return score;
    }

    if (criterionId === 'bajo-enlazado') {
      if (tags.has('inversion') || voicing.inversion > 0) score -= 2.2;
      score += Math.abs(avgFret - 5) * 0.4;
      return score;
    }

    if (criterionId === 'bajo-acordes-altos') {
      // Respeta Low Interval Limit: en bajo, los acordes claros brillan desde traste 5–14
      if (isBass) {
        if (tags.has('decima') || tags.has('shell') || tags.has('triada') || tags.has('diada')) score -= 6;
        if (avgFret < 5) score += (5 - avgFret) * 2.5;
        if (avgFret > 14) score += (avgFret - 14) * 1.5;
        // Penaliza intervalos cerrados muy graves (< MIDI 43 = G2)
        if (midis.length >= 2 && midis[1] - midis[0] <= 4 && lowMidi < 43) score += 10;
      }
      return score;
    }

    // Por defecto ('conduccion-minima'): ligero sesgo a zona cómoda y voicings curados
    score += Math.abs(avgFret - (isBass ? 7 : 5)) * 0.35;
    if (voicing.suggested) score += 1.2;
    return score;
  }

  /**
   * Calcula el costo de transición entre dos voicings consecutivos según el criterio elegido.
   * @param {Voicing|null} prev Voicing anterior.
   * @param {Voicing|null} next Voicing siguiente.
   * @param {string} criterionId Criterio activo.
   * @param {Tuning} tuning Afinación activa.
   * @returns {number} Costo de transición (menor = enlace más fluido).
   */
  _transitionScore(prev, next, criterionId, tuning) {
    if (!prev || !next) return 0;
    const m = this._measureTransition(prev, next, tuning);

    if (criterionId === 'conduccion-minima') {
      return m.voiceDistance * 1.8 + m.fretShift * 0.9 - m.commonTones * 2.2 + m.topMotion * 0.6;
    }
    if (criterionId === 'zona-fija-media') {
      return m.fretShift * 2.8 + m.voiceDistance * 0.7 - m.commonTones * 0.8;
    }
    if (criterionId === 'drop-2-cantable') {
      // Premia melodía superior fluida (grados conjuntos de 0 a 3 semitonos)
      const melodyPenalty = m.topMotion <= 3 ? m.topMotion * 0.6 : m.topMotion * 2.4;
      return melodyPenalty + m.voiceDistance * 1.1 + m.fretShift * 0.7 - m.commonTones * 1.2;
    }
    if (criterionId === 'bajo-enlazado') {
      // Premia movimiento del bajo por semitono o grado conjunto (1–3 semitonos)
      const bassPenalty = m.bassJump <= 2 ? m.bassJump * 0.5 : m.bassJump * 2.8;
      return bassPenalty + m.voiceDistance * 0.8 + m.fretShift * 0.6;
    }
    if (criterionId === 'posicion-abierta') {
      return m.fretShift * 1.4 + m.voiceDistance * 0.5 - m.commonTones * 1.0;
    }
    // shell-guia / bajo-acordes-altos
    return m.voiceDistance * 1.3 + m.fretShift * 1.4 - m.commonTones * 1.4;
  }

  /**
   * Mide objetivamente la distancia de conducción de voces, notas comunes, salto de traste,
   * movimiento de voz superior y movimiento de bajo entre dos voicings.
   * @param {Voicing} prev Voicing anterior.
   * @param {Voicing} next Voicing siguiente.
   * @param {Tuning} tuning Afinación activa.
   * @returns {{ voiceDistance: number, commonTones: number, fretShift: number, topMotion: number, bassJump: number }} Métricas.
   */
  _measureTransition(prev, next, tuning) {
    const a = prev.getMidiNotes(tuning);
    const b = next.getMidiNotes(tuning);
    const setB = new Set(b);
    const commonTones = a.filter((m) => setB.has(m)).length;

    // Empareja cada nota de A con la nota más cercana de B para medir conducción real
    let voiceDistance = 0;
    if (a.length > 0 && b.length > 0) {
      for (const ma of a) {
        let best = Infinity;
        for (const mb of b) {
          const d = Math.abs(ma - mb);
          if (d < best) best = d;
        }
        voiceDistance += best;
      }
      voiceDistance = Math.round((voiceDistance / a.length) * 10) / 10;
    }

    const avgA = this._averagePlayedFret(prev) ?? 1;
    const avgB = this._averagePlayedFret(next) ?? 1;
    const fretShift = Math.abs(avgA - avgB);
    const topMotion = a.length > 0 && b.length > 0 ? Math.abs(a[a.length - 1] - b[b.length - 1]) : 0;
    const bassJump = a.length > 0 && b.length > 0 ? Math.abs(a[0] - b[0]) : 0;

    return { voiceDistance, commonTones, fretShift, topMotion, bassJump };
  }

  /**
   * Calcula el traste promedio pisado (o 0.5 si es posición abierta) de un voicing.
   * @param {Voicing|null} voicing Voicing a evaluar.
   * @returns {number|null} Traste promedio o null.
   */
  _averagePlayedFret(voicing) {
    if (!voicing || !Array.isArray(voicing.frets)) return null;
    const fretted = voicing.frets.filter((f) => typeof f === 'number' && f > 0);
    if (fretted.length === 0) return 0.5;
    return fretted.reduce((s, f) => s + f, 0) / fretted.length;
  }

  /**
   * Genera una explicación breve en español de por qué el especialista eligió ese voicing en ese compás.
   * @param {Voicing|null} voicing Voicing elegido.
   * @param {object|null} linkInfo Métrica de transición desde el paso anterior.
   * @param {string} criterionId Criterio activo.
   * @param {Tuning} tuning Afinación activa.
   * @returns {string} Justificación pedagógica concisa.
   */
  _buildStepRationale(voicing, linkInfo, criterionId, tuning) {
    if (!voicing) return 'Sin diagrama disponible';
    const pos = voicing.getPositionLabel();
    if (!linkInfo) {
      if (criterionId === 'bajo-acordes-altos') return `${pos} · registro claro (LIL)`;
      if (criterionId === 'shell-guia') return `${pos} · notas guía (3.ª y 7.ª)`;
      return `${pos} · ${voicing.getUsedStringsLabel(tuning)}`;
    }
    const parts = [];
    if (linkInfo.commonTones > 0) {
      parts.push(`${linkInfo.commonTones} nota${linkInfo.commonTones === 1 ? '' : 's'} común${linkInfo.commonTones === 1 ? '' : 'es'}`);
    }
    if (criterionId === 'bajo-enlazado' && linkInfo.bassJump <= 2) {
      parts.push(`bajo por ${linkInfo.bassJump === 0 ? 'pedal' : linkInfo.bassJump === 1 ? 'semitono' : 'grado conjunto'}`);
    } else if (criterionId === 'drop-2-cantable' && linkInfo.topMotion <= 2) {
      parts.push(`voz aguda fluida (${linkInfo.topMotion} st)`);
    } else {
      parts.push(`enlace ${linkInfo.voiceDistance} st`);
    }
    return parts.join(' · ');
  }
}
