import test from 'node:test';
import assert from 'node:assert/strict';

import { EventBus } from '../src/core/EventBus.js';
import { Router } from '../src/core/Router.js';
import { loadBuiltinCatalog } from '../src/data/catalog.js';
import { Practice, VALID_INSTRUMENTS } from '../src/models/Practice.js';
import { Settings } from '../src/models/Settings.js';
import { STYLE_PATHS, TECHNICAL_GOALS, getDifficultyLabel } from '../src/models/StudyGoal.js';
import { ImportExportService } from '../src/services/ImportExportService.js';
import {
  buildGoalRoutine,
  classifyPracticeTechnicalGoals,
  getStylePathsForInstrument,
  getTechnicalGoalsForInstrument,
  resolveActiveGoal
} from '../src/services/StudyGoalService.js';
import { AppViewModel } from '../src/viewmodels/AppViewModel.js';
import { HomeViewModel } from '../src/viewmodels/HomeViewModel.js';
import { PracticeListViewModel } from '../src/viewmodels/PracticeListViewModel.js';
import { ProgressViewModel } from '../src/viewmodels/ProgressViewModel.js';

function createMemoryEnv(practices) {
  let savedSettings = null;
  let savedProgress = null;
  const storageService = {
    getUserPractices: async () => [],
    saveUserPractice: async () => {},
    deleteUserPractice: async () => {},
    loadSettings: async () => savedSettings,
    saveSettings: async (s) => { savedSettings = s; },
    loadProgress: async () => savedProgress,
    saveProgress: async (p) => { savedProgress = p; },
    loadPracticeMixes: async () => ({}),
    savePracticeMixes: async () => {},
    loadStudySessions: async () => [],
    saveStudySessions: async () => {},
    loadDraft: async () => null,
    saveDraft: async () => {},
    clearDraft: async () => {}
  };
  const router = new Router(null);
  const appVm = new AppViewModel({
    storageService,
    themeService: { apply: () => {} },
    wakeLockService: { setEnabled: () => {}, request: () => {}, release: () => {} },
    router,
    eventBus: new EventBus(),
    loadCatalogFn: async () => practices
  });
  return { appVm, router, getSavedSettings: () => savedSettings };
}

test('Objetivos Técnicos: 0 prácticas huérfanas, los 6 pilares poblados en los 4 instrumentos y ordenados por dificultad', async () => {
  const catalog = await loadBuiltinCatalog();
  const nonRep = catalog.filter((p) => !p.isRepertoire && p.category !== 'repertorio');
  assert.ok(nonRep.length >= 140, 'Debe haber al menos 140 prácticas de estudio no-repertorio');

  for (const pr of nonRep) {
    const goals = classifyPracticeTechnicalGoals(pr);
    assert.ok(goals.length >= 1, `La práctica ${pr.id} no puede quedar huérfana de objetivos técnicos`);
  }

  for (const inst of VALID_INSTRUMENTS) {
    const instList = catalog.filter((p) => p.instruments.includes(inst));
    const techGoals = getTechnicalGoalsForInstrument(inst, instList);
    assert.equal(techGoals.length, TECHNICAL_GOALS.length);

    for (const g of techGoals) {
      assert.ok(g.totalCount >= 1, `${inst} / ${g.id} debe tener al menos 1 práctica`);
      assert.ok(g.subtitle.length > 10, `${inst} / ${g.id} debe tener subtítulo adaptado al instrumento`);
      // Verifica orden progresivo ascendente por dificultad (level 1..5)
      for (let i = 1; i < g.practices.length; i += 1) {
        assert.ok(
          g.practices[i].level >= g.practices[i - 1].level,
          `${inst} / ${g.id} debe estar ordenado de menor a mayor dificultad`
        );
      }
    }
  }

  assert.equal(getDifficultyLabel(1), 'Inicial');
  assert.equal(getDifficultyLabel(3), 'Intermedio');
  assert.equal(getDifficultyLabel(5), 'Maestro');
});

