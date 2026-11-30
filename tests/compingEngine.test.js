import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPING_FEEL_MODES,
  analyzeChordContext,
  buildChorusAbcScore,
  buildVariedVoicing,
  createCompingMemory,
  describeLiveCompingChord,
  normalizeCompingFeel,
  planChorusComping,
  planCompingEvents,
  planPlayAlongBass,
  resolveBassRootMidi
} from '../src/services/CompingEngineService.js';
import { validateAbcInstrumentRange, validateAbcMeasures } from '../src/services/AbcService.js';
import { AudioSynthService } from '../src/services/AudioSynthService.js';
import { FingeringDesignService, getTuningForVoicingInstrument } from '../src/services/FingeringDesignService.js';
import { generatePianoVoicings } from '../src/services/PianoVoicingService.js';
import { PlayerMixerViewModel } from '../src/viewmodels/player/PlayerMixerViewModel.js';
import { PlayerTransportViewModel } from '../src/viewmodels/player/PlayerTransportViewModel.js';
import { PracticePlayerViewModel } from '../src/viewmodels/PracticePlayerViewModel.js';
import { Practice } from '../src/models/Practice.js';
import { Voicing } from '../src/models/Voicing.js';

/** Generador determinista LCG para pruebas reproducibles sin flakiness. */
function makeSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('CompingEngineService: Blues 12c estocástico no periódico (A7 × 4 → D7), colores en vivo y aproximación cromática', () => {
  assert.deepEqual(COMPING_FEEL_MODES.map((m) => m.id), ['fijo', 'organico', 'vivo']);
  assert.equal(normalizeCompingFeel('desconocido'), 'organico');

  const a7Midis = [57, 61, 64, 67]; // A3, C#4, E4, G4
  const d7Midis = [62, 66, 69, 72]; // D4, F#4, A4, C5
  const chords = [
    { symbol: 'A7', beat: 0, durationBeats: 16, measureIndex: 1, voicingMidis: a7Midis },
    { symbol: 'D7', beat: 16, durationBeats: 8, measureIndex: 5, voicingMidis: d7Midis }
  ];
  const ctx0 = analyzeChordContext(chords, 0, 4, 0);
  assert.equal(ctx0.ownBars, 4);
  assert.equal(ctx0.changesAfterEvent, true);

  // 1) 3 coros consecutivos (12 compases de A7): no periódico y con alta variedad rítmica
  const mem = createCompingMemory();
  const rng = makeSeededRng(1337);
  const allBarSigs = [];
  const chorusSigs = [];
  for (let chorus = 0; chorus < 3; chorus++) {
    const evs = planCompingEvents({
      chordSymbol: 'A7',
      nextChordSymbol: 'D7',
      voicingMidis: a7Midis,
      nextVoicingMidis: d7Midis,
      durationBeats: 16,
      beatsPerMeasure: 4,
      pattern: 'shuffle',
      compingFeel: 'organico',
      context: analyzeChordContext(chords, 0, 4, chorus),
      isPiano: true,
      memory: mem,
      rng
    });
    const perBar = [0, 1, 2, 3].map((b) =>
      evs
        .filter((ev) => ev.beatOffset >= b * 4 && ev.beatOffset < (b + 1) * 4)
        .map((ev) => Number((ev.beatOffset - b * 4).toFixed(2)))
        .join(',')
    );
    allBarSigs.push(...perBar);
    chorusSigs.push(perBar.join('|'));
  }
  assert.equal(new Set(chorusSigs).size, 3, 'Los 3 coros deben sonar distintos entre sí (sin periodicidad fija)');
  assert.ok(new Set(allBarSigs).size >= 6, `Se espera alta variedad rítmica en 12 compases (distintos: ${new Set(allBarSigs).size})`);

  // 2) Bajo acompañante orgánico en shuffle: varía contornos y aproxima a D7 en tiempo 4 del c.4
  const bassNotes = planPlayAlongBass({
    chordSymbol: 'A7',
    nextChordSymbol: 'D7',
    durationBeats: 16,
    beatsPerMeasure: 4,
    pattern: 'shuffle',
    compingFeel: 'organico',
    context: ctx0,
    memory: createCompingMemory(),
    rng: makeSeededRng(77)
  });
  assert.equal(bassNotes.length, 16);
  const dRoot = resolveBassRootMidi('D7');
  const lastBass = bassNotes[bassNotes.length - 1];
  assert.equal(lastBass.tag, 'approach');
  assert.ok(Math.abs(lastBass.midi - dRoot) <= 2 && lastBass.midi !== dRoot);
  const bassBars = [0, 1, 2, 3].map((b) => bassNotes.slice(b * 4, (b + 1) * 4).map((n) => n.midi).join('-'));
  assert.ok(new Set(bassBars).size >= 3, 'La línea de bajo debe variar entre los 4 compases de A7');

  // 3) Modo Vivo expone displaySymbol y techniqueLabel en vivo y respeta LIL (>= 48)
  const vivoEvents = planCompingEvents({
    chordSymbol: 'A7',
    nextChordSymbol: 'D7',
    voicingMidis: a7Midis,
    nextVoicingMidis: d7Midis,
    durationBeats: 16,
    beatsPerMeasure: 4,
    pattern: 'shuffle',
    compingFeel: 'vivo',
    context: ctx0,
    isPiano: true,
    memory: createCompingMemory(),
    rng: makeSeededRng(2026)
  });
  assert.ok(vivoEvents.some((e) => e.isVariation && e.displaySymbol !== 'A7'), 'Modo Vivo debe producir acordes coloreados visibles (ej. A9, A13, D/A)');
  assert.ok(vivoEvents.every((e) => typeof e.displaySymbol === 'string' && typeof e.techniqueLabel === 'string'));
  assert.ok(vivoEvents.every((e) => e.midis.every((m) => m >= 48 && m <= 84)), 'Respeta LIL >= 48 y techo <= 84');
});