test('Caminos de Estilo: curados por instrumento (incluye Bach en Bajo, Jazz en 3 instrumentos, Clásico en Piano, Funk, Soul y Rock)', async () => {
  const catalog = await loadBuiltinCatalog();

  const expectedPathsByInstrument = {
    'guitarra-clasica': ['camino-barroco', 'camino-clasico-romantico', 'camino-popular'],
    guitarra: ['camino-jazz', 'camino-blues', 'camino-funk', 'camino-soul-neosoul', 'camino-rock-metal', 'camino-popular'],
    bajo: ['camino-barroco', 'camino-jazz', 'camino-blues', 'camino-funk', 'camino-soul-neosoul', 'camino-rock-metal', 'camino-popular'],
    piano: ['camino-barroco', 'camino-clasico-romantico', 'camino-jazz', 'camino-blues', 'camino-funk', 'camino-soul-neosoul', 'camino-popular']
  };

  for (const [inst, expectedIds] of Object.entries(expectedPathsByInstrument)) {
    const instList = catalog.filter((p) => p.instruments.includes(inst));
    const paths = getStylePathsForInstrument(inst, instList);
    assert.deepEqual(paths.map((p) => p.id), expectedIds, `Caminos esperados para ${inst}`);
    for (const path of paths) {
      assert.ok(path.totalCount >= 1, `${inst} / ${path.id} debe incluir prácticas reales desde Etapa 1`);
      assert.ok(path.stages.length >= 1, `${inst} / ${path.id} debe organizarse en etapas pedagógicas`);
    }
  }

  // Verifica que Bach / Barroco en Bajo incluya las Suites de Bach en la etapa Repertorio
  const bassList = catalog.filter((p) => p.instruments.includes('bajo'));
  const bassBaroque = getStylePathsForInstrument('bajo', bassList).find((p) => p.id === 'camino-barroco');
  const repStage = bassBaroque.stages.find((s) => s.id === 'repertorio');
  assert.ok(repStage && repStage.practices.length >= 2, 'Barroco en Bajo debe incluir las obras de Bach en etapa Repertorio');
  assert.ok(STYLE_PATHS.length >= 8);
});

test('Relación N a M + persistencia de objetivo activo: dominar una práctica actualiza Técnica, Camino, Inicio y Progreso', async () => {
  const catalog = await loadBuiltinCatalog();
  const { appVm, getSavedSettings } = createMemoryEnv(catalog);
  await appVm.init();

  const listVm = new PracticeListViewModel(appVm);
  const homeVm = new HomeViewModel(appVm);
  const progVm = new ProgressViewModel(appVm, new ImportExportService());

  // 4 pestañas + alias histórico 'ruta' -> 'tecnica'
  assert.equal(listVm.activeSection.value, 'tecnica');
  listVm.setActiveSection('caminos');
  assert.equal(listVm.activeSection.value, 'caminos');
  listVm.setActiveSection('ruta');
  assert.equal(listVm.activeSection.value, 'tecnica');

  // Cambiamos a Bajo y fijamos el camino "Dominar el Barroco" como objetivo activo
  listVm.setInstrument('bajo');
  await listVm.setActiveGoal('path', 'camino-barroco', 'Dominar el Barroco');
  assert.deepEqual(appVm.settings.value.activeGoalByInstrument.bajo, { kind: 'path', id: 'camino-barroco' });
  assert.deepEqual(getSavedSettings().activeGoalByInstrument.bajo, { kind: 'path', id: 'camino-barroco' });

  // Settings deserializa correctamente activeGoalByInstrument
  const rehydrated = new Settings(getSavedSettings());
  assert.deepEqual(rehydrated.activeGoalByInstrument.bajo, { kind: 'path', id: 'camino-barroco' });

  // Home refleja inmediatamente el objetivo activo y arma la rutina enfocada en Barroco
  assert.equal(homeVm.activeGoal.value.id, 'camino-barroco');
  assert.ok(homeVm.todayRoutine.value.title.includes('Barroco'));
  assert.ok(homeVm.todayRoutine.value.items.length >= 2);
  assert.ok(homeVm.activeGoalSummary.value.recommended.length >= 1);

  // Dominar "Alternancia índice–medio (i–m)" (práctica técnica de bajo presente también en Barroco y Funk)
  const altIm = catalog.find((p) => p.id === 'b-ola1-n1-alt-im');
  assert.ok(altIm);
  await appVm.recordPracticeSession({
    practiceId: altIm.id,
    bpm: altIm.tempo.target,
    targetBpm: altIm.tempo.target,
    repetitions: 3,
    studySeconds: 180,
    instruments: altIm.instruments
  });

  // Cuenta simultáneamente en el Objetivo Técnico "Mano derecha" Y en el Camino "Barroco"
  const bassRightHand = progVm.technicalGoalsOverview.value.find((g) => g.id === 'mano-derecha');
  const bassBaroque = progVm.stylePathsOverview.value.find((p) => p.id === 'camino-barroco');
  assert.ok(bassRightHand.masteredCount >= 1, 'Debe avanzar en Mano derecha');
  assert.ok(bassBaroque.masteredCount >= 1, 'Debe avanzar automáticamente en el camino Barroco');

  // buildGoalRoutine y resolveActiveGoal funcionan incluso en catálogos mínimos
  const tinyPractice = new Practice({
    id: 'tiny-1', version: 2, type: 'melody', title: 'Prueba', instruments: ['piano'],
    category: 'tecnica', level: 1, key: 'C', timeSignature: '4/4',
    tempo: { start: 60, target: 80, step: 5 },
    abc: 'X:1\nM:4/4\nL:1/4\nK:C clef=treble\nC D E F |]', origin: 'builtin'
  });
  const resolved = resolveActiveGoal('piano', null, [tinyPractice]);
  assert.ok(resolved);
  const routine = buildGoalRoutine(resolved, [tinyPractice]);
  assert.equal(routine.items.length, 1);

  listVm.dispose();
  homeVm.dispose();
  progVm.dispose();
  appVm.dispose();
});

test('Ola A (Funk, Soul y Neo-Soul): 21 prácticas auditadas para Guitarra, Bajo y Piano integradas en Caminos', async () => {
  const catalog = await loadBuiltinCatalog();
  const olaA = catalog.filter((p) => p.tags.includes('ola-a'));
  assert.equal(olaA.length, 21, 'Ola A debe aportar exactamente 21 prácticas (7 guitarra, 7 bajo, 7 piano)');

  for (const inst of ['guitarra', 'bajo', 'piano']) {
    const instOlaA = olaA.filter((p) => p.instruments.includes(inst));
    assert.equal(instOlaA.length, 7, `${inst} debe tener 7 prácticas dedicadas en Ola A`);

    const instList = catalog.filter((p) => p.instruments.includes(inst));
    const paths = getStylePathsForInstrument(inst, instList);
    const funk = paths.find((p) => p.id === 'camino-funk');
    const soul = paths.find((p) => p.id === 'camino-soul-neosoul');
    assert.ok(funk && funk.totalCount >= 7, `${inst} / camino-funk debe tener al menos 7 prácticas (actual: ${funk?.totalCount})`);
    assert.ok(soul && soul.totalCount >= 10, `${inst} / camino-soul-neosoul debe tener al menos 10 prácticas (actual: ${soul?.totalCount})`);
    assert.equal(funk.plannedWaveLabel, null, 'camino-funk ya no debe mostrar aviso de ola pendiente');
    assert.equal(soul.plannedWaveLabel, null, 'camino-soul-neosoul ya no debe mostrar aviso de ola pendiente');
  }
});

test('Ola B (Rock Clásico, Hard Rock y Heavy Metal): 16 prácticas auditadas para Guitarra y Bajo integradas en Caminos', async () => {
  const catalog = await loadBuiltinCatalog();
  const olaB = catalog.filter((p) => p.tags.includes('ola-b'));
  assert.equal(olaB.length, 16, 'Ola B debe aportar exactamente 16 prácticas (10 guitarra, 6 bajo)');
  assert.equal(olaB.filter((p) => p.instruments.includes('guitarra')).length, 10);
  assert.equal(olaB.filter((p) => p.instruments.includes('bajo')).length, 6);

  for (const inst of ['guitarra', 'bajo']) {
    const instList = catalog.filter((p) => p.instruments.includes(inst));
    const rockPath = getStylePathsForInstrument(inst, instList).find((p) => p.id === 'camino-rock-metal');
    assert.ok(rockPath && rockPath.totalCount >= 15, `${inst} / camino-rock-metal debe tener al menos 15 prácticas`);
    assert.equal(rockPath.plannedWaveLabel, null, 'camino-rock-metal ya no debe mostrar aviso de ola pendiente');
  }

  const bass5Metal = olaB.find((p) => p.id === 'b-ola-b-metal-5c-drop-riff');
  assert.equal(bass5Metal?.tuning, 'bass-5');
});

test('Ola C (Piano Clásico y Romántico): 6 prácticas en gran pentagrama integradas al camino Clásico / Romántico', async () => {
  const catalog = await loadBuiltinCatalog();
  const olaC = catalog.filter((p) => p.tags.includes('ola-c'));
  assert.equal(olaC.length, 6, 'Ola C debe aportar exactamente 6 prácticas de piano clásico/romántico');
  assert.ok(olaC.every((p) => p.instruments.includes('piano') && p.abc.includes('%%staves {1 2}')));

  const pianoList = catalog.filter((p) => p.instruments.includes('piano'));
  const classicPath = getStylePathsForInstrument('piano', pianoList).find((p) => p.id === 'camino-clasico-romantico');
  const repStage = classicPath.stages.find((s) => s.id === 'repertorio');
  assert.ok(repStage && repStage.practices.length >= 8, `Piano Clásico/Romántico debe tener al menos 8 obras de repertorio (hay ${repStage?.practices.length})`);
  assert.equal(classicPath.plannedWaveLabel, null, 'camino-clasico-romantico ya no debe mostrar aviso de ola pendiente');
});