test('CompingEngineService: etiquetas en vivo (describeLiveCompingChord), estilos y despacho visual en PlayerTransportViewModel', () => {
  // Etiquetas en vivo precisas
  assert.equal(describeLiveCompingChord('A7', 'D7', 'color9', false).displaySymbol, 'A9');
  assert.equal(describeLiveCompingChord('A7', 'D7', 'color13', false).displaySymbol, 'A13');
  assert.equal(describeLiveCompingChord('A7', 'D7', 'bluesNeighbor', false).displaySymbol, 'D/A');
  assert.equal(describeLiveCompingChord('A7', 'D7', 'sideSlipDown', false).displaySymbol, 'Ab7');
  assert.equal(describeLiveCompingChord('A7', 'D7', 'base', true).displaySymbol, 'D7');
  assert.equal(describeLiveCompingChord('A7', 'D7', 'base', true).techniqueLabel, 'Anticipación');
  assert.equal(describeLiveCompingChord('Cmaj7', 'G7', 'color13', false).displaySymbol, 'C6/9');

  const cMaj7 = [60, 64, 67, 71];
  const g7 = [55, 59, 62, 65];
  const rng = makeSeededRng(99);

  // Cobertura de todos los estilos principales
  for (const pat of ['swing-negras', 'bossa', 'tango-marcato', 'balada-lenta', 'rasgueo-balada', 'funk-16', 'vals']) {
    const evs = planCompingEvents({
      chordSymbol: 'Cmaj7',
      nextChordSymbol: 'G7',
      voicingMidis: cMaj7,
      nextVoicingMidis: g7,
      durationBeats: pat === 'vals' ? 6 : 8,
      beatsPerMeasure: pat === 'vals' ? 3 : 4,
      pattern: pat,
      compingFeel: 'vivo',
      context: { barIndex: 0, chorusIndex: 0, prevSameBars: 0, changesAfterEvent: true },
      memory: createCompingMemory(),
      rng
    });
    assert.ok(evs.length >= 2, `Patrón ${pat} debe generar eventos en modo Vivo`);
    const bass = planPlayAlongBass({
      chordSymbol: 'Cmaj7',
      nextChordSymbol: 'G7',
      durationBeats: pat === 'vals' ? 6 : 8,
      beatsPerMeasure: pat === 'vals' ? 3 : 4,
      pattern: pat,
      compingFeel: 'organico',
      context: { barIndex: 0, chorusIndex: 0, prevSameBars: 0, changesAfterEvent: true },
      memory: createCompingMemory(),
      rng
    });
    assert.ok(bass.length >= 2, `Patrón ${pat} debe generar línea de bajo`);
  }

  // buildVariedVoicing
  const with9 = buildVariedVoicing({ baseMidis: cMaj7, chordSymbol: 'Cmaj7', variant: 'color9' });
  assert.ok(with9.some((m) => m % 12 === 2));

  // PlayerMixerViewModel + PlayerTransportViewModel liveCompingEvent
  const patches = [];
  const fakeAppVm = {
    settings: { value: { defaultInstrument: 'piano', countInMeasures: 1 } },
    getPracticeMix: () => ({ melody: 1, chords: 0.55, bass: 0.75, metronome: 0.65, chordsEnabled: true, metronomeEnabled: true })
  };
  const mixer = new PlayerMixerViewModel({
    appVm: fakeAppVm,
    getPractice: () => null,
    onConfigChanged: (p) => patches.push(p)
  });
  const bluesPr = new Practice({
    id: 'test-blues-live',
    version: 3,
    type: 'harmony',
    title: 'Blues test',
    instruments: ['piano'],
    category: 'repertorio',
    level: 2,
    key: 'A',
    timeSignature: '4/4',
    tempo: { start: 80, target: 120, step: 5 },
    style: 'blues',
    comping: 'shuffle',
    progression: [{ chord: 'A7', bars: 4 }, { chord: 'D7', bars: 2 }]
  });
  mixer.loadForPractice(bluesPr);
  assert.equal(mixer.compingFeel.value, 'organico');
  mixer.setCompingFeel('vivo');
  assert.equal(patches.at(-1).compingFeel, 'vivo');

  const fakeAudio = { play() {}, pause() {}, stop() {}, onVisualEvent: null, onPassComplete: null, onPlaybackEnd: null };
  const transport = new PlayerTransportViewModel({
    appVm: fakeAppVm,
    audioService: fakeAudio,
    wakeLockService: { request() {}, release() {} },
    sessionTracker: { markPlayStarted() {}, accumulateElapsedTime() {}, flushStudyTime() {}, handlePassComplete() {} },
    getPractice: () => bluesPr,
    onSyncConfig: () => {}
  });
  fakeAudio.onVisualEvent({
    isCompingHit: true,
    liveComping: { baseSymbol: 'A7', displaySymbol: 'A13', techniqueLabel: 'Color 13.ª / 6.ª', isVariation: true }
  });
  assert.equal(transport.liveCompingEvent.value?.displaySymbol, 'A13');
  assert.equal(transport.liveCompingEvent.value?.isVariation, true);
  transport.stop();
  assert.equal(transport.liveCompingEvent.value, null, 'stop() debe limpiar liveCompingEvent');
  transport.dispose();
});

test('CompingEngineService: planChorusComping + buildChorusAbcScore (Piano, Guitarra, Bajo) y AudioSynthService.setChorusPlan', () => {
  const chords12 = [
    { symbol: 'A7', beat: 0, durationBeats: 16, measureIndex: 1, stepIndex: 0, voicingMidis: [57, 61, 64, 67] },
    { symbol: 'D7', beat: 16, durationBeats: 8, measureIndex: 5, stepIndex: 1, voicingMidis: [62, 66, 69, 72] },
    { symbol: 'A7', beat: 24, durationBeats: 8, measureIndex: 7, stepIndex: 2, voicingMidis: [57, 61, 64, 67] },
    { symbol: 'E7', beat: 32, durationBeats: 4, measureIndex: 9, stepIndex: 3, voicingMidis: [52, 56, 59, 62] },
    { symbol: 'D7', beat: 36, durationBeats: 4, measureIndex: 10, stepIndex: 4, voicingMidis: [62, 66, 69, 72] },
    { symbol: 'A7', beat: 40, durationBeats: 4, measureIndex: 11, stepIndex: 5, voicingMidis: [57, 61, 64, 67] },
    { symbol: 'E7', beat: 44, durationBeats: 4, measureIndex: 12, stepIndex: 6, voicingMidis: [52, 56, 59, 62] }
  ];

  const plan = planChorusComping({
    chords: chords12,
    beatsPerMeasure: 4,
    pattern: 'shuffle',
    compingFeel: 'vivo',
    isPiano: true,
    chorusIndex: 0,
    rng: makeSeededRng(202604)
  });

  assert.equal(plan.totalMeasures, 12);
  assert.equal(plan.eventsByIndex.length, chords12.length);
  assert.equal(plan.bassByIndex.length, chords12.length);
  assert.ok(Object.keys(plan.barsSummary).length >= 10, 'barsSummary debe cubrir los compases del coro');
  assert.ok(
    Object.values(plan.barsSummary).some((b) => b.sequence.some((s) => s.isVariation)),
    'barsSummary debe exponer variaciones visibles para lookahead en Cifrado'
  );
  assert.ok(
    (plan.stepVariations[0] || []).length >= 1,
    'stepVariations[0] debe listar variaciones clickeables para los 4 compases de A7'
  );

  // 1) Piano (gran pentagrama %%staves {1 2})
  const pianoAbc = buildChorusAbcScore(plan, {
    title: 'Blues en La (Vivo)',
    key: 'A',
    timeSignature: '4/4',
    voicingInstrument: 'piano'
  });
  assert.ok(pianoAbc.includes('%%staves {1 2}'), 'Piano debe generar gran pentagrama');
  const pianoMeasures = validateAbcMeasures(pianoAbc);
  assert.equal(pianoMeasures.valid, true, `Compases inválidos en ABC de piano: ${JSON.stringify(pianoMeasures.errors)}`);
  const pianoRange = validateAbcInstrumentRange(pianoAbc, 'piano');
  assert.equal(pianoRange.valid, true, `Rango inválido en ABC de piano: ${JSON.stringify(pianoRange.errors)}`);

  // 2) Guitarra (clef=treble-8)
  const guitarAbc = buildChorusAbcScore(plan, {
    title: 'Blues en La (Guitarra)',
    key: 'A',
    timeSignature: '4/4',
    voicingInstrument: 'guitarra'
  });
  assert.ok(guitarAbc.includes('clef=treble-8'));
  assert.equal(validateAbcMeasures(guitarAbc).valid, true, 'Compases de guitarra deben ser exactos');
  const guitarRange = validateAbcInstrumentRange(guitarAbc, 'guitarra');
  assert.equal(guitarRange.valid, true, `Rango inválido en ABC de guitarra: ${JSON.stringify(guitarRange.errors)}`);

  // 3) Bajo (clef=bass)
  const bassAbc = buildChorusAbcScore(plan, {
    title: 'Blues en La (Bajo)',
    key: 'A',
    timeSignature: '4/4',
    voicingInstrument: 'bajo'
  });
  assert.ok(bassAbc.includes('clef=bass'));
  assert.equal(validateAbcMeasures(bassAbc).valid, true, 'Compases de bajo deben ser exactos');
  const bassRange = validateAbcInstrumentRange(bassAbc, 'bajo');
  assert.equal(bassRange.valid, true, `Rango inválido en ABC de bajo: ${JSON.stringify(bassRange.errors)}`);

  // 4) Compás 3/4 (vals)
  const waltzPlan = planChorusComping({
    chords: [
      { symbol: 'G', beat: 0, durationBeats: 6, measureIndex: 1, stepIndex: 0, voicingMidis: [55, 59, 62, 67] },
      { symbol: 'D7', beat: 6, durationBeats: 6, measureIndex: 3, stepIndex: 1, voicingMidis: [54, 57, 60, 62] }
    ],
    beatsPerMeasure: 3,
    pattern: 'vals',
    compingFeel: 'vivo',
    isPiano: true,
    rng: makeSeededRng(34)
  });
  const waltzAbc = buildChorusAbcScore(waltzPlan, {
    title: 'Vals en Sol',
    key: 'G',
    timeSignature: '3/4',
    voicingInstrument: 'piano'
  });
  assert.equal(validateAbcMeasures(waltzAbc).valid, true, 'Vals 3/4 debe sumar exactamente 6 corcheas por compás');

  // 5) AudioSynthService.setChorusPlan() almacena el plan para ejecución exacta
  const fakeMetronome = { ensureAudioContext: () => null };
  const audio = new AudioSynthService(fakeMetronome);
  audio.setChorusPlan(plan);
  assert.equal(audio._chorusPlan, plan);
  audio.setChorusPlan(null);
  assert.equal(audio._chorusPlan, null);
});