test('Auditoría técnica v1.12.1 (Ola 1): %%staves (1 2), tresillos ABC 2.1, ejecutabilidad física, metadatos y ghost notes "^x"', async () => {
  const { AbcService, validateAbcInstrumentRange, validateAbcMeasures } = await import('../src/services/AbcService.js');
  const catalog = await loadBuiltinCatalog();
  const byId = (id) => catalog.find((p) => p.id === id);

  // 1) Guitarra clásica polifónica (#25–#30): %%staves (1 2) + stem=up/down en las 6 prácticas
  for (const id of [
    'gc-ola1-n2-apoyando-ma',
    'gc-ola1-n2-media-cejilla',
    'gc-ola1-n2-ligados-clasicos',
    'gc-ola1-n3-cambio-posicion',
    'gc-ola1-n4-prep-tremolo',
    'gc-ola1-n4-armonicos'
  ]) {
    const p = byId(id);
    assert.ok(p?.abc.includes('%%staves (1 2)'), `${id} debe declarar %%staves (1 2)`);
    assert.ok(p.abc.includes('V:1 stem=up') && p.abc.includes('V:2 stem=down'), `${id} debe declarar plicas V:1 stem=up / V:2 stem=down`);
    assert.equal(validateAbcMeasures(p.abc).valid, true, `${id} debe tener suma exacta de compases`);
    assert.equal(validateAbcInstrumentRange(p.abc, 'guitarra-clasica').valid, true, `${id} debe respetar rango físico`);
  }

  // 2) Ejecutabilidad física puntual
  assert.ok(byId('gc-ola1-n4-armonicos').abc.includes('\"^XII\"[gbe\']3'), 'Armónicos c.8 debe usar [gbe\'] en traste XII');
  assert.ok(!byId('gc-ola1-n3-cambio-posicion').abc.includes('G,6'), 'Cambio de posición c.3 no debe exigir G,6 con pos. VII');
  assert.ok(!byId('gc-ola1-n2-ligados-clasicos').abc.includes('D4'), 'Ligados clásicos cc.5–6 no deben cortar bajo en 4.ª al aire');
  assert.ok(byId('g-ola1-n3-dobles-paradas').abc.includes('[Ec]2 [Fd] [Ge] [Af]2 [Bg]2'), 'Dobles paradas c.7 debe usar sextas diatónicas');
  assert.ok(byId('g-ola1-n3-dobles-paradas').abc.includes('[e=g]'), 'Dobles paradas c.3 debe usar Sol natural [e=g] sobre D');
  assert.ok(byId('b-ola1-n3-5c-pos5').abc.includes('\"^④\"C,2') && byId('b-ola1-n3-5c-pos5').abc.includes('\"^④\"G,,2'));

  // 3) Tresillos ABC 2.1, escala Fa y blues 12/8
  const poli = byId('p-ola1-n4-polirritmia-3-2');
  assert.ok(!/"[\^_]\d"\(3/.test(poli.abc), 'Ninguna digitación debe preceder al operador (3');
  assert.ok(poli.abc.includes('(3\"^1\"F\"^2\"G\"^3\"A') && poli.abc.includes('(3\"_5\"F,\"_4\"G,\"_3\"A,'));
  assert.equal(validateAbcMeasures(poli.abc).valid, true);
  assert.ok(byId('p-ola1-n2-escala-fa').abc.includes('\"_5\"F,,'), 'Escala de Fa V:2 debe escribirse en F,,..F,');
  assert.ok(byId('p-ola1-n3-blues-gran-pent').abc.includes('z3') && !byId('p-ola1-n3-blues-gran-pent').abc.includes('z2 z'));

  // 4) Alineación de metadatos y comping
  const funkComp = byId('g-ola1-n3-funk-comping');
  assert.equal(funkComp.progression.at(-1).chord, 'Am7');
  assert.equal(funkComp.progression.at(-1).bars, 0.5);
  assert.equal(byId('b-ola1-n5-5c-fusion').comping, 'negras-abajo');
  assert.equal(byId('b-ola1-n3-latin-tumbao').comping, 'bloque');
  assert.ok(byId('b-ola1-n3-latin-tumbao').abc.includes('C,2- | \"C\"C,2'));

  // 5) Detección de notas fantasma "^x" en AbcService
  const abcSvc = new AbcService();
  const ghostPr = byId('b-ola1-n2-muting-ghost');
  const tl = abcSvc.extractTimeline(null, ghostPr.abc, { instrument: 'bajo', isBass: true, timeSignature: '4/4' });
  const ghostNotes = tl.notes.filter((n) => n.articulation === 'ghost');
  assert.ok(ghostNotes.length >= 6, `b-ola1-n2-muting-ghost debe detectar las notas fantasma "^x" (detectadas: ${ghostNotes.length})`);
});

test('Micro-técnicas v1.13.0: catálogo modular de 12 estudios, auditCue, escalera slap N3–N4–N5 y timbre cristalino de armónicos', async () => {
  const { AbcService, validateAbcInstrumentRange, validateAbcMeasures } = await import('../src/services/AbcService.js');
  const { AudioSynthService } = await import('../src/services/AudioSynthService.js');
  const catalog = await loadBuiltinCatalog();

  const microItems = catalog.filter((p) => p.tags.includes('micro-tecnica'));
  assert.equal(microItems.length, 12, `Debe haber exactamente 12 micro-técnicas (hay ${microItems.length})`);

  // Cobertura equilibrada: 3 por cada uno de los 4 instrumentos
  for (const inst of ['guitarra', 'guitarra-clasica', 'bajo', 'piano']) {
    const byInst = microItems.filter((p) => p.instruments.includes(inst));
    assert.equal(byInst.length, 3, `${inst} debe tener 3 micro-técnicas (hay ${byInst.length})`);
  }

  for (const p of microItems) {
    assert.equal(p.category, 'tecnica');
    assert.ok(typeof p.auditCue === 'string' && p.auditCue.length > 20, `${p.id} debe incluir auditCue`);
    assert.ok(p.technicalGoals.length >= 1, `${p.id} debe declarar technicalGoals explícitos`);
    assert.ok(p.pathIds.length >= 1, `${p.id} debe declarar pathIds explícitos`);
    assert.equal(validateAbcMeasures(p.abc).valid, true, `${p.id} debe sumar compases exactos`);
    assert.equal(validateAbcInstrumentRange(p.abc, p.instruments[0], { tuning: p.tuning }).valid, true, `${p.id} debe respetar rango físico`);
    // Round-trip de serialización preserva los campos nuevos
    const serialized = p.toJSON();
    assert.equal(serialized.auditCue, p.auditCue);
    assert.deepEqual(serialized.technicalGoals, p.technicalGoals);
    assert.deepEqual(serialized.pathIds, p.pathIds);
  }

  // Escalera completa de slap en bajo: N3 (octavas) → N4 (hammer-on) → N5 (ghosts) dentro de camino-funk
  const bassList = catalog.filter((p) => p.instruments.includes('bajo'));
  const funkBass = getStylePathsForInstrument('bajo', bassList).find((p) => p.id === 'camino-funk');
  const funkIds = new Set(funkBass.practices.map((p) => p.id));
  assert.ok(funkIds.has('b-ola-a-funk-slap-octavas'), 'Debe incluir slap N3');
  assert.ok(funkIds.has('b-micro-n4-slap-hammer'), 'Debe incluir puente de slap N4');
  assert.ok(funkIds.has('b-ola-a-funk-slap-ghosts'), 'Debe incluir slap N5');
  assert.equal(catalog.find((p) => p.id === 'b-micro-n4-slap-hammer').level, 4);

  // Detección de armónicos ("^arm. ...") en AbcService y despacho a _playHarmonicNote en AudioSynthService
  const abcSvc = new AbcService();
  const harmPr = catalog.find((p) => p.id === 'b-micro-n4-armonicos-nat-art');
  const harmTl = abcSvc.extractTimeline(null, harmPr.abc, { instrument: 'bajo', isBass: true, timeSignature: '4/4' });
  const harmNotes = harmTl.notes.filter((n) => n.articulation === 'harmonic');
  assert.equal(harmNotes.length, 12, `b-micro-n4-armonicos-nat-art debe detectar 12 armónicos (detectados: ${harmNotes.length})`);

  const synth = new AudioSynthService();
  let harmonicCalls = 0;
  synth._playHarmonicNote = () => { harmonicCalls += 1; };
  synth._playPluckedNote({ currentTime: 0 }, 55, 0.1, 0.5, 'electric-bass', 0.8, { articulation: 'harmonic' });
  assert.equal(harmonicCalls, 1, '_playPluckedNote debe despachar articulation="harmonic" a _playHarmonicNote');
});