test('FingeringDesignService: resolveAnchoredVariationVoicing prioriza economía de movimiento en Guitarra, Bajo y Piano', () => {
  const designer = new FingeringDesignService();
  const guitarTuning = getTuningForVoicingInstrument('guitarra');

  // Guitarra: voicing móvil G7 en traste 3 (3-x-3-4-3-x) y próximo acorde C7 en traste 3 (x-3-2-3-1-x)
  const g7Base = new Voicing({
    id: 'test-g7-shell',
    chord: 'G7',
    instrument: 'guitar',
    frets: [3, null, 3, 4, 3, null],
    fingers: [1, null, 2, 4, 3, null],
    baseFret: 1
  });
  const c7Next = new Voicing({
    id: 'test-c7-pos',
    chord: 'C7',
    instrument: 'guitar',
    frets: [null, 3, 2, 3, 1, null],
    fingers: [null, 3, 2, 4, 1, null],
    baseFret: 1
  });

  // 1) Aproximación cromática +½: debe deslizar exactamente +1 traste la misma posición móvil
  const slipUp = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'Ab7',
    baseVoicing: g7Base,
    nextVoicing: c7Next,
    variant: 'sideSlipUp',
    voicingInstrument: 'guitarra',
    criterionId: 'shell-guia'
  });
  assert.ok(slipUp?.voicing, 'Debe resolver aproximación cromática +1');
  assert.deepEqual(slipUp.voicing.frets, [4, null, 4, 5, 4, null], 'Debe trasladar en paralelo +1 traste sin rearmar dedos');
  assert.equal(slipUp.motionHint, 'Deslizá +1 traste');

  // 2) Aproximación cromática −½: traslada −1 traste
  const slipDown = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'Gb7',
    baseVoicing: g7Base,
    nextVoicing: c7Next,
    variant: 'sideSlipDown',
    voicingInstrument: 'guitarra',
    criterionId: 'shell-guia'
  });
  assert.deepEqual(slipDown?.voicing?.frets, [2, null, 2, 3, 2, null]);
  assert.equal(slipDown.motionHint, 'Deslizá −1 traste');

  // 3) Anticipación: reutiliza exactamente nextVoicing sin saltos extra
  const ant = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'C7',
    baseVoicing: g7Base,
    nextVoicing: c7Next,
    variant: 'anticipation',
    voicingInstrument: 'guitarra'
  });
  assert.equal(ant?.voicing, c7Next, 'Anticipación debe reutilizar exactamente el voicing del paso siguiente');
  assert.equal(ant.motionHint, 'Anticipa el siguiente');

  // 4) Color 13.ª (G13) sobre G7 shell de 3 notas en traste 3: debe incluir realmente la 13.ª (E, pc 4) y no repetir G7
  const g7Shell3 = new Voicing({
    id: 'test-g7-shell-3',
    chord: 'G7',
    instrument: 'guitar',
    frets: [3, null, 3, 4, null, null],
    fingers: [1, null, 2, 3, null, null],
    baseFret: 1
  });
  const g13 = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'G13',
    baseVoicing: g7Shell3,
    nextVoicing: c7Next,
    variant: 'color13',
    voicingInstrument: 'guitarra',
    criterionId: 'shell-guia'
  });
  assert.ok(g13?.voicing, 'Debe resolver G13 cercano');
  assert.notDeepEqual(g13.voicing.frets, g7Shell3.frets, 'G13 nunca debe repetir idéntico el shell de G7');
  const g13Pcs = new Set(g13.voicing.getMidiNotes(guitarTuning).map((m) => m % 12));
  assert.ok(g13Pcs.has(4), 'G13 debe sonar realmente la 13.ª (E = pc 4)');
  assert.ok(g13Pcs.has(11) && g13Pcs.has(5), 'G13 debe conservar las notas guía (3.ª B y b7 F)');
  const g13Fretted = g13.voicing.frets.filter((f) => typeof f === 'number' && f > 0);
  const g13Span = g13Fretted.length >= 2 ? Math.max(...g13Fretted) - Math.min(...g13Fretted) : 0;
  assert.ok(g13Span <= 4, `Extensión ergonómica de G13 debe ser <= 4 trastes (obtenido: ${g13Span})`);
  assert.ok(g13.fretShift <= 3, `G13 debe mantenerse cerca del traste 3 (salto obtenido: ${g13.fretShift})`);

  // 4b) Regresión v1.10.3: Cm7 (shell de 3 notas) → Cm9 debe incluir realmente la 9.ª (D = pc 2), b3 (Eb = pc 3) y b7 (Bb = pc 10)
  const cm7Shell3 = new Voicing({
    id: 'test-cm7-shell-3',
    chord: 'Cm7',
    instrument: 'guitar',
    frets: [null, 3, 1, 3, null, null],
    fingers: [null, 2, 1, 3, null, null],
    baseFret: 1
  });
  const cm9 = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'Cm9',
    baseVoicing: cm7Shell3,
    variant: 'color9',
    voicingInstrument: 'guitarra',
    criterionId: 'shell-guia'
  });
  assert.ok(cm9?.voicing, 'Debe resolver Cm9 desde un shell de 3 notas de Cm7');
  assert.notDeepEqual(cm9.voicing.frets, cm7Shell3.frets, 'Cm9 nunca puede ser idéntico al Cm7 de 3 notas');
  const cm9Pcs = new Set(cm9.voicing.getMidiNotes(guitarTuning).map((m) => m % 12));
  assert.ok(cm9Pcs.has(2), 'Cm9 debe contener obligatoriamente la 9.ª (D = pc 2)');
  assert.ok(cm9Pcs.has(3) && cm9Pcs.has(10), 'Cm9 debe conservar b3 (Eb) y b7 (Bb)');

  // 4c) Cm7 en traste 8 (8-x-8-8-x-x) → Cm9 también debe resolver con 9.ª real (D) cerca de esa zona
  const cm7Fret8 = new Voicing({
    id: 'test-cm7-f8-shell',
    chord: 'Cm7',
    instrument: 'guitar',
    frets: [8, null, 8, 8, null, null],
    fingers: [1, null, 2, 3, null, null],
    baseFret: 8
  });
  const cm9Fret8 = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'Cm9',
    baseVoicing: cm7Fret8,
    variant: 'color9',
    voicingInstrument: 'guitarra',
    criterionId: 'shell-guia'
  });
  assert.ok(cm9Fret8?.voicing, 'Debe resolver Cm9 cerca de traste 8');
  const cm9F8Pcs = new Set(cm9Fret8.voicing.getMidiNotes(guitarTuning).map((m) => m % 12));
  assert.ok(cm9F8Pcs.has(2) && cm9F8Pcs.has(3) && cm9F8Pcs.has(10), 'Cm9 en traste 8 debe tocar 9.ª (D), b3 (Eb) y b7 (Bb)');

  // 4d) Piano: Cm7 → Cm9 debe incluir realmente D (pc 2)
  const pianoCm7 = generatePianoVoicings('Cm7').find((v) => v.family === 'shell');
  const pianoCm9 = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'Cm9',
    baseVoicing: pianoCm7,
    variant: 'color9',
    voicingInstrument: 'piano',
    criterionId: 'piano-shell'
  });
  const pianoCm9Pcs = new Set((pianoCm9?.voicing?.getMidiNotes() || []).map((m) => m % 12));
  assert.ok(pianoCm9Pcs.has(2), 'Cm9 en Piano debe contener la 9.ª (D = pc 2)');

  // 5) Inversión alta (invUp): debe devolver una forma distinta y más aguda que la base
  const invUp = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'G7',
    baseVoicing: g7Base,
    nextVoicing: c7Next,
    variant: 'invUp',
    voicingInstrument: 'guitarra',
    criterionId: 'conduccion-minima'
  });
  assert.ok(invUp?.voicing, 'Debe resolver inversión alta');
  assert.notDeepEqual(invUp.voicing.frets, g7Base.frets, 'invUp no debe repetir idéntica la digitación base');
  const baseTop = Math.max(...g7Base.getMidiNotes(guitarTuning));
  const invTop = Math.max(...invUp.voicing.getMidiNotes(guitarTuning));
  assert.ok(invTop >= baseTop, 'invUp debe ubicarse en registro igual o más agudo');

  // 6) Bajo 4c: deslizamiento cromático paralelo y respeto al Low Interval Limit
  const bassG7 = new Voicing({
    id: 'test-bass-g7',
    chord: 'G7',
    instrument: 'bass',
    frets: [null, 10, 9, 10],
    fingers: [null, 2, 1, 3],
    baseFret: 9
  });
  const bassSlip = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'Ab7',
    baseVoicing: bassG7,
    variant: 'sideSlipUp',
    voicingInstrument: 'bajo',
    criterionId: 'bajo-acordes-altos'
  });
  assert.deepEqual(bassSlip?.voicing?.frets, [null, 11, 10, 11]);
  assert.equal(bassSlip.motionHint, 'Deslizá +1 traste');

  // 7) Piano: conserva familia shell/rootless y resuelve G13 con enlace cercano
  const pianoG7Shell = generatePianoVoicings('G7').find((v) => v.family === 'shell');
  assert.ok(pianoG7Shell, 'Debe existir voicing shell de piano para G7');
  const pianoG13 = designer.resolveAnchoredVariationVoicing({
    chordSymbol: 'G13',
    baseVoicing: pianoG7Shell,
    variant: 'color13',
    voicingInstrument: 'piano',
    criterionId: 'piano-shell'
  });
  assert.ok(pianoG13?.voicing?.isPianoVoicing, 'Debe resolver PianoVoicing para G13');
  assert.ok(pianoG13.voiceDistance <= 5, `Enlace pianístico debe ser cercano (obtenido: ${pianoG13.voiceDistance} st)`);
});

test('PracticePlayerViewModel: precalcula digitaciones económicas en chorusPlan y controla toggle opcional en Pentagrama', () => {
  const settingsObs = {
    value: {
      defaultInstrument: 'guitarra',
      chordNotation: 'americano',
      countInMeasures: 0,
      listeningRegister: 'real',
      audioVisualOffsetMs: 0,
      showFingerings: true,
      showLeftHand: true,
      showRightHand: true,
      showChordsOnScore: true,
      showOtherAnnotations: true,
      showBassFunctions: true
    },
    subscribe: () => () => {}
  };
  const fakeAppVm = {
    settings: settingsObs,
    progress: {
      value: {
        customChords: [],
        practiceStats: {},
        getPracticeStats: () => ({ repetitions: 0, totalSeconds: 0, checkedGoals: [], verified: false })
      },
      subscribe: () => () => {}
    },
    allPractices: { value: [], subscribe: () => () => {} },
    getPracticeMix: () => ({ melody: 1, chords: 0.6, bass: 0.7, metronome: 0.5, chordsEnabled: true, bassEnabled: true, metronomeEnabled: false }),
    updatePracticeMix: () => {},
    showSnackbar: () => {}
  };
  const fakeAudio = {
    configure() {},
    loadTimeline() {},
    setChorusPlan() {},
    play() {},
    pause() {},
    stop() {},
    playVoicing() {},
    onVisualEvent: null,
    onPassComplete: null,
    onPlaybackEnd: null
  };
  const vm = new PracticePlayerViewModel({
    appVm: fakeAppVm,
    audioService: fakeAudio,
    abcService: {
      extractTimeline: () => ({ measureCount: 12, chords: [] }),
      prepareAbcForRender: (abc) => abc
    },
    wakeLockService: { request() {}, release() {} },
    practiceIOService: null
  });

  // Por defecto el apoyo sobre Pentagrama arranca desactivado (uso con precaución)
  assert.equal(vm.showLiveDiagramInStaff.value, false);
  vm.toggleLiveDiagramInStaff();
  assert.equal(vm.showLiveDiagramInStaff.value, true);

  const bluesPr = new Practice({
    id: 'test-vivo-voicings',
    version: 3,
    type: 'harmony',
    title: 'Blues en Sol (Vivo)',
    instruments: ['guitarra'],
    category: 'repertorio',
    level: 2,
    key: 'G',
    timeSignature: '4/4',
    tempo: { start: 85, target: 115, step: 5 },
    style: 'blues',
    comping: 'shuffle',
    progression: [
      { chord: 'G7', bars: 4 },
      { chord: 'C7', bars: 2 },
      { chord: 'G7', bars: 2 },
      { chord: 'D7', bars: 1 },
      { chord: 'C7', bars: 1 },
      { chord: 'G7', bars: 1 },
      { chord: 'D7', bars: 1 }
    ]
  });

  vm.loadPractice(bluesPr);
  vm.setCompingFeel('vivo');
  const plan = vm.regenerateChorusPlan({ rng: makeSeededRng(202611) });
  assert.ok(plan, 'Debe generar chorusPlan en modo vivo');

  const allHits = plan.eventsByIndex.flat();
  const variedHits = allHits.filter((h) => h.isVariation);
  assert.ok(variedHits.length > 0, 'Debe haber variaciones generadas en modo vivo');
  assert.ok(
    variedHits.some((h) => h.voicing && typeof h.motionHint === 'string' && h.motionHint.length > 0),
    'Las variaciones en chorusPlan deben traer voicing precalculado y sugerencia de movimiento económico'
  );

  const step0Vars = plan.stepVariations[0] || [];
  if (step0Vars.length > 0) {
    assert.ok(step0Vars.some((v) => v.voicing), 'stepVariations debe precalcular voicing tocable para los chips');
  }

  // Regresión v1.10.1: los eventos visuales liveComping deben quedar estrictamente acotados
  // dentro del rango temporal del acorde (nunca antes del inicio por humanizeMs negativo ni después del cambio)
  const fakeMetronome = { ensureAudioContext: () => null };
  const audio = new AudioSynthService(fakeMetronome);
  audio._scheduleVoicingAt = () => {};
  const fakeCtx = { currentTime: 10.0 };
  audio._scheduleOrganicComping(fakeCtx, {
    chordSymbol: 'G7',
    voicingMidis: [43, 53, 59, 62],
    startTime: 12.0,
    durationBeats: 4,
    beatsPerMeasure: 4,
    secPerBeat: 0.5,
    pattern: 'shuffle',
    feel: 'vivo',
    context: { nextChordSymbol: 'C7', nextVoicingMidis: [48, 52, 58, 60] },
    instrument: 'acoustic-guitar',
    volume: 0.7,
    preplannedHits: [
      { beatOffset: 0, durationBeats: 1, midis: [43, 53, 59], mode: 'strum-down', volumeScale: 1, strumMs: 14, humanizeMs: -18, baseSymbol: 'G7', displaySymbol: 'G7', techniqueLabel: 'Base', isVariation: false, stepIndex: 0 },
      { beatOffset: 3.98, durationBeats: 0.5, midis: [44, 54, 60], mode: 'block', volumeScale: 0.8, strumMs: 6, humanizeMs: 22, baseSymbol: 'G7', displaySymbol: 'Ab7', techniqueLabel: 'Aprox. cromática +½', isVariation: true, stepIndex: 0 }
    ]
  });
  assert.equal(audio._visualQueue.length, 2);
  assert.ok(audio._visualQueue[0].time >= 12.0, 'El evento visual no debe dispararse antes del inicio del paso por humanizeMs negativo');
  assert.ok(audio._visualQueue[1].time < 14.0, 'El evento visual no debe invadir el paso siguiente por humanizeMs positivo');

  // Regresión v1.10.4: cambiar a Piano en práctica de armonía respeta el modo elegido (Diagramas / Partitura / Mixto / Cifrado)
  vm.setViewMode('diagramas');
  vm.setVoicingInstrument('piano');
  assert.equal(vm.viewMode.value, 'diagramas', 'Cambiar a Piano no debe forzar el salto a Partitura si el alumno eligió Diagramas');
  assert.ok(vm.harmonySteps.value.every((s) => s.voicing?.isPianoVoicing), 'Piano debe disponer de digitaciones de teclado en Diagramas');
  vm.setScoreLayer('chorus', { preserveViewMode: true });
  vm.setViewMode('mixto');
  assert.equal(vm.viewMode.value, 'mixto', 'preserveViewMode permite activar Mixto sin rebotar por Pentagrama');
  assert.ok(vm.chorusScoreAbc.value.includes('%%staves {1 2}'), 'Piano genera gran pentagrama de la armonía cuando se elige Partitura o Mixto');
  vm.setVoicingInstrument('guitarra');
  assert.equal(vm.viewMode.value, 'mixto', 'Cambiar a Guitarra mantiene la vista elegida y ofrece también partitura de la armonía');
  assert.ok(vm.chorusScoreAbc.value.includes('clef=treble-8'), 'Guitarra genera partitura treble-8 de la armonía');

  // Regresión v1.11.0: Modo atril automático al reproducir (isExecutionFocus)
  assert.equal(vm.isExecutionFocus.value, false, 'En reposo isExecutionFocus debe estar inactivo');
  vm.play();
  assert.equal(vm.isExecutionFocus.value, true, 'Al poner Play con autoFocusOnPlay=true se activa el modo ejecución');
  vm.toggleFocusControlsRevealed();
  assert.equal(vm.isExecutionFocus.value, false, 'El botón Controles despliega temporalmente todo sin pausar');
  assert.equal(vm.isPlaying.value, true, 'Mostrar controles no detiene la reproducción');
  vm.toggleFocusControlsRevealed();
  assert.equal(vm.isExecutionFocus.value, true, 'Volver a Atril reactiva el modo ejecución');
  vm.pause();
  assert.equal(vm.isExecutionFocus.value, false, 'Al pausar reaparecen automáticamente todos los controles');
  vm.play();
  assert.equal(vm.isExecutionFocus.value, true);
  vm.stop();
  assert.equal(vm.isExecutionFocus.value, false, 'Al detener reaparecen automáticamente todos los controles');

  vm.dispose();
});

test('Acompañamiento armónico v1.13.1: fallback bloque con pad-decay, mezcla por tipo y patrones rock/funk/pop/shuffle', async () => {
  const { Practice } = await import('../src/models/Practice.js');
  const { PracticeMixStore } = await import('../src/stores/PracticeMixStore.js');

  // 1) Fallback de comping: melody/mixed sin comping -> 'bloque'; harmony sin comping -> 'negras-abajo'
  const melodyPr = new Practice({
    id: 'test-mel-fallback',
    title: 'Escala con cifrado',
    instruments: ['guitarra'],
    category: 'escala',
    level: 1,
    key: 'C',
    timeSignature: '4/4',
    tempo: { start: 60, target: 90, step: 5 },
    abc: 'X:1\nM:4/4\nL:1/4\nK:C clef=treble-8\n"C"C D E F |]'
  });
  assert.equal(melodyPr.comping, 'bloque', 'Práctica melody sin comping debe usar bloque en vez de negras-abajo');

  const mixedTechPr = new Practice({
    id: 'test-mixed-tech',
    title: 'Riff técnico mixto',
    instruments: ['guitarra'],
    category: 'tecnica',
    level: 2,
    key: 'C',
    timeSignature: '4/4',
    tempo: { start: 60, target: 90, step: 5 },
    progression: [{ chord: 'C', bars: 1 }],
    abc: 'X:1\nM:4/4\nL:1/4\nK:C clef=treble-8\n"C"C D E F |]'
  });
  assert.equal(mixedTechPr.comping, 'bloque', 'Práctica mixed sin comping debe usar bloque');

  const mixedRepPr = new Practice({
    id: 'test-mixed-rep',
    title: 'Tema tradicional',
    instruments: ['guitarra'],
    category: 'repertorio',
    rights: 'public_domain',
    level: 2,
    key: 'C',
    timeSignature: '4/4',
    tempo: { start: 80, target: 110, step: 5 },
    progression: [{ chord: 'C', bars: 1 }],
    abc: 'X:1\nM:4/4\nL:1/4\nK:C clef=treble-8\n"C"C D E F |]'
  });

  const harmonyPr = new Practice({
    id: 'test-harm-fallback',
    title: 'Solo armonía',
    instruments: ['guitarra'],
    category: 'cambios',
    level: 1,
    key: 'C',
    timeSignature: '4/4',
    tempo: { start: 60, target: 90, step: 5 },
    progression: [{ chord: 'C', bars: 1 }]
  });
  assert.equal(harmonyPr.comping, 'negras-abajo', 'Práctica harmony sin comping conserva negras-abajo');

  // 2) Mezcla inteligente por tipo de práctica (y respeto a mezclas guardadas por el usuario)
  const mixStore = new PracticeMixStore({ storageService: {} });
  assert.equal(mixStore.getPracticeMix(harmonyPr).chords, 0.6, 'Harmony debe tener acordes protagonistas (0.60)');
  assert.equal(mixStore.getPracticeMix(mixedRepPr).chords, 0.3, 'Mixed de repertorio debe tener acompañamiento suave (0.30)');
  assert.equal(mixStore.getPracticeMix(mixedTechPr).chords, 0.22, 'Mixed de técnica debe usar colchón muy suave (0.22)');
  assert.equal(mixStore.getPracticeMix(melodyPr).chords, 0.22, 'Melody escrita debe usar colchón muy suave (0.22)');
  await mixStore.savePracticeMix(mixedTechPr.id, { melody: 1, chords: 0.75, bass: 0.7, metronome: 0.65, chordsEnabled: true, metronomeEnabled: true });
  assert.equal(mixStore.getPracticeMix(mixedTechPr).chords, 0.75, 'Debe respetar la mezcla personalizada guardada por el usuario');

  // 3) Patrones en AudioSynthService._scheduleCompingPattern: 0 caídas a negras planas
  const synth = new AudioSynthService();
  const captured = [];
  synth._scheduleVoicingAt = (_ctx, midis, startTime, duration, mode, _inst, volume, _strum, expr) => {
    captured.push({ count: midis.length, startTime, duration, mode, volume, expr });
  };

  const runPattern = (pattern) => {
    captured.length = 0;
    synth._scheduleCompingPattern({}, [48, 52, 55, 60], 0, 4, 0.5, pattern, 'acoustic-guitar', 1.0, false);
    return [...captured];
  };

  const bloqueHits = runPattern('bloque');
  assert.equal(bloqueHits.length, 1);
  assert.equal(bloqueHits[0].expr?.articulation, 'pad-decay', 'bloque debe usar pad-decay');

  const rockHits = runPattern('rock-corcheas');
  assert.equal(rockHits.length, 2, 'rock-corcheas debe hacer 2 apoyos sobrios (tiempos 1 y 3), no 4 negras');
  assert.ok(rockHits.every((h) => h.expr?.articulation === 'pad-decay'));

  const funkHits = runPattern('funk-16');
  assert.equal(funkHits.length, 3, 'funk-16 debe ejecutar 3 golpes sincopados cortos');
  assert.ok(funkHits.every((h) => h.expr?.articulation === 'staccato'));

  const popHits = runPattern('pop-sincopa');
  assert.equal(popHits.length, 3, 'pop-sincopa debe ejecutar patrón aireado de 3 ataques');

  const bluesHits = runPattern('blues-shuffle');
  assert.equal(bluesHits.length, 8, 'blues-shuffle debe ejecutar shuffle con corchea atresillada (8 ataques en 4/4)');

  const arpegioHits = runPattern('balada-arpegio');
  assert.ok(arpegioHits.every((h) => h.mode === 'arpeggio-asc'), 'balada-arpegio debe mapear a arpeggio-asc');

  const negrasHits = runPattern('negras-abajo');
  assert.equal(negrasHits.length, 4);
  assert.ok(negrasHits[1].volume < negrasHits[0].volume * 0.7, 'negras-abajo debe bajar sensiblemente los tiempos débiles');
  assert.equal(negrasHits[1].expr?.articulation, 'pad-decay');

  // 4) Envolvente pad-decay: confirma caída exponencial progresiva hacia el silencio
  const gainRamps = [];
  const fakeParam = (log) => ({
    setValueAtTime: (v, t) => log && log.push({ op: 'set', v, t }),
    linearRampToValueAtTime: (v, t) => log && log.push({ op: 'lin', v, t }),
    exponentialRampToValueAtTime: (v, t) => log && log.push({ op: 'exp', v, t }),
    cancelScheduledValues: () => {},
    setTargetAtTime: () => {}
  });
  const fakeCtx = {
    currentTime: 0,
    destination: {},
    createGain: () => {
      const log = gainRamps.length === 0 ? gainRamps : null;
      return { gain: fakeParam(log), connect: () => {} };
    },
    createBiquadFilter: () => ({ type: 'lowpass', frequency: fakeParam(null), connect: () => {} }),
    createOscillator: () => ({ type: 'triangle', frequency: fakeParam(null), connect: () => {}, start: () => {}, stop: () => {}, onended: null })
  };
  const synth2 = new AudioSynthService();
  synth2._playPluckedNote(fakeCtx, 60, 0, 1.5, 'nylon-guitar', 0.5, { articulation: 'pad-decay' });
  const peakOp = gainRamps.find((r) => r.op === 'lin');
  const expOps = gainRamps.filter((r) => r.op === 'exp');
  assert.ok(peakOp && expOps.length >= 2, 'pad-decay debe programar ataque y decaimiento exponencial');
  assert.ok(expOps[1].v < peakOp.v * 0.08, `pad-decay debe perder sustain hacia el silencio (final=${expOps[1].v} vs pico=${peakOp.v})`);
});
