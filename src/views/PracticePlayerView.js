import {
  CATEGORY_LABELS,
  INSTRUMENT_LABELS,
  NOTATION_VIEW_LABELS,
  PRACTICE_TYPE_LABELS,
  RIGHTS_LABELS,
  STYLE_LABELS,
  SYNTH_INSTRUMENT_LABELS,
  formatChordSymbol,
  formatKeyName
} from '../core/i18n.js';
import { COMPING_PATTERNS } from '../models/ProgressionStep.js';
import { COMPING_FEEL_MODES } from '../services/CompingEngineService.js';
import {
  VOICING_INSTRUMENT_OPTIONS,
  getTuningForVoicingInstrument,
  normalizeVoicingInstrument
} from '../services/FingeringDesignService.js';
import { buildHarmonicChartBars } from '../services/HarmonicChartService.js';
import {
  createBassFretboardMapElement,
  createChordColorLegendElement,
  createChordSymbolElement
} from './ChordDiagramView.js';
import { renderVoicingDiagram } from './components/VoicingDiagramRenderer.js';
import { openNotationGuideModal } from './NotationGuideModal.js';
import { createSliderGroup, createSwitchRow, el, icon, openModalDialog, openSheetModal } from './uiHelpers.js';

/**
 * Pestañas del Bottom Sheet / Side Sheet de ajustes avanzados del reproductor.
 */
const SHEET_TABS = [
  { id: 'mezcla', label: 'Mezcla' },
  { id: 'bucle', label: 'Bucle' },
  { id: 'timbre', label: 'Timbre' },
  { id: 'vista', label: 'Vista' }
];

/**
 * Vista del Reproductor de Práctica v2 ("Modo Atril").
 * - Prioriza la partitura a todo el ancho con el selector Pentagrama / Cifrado / Mixto justo encima.
 * - Mantiene una barra de transporte fija abajo siempre visible mientras se toca.
 * - Relega los ajustes avanzados (Mezcla, Bucle, Timbre, Vista) a un bottom sheet (vertical)
 *   o side sheet a la derecha (apaisado / escritorio).
 * - Incluye guía de estudio plegable con lista de verificación de objetivos y modo pantalla completa.
 */
export class PracticePlayerView {
  /**
   * Construye la vista inyectando su ViewModel, AppViewModel y AbcService.
   * @param {import('../viewmodels/PracticePlayerViewModel.js').PracticePlayerViewModel} vm ViewModel del reproductor.
   * @param {import('../viewmodels/AppViewModel.js').AppViewModel} appVm ViewModel raíz.
   * @param {import('../services/AbcService.js').AbcService} abcService Servicio abcjs.
   */
  constructor(vm, appVm, abcService) {
    /** ViewModel del reproductor. */
    this._vm = vm;
    /** ViewModel global. */
    this._appVm = appVm;
    /** Servicio abcjs para renderizado adaptable. */
    this._abc = abcService;

    /** Contenedor DOM principal. */
    this._container = null;
    /** Suscripciones activas. */
    this._unsubs = [];
    /** ResizeObserver con debounce para redibujar sin cortar la reproducción. */
    this._resizeObserver = null;
    /** Temporizador debounce del ResizeObserver. */
    this._resizeTimer = null;
    /** Último ancho renderizado en píxeles. */
    this._lastScoreWidth = 0;
    /** Nodos SVG actualmente resaltados. */
    this._highlightedSvgNodes = [];
    /** Clave vertical del último sistema/fila encuadrado para evitar re-disparar scroll en cada nota. */
    this._lastScrolledSystemKey = null;
    /** Último compás encuadrado durante la reproducción para evitar layout reflows nota por nota. */
    this._lastScrolledMeasure = 0;
    /** Referencia cacheada a la barra superior para cálculos de encuadre sin consultas DOM repetidas. */
    this._cachedTopBarEl = null;
    /** Referencia al sheet modal abierto (si existe). */
    this._activeSheet = null;
    /** Estado del panel rápido de capas de anotaciones (plegado por defecto para despejar la partitura). */
    this._annotationsOpen = false;
    /** Estado del panel consolidado de Estudio (Patrón, Feel, Digitación y Walking) plegado por defecto. */
    this._studyDrawerOpen = false;
    /** Mapa stepIndex -> variación actualmente previsualizada con diagrama dentro de la tarjeta. */
    this._previewedStepVar = new Map();
    /** Índice de tarjeta actualmente mostrando un diagrama de variación en vivo durante la reproducción. */
    this._liveCardOverrideStepIdx = null;
    /** Instante (ms) en que se mostró la última variación en vivo (retención mínima anti-parpadeo). */
    this._liveCardVarShownAt = 0;
    /** Instante (ms) en que se mostró la última variación en la bandeja sobre pentagrama/cifrado. */
    this._liveTrayVarShownAt = 0;
    /** Paso activo al momento de la última variación en la bandeja. */
    this._liveTrayVarStepIdx = -1;
    /** Clave del último diagrama en vivo aplicado a la tarjeta activa (evita redibujos redundantes). */
    this._lastLiveCardSig = '';
    /** Clave del último diagrama mostrado en la bandeja en vivo (evita redibujos redundantes). */
    this._lastLiveTraySig = '';

    /** Listener de teclado: barra espaciadora alterna reproducir/pausar. */
    this._onKeyDown = (e) => {
      if (e.code !== 'Space') return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      this._vm.togglePlay();
    };

    /** Listener de orientación para redibujar la partitura al girar el dispositivo. */
    this._onOrientationChange = () => {
      this._scheduleScoreRedraw();
    };
  }

  /**
   * Monta el reproductor en el contenedor DOM.
   * @param {HTMLElement} container Nodo contenedor.
   */
  mount(container) {
    this._container = container;
    this._buildSkeleton();
    this._bindObservables();
    document.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('orientationchange', this._onOrientationChange);

    if (this._vm.practice.value) {
      this._renderHeaderAndGuide();
      this._renderViewBar();
      this._renderStudyDrawer();
      this._renderLiveCompingBanner();
      this._renderLiveVoicingTray(true);
      this._renderNotationSurface();
      this._syncTransportDom();
    }
  }

  /**
   * Carga una práctica específica en el ViewModel y actualiza la pantalla.
   * @param {import('../models/Practice.js').Practice} practice Práctica a practicar.
   */
  showPractice(practice) {
    if (!practice) return;
    if (this._vm.practice.value?.id !== practice.id) {
      this._previewedStepVar.clear();
      this._vm.loadPractice(practice);
    }
    if (this._container) {
      this._renderHeaderAndGuide();
      this._renderViewBar();
      this._renderStudyDrawer();
      this._renderLiveCompingBanner();
      this._renderLiveVoicingTray(true);
      this._renderNotationSurface();
      this._syncTransportDom();
    }
  }

  /**
   * Limpia observadores, sheet, teclado, audio y suscripciones al desmontar.
   */
  unmount() {
    this._closeSheet();
    this._vm.stop();
    document.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('orientationchange', this._onOrientationChange);
    if (this._resizeTimer) {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._dockResizeObserver) {
      this._dockResizeObserver.disconnect();
      this._dockResizeObserver = null;
    }
    document.documentElement.style.removeProperty('--transport-dock-height');
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
    this._highlightedSvgNodes = [];
    this._container = null;
  }

  /**
   * Abre el diálogo de detalles completos de la práctica actual (invocable desde la Top App Bar).
   */
  openCurrentDetails() {
    const pr = this._vm.practice.value;
    if (!pr) return;
    this._openPracticeDetailsModal(pr, this._appVm.settings.value.chordNotation);
  }

  /**
   * Construye el esqueleto despejado del Modo Atril:
   * - En escritorio amplio (>=1120px): partitura grande a la izquierda + Guía y Siguiente práctica en sidebar derecha.
   * - Sin encabezados ni menús ⋮ duplicados (el título y menú viven en la Top App Bar).
   * - Barra compacta de capas de anotación (Mano izq., Mano der., Acordes, Análisis) + acceso directo a la Guía de referencias.
   */
  _buildSkeleton() {
    this._container.innerHTML = '';

    this._metaStrip = el('div', { className: 'meta-strip', 'aria-label': 'Datos de la práctica' });
    this._viewBar = el('div', { className: 'player-view-bar' });
    this._studyDrawer = el('div', { className: 'study-drawer', style: 'display:none', 'aria-label': 'Ajustes de estudio, acompañamiento, digitación y walking' });
    this._annotationsBar = el('div', { className: 'annotations-bar', 'aria-label': 'Capas de referencias en partitura y diagramas' });
    this._liveCompingEl = el('div', {
      className: 'live-comping-bar',
      style: 'display:none',
      role: 'status',
      'aria-live': 'polite',
      'aria-label': 'Play-along y acompañamiento en vivo'
    });
    this._liveDiagramTrayEl = el('div', {
      className: 'live-voicing-tray',
      style: 'display:none',
      'aria-live': 'polite',
      'aria-label': 'Digitación en vivo con economía de movimiento'
    });
    this._countInEl = el('div', { className: 'count-in-overlay', style: 'display:none', 'aria-live': 'assertive' });
    this._scoreEl = el('div', { className: 'score-surface', 'aria-label': 'Partitura en pentagrama' });
    this._harmonyEl = el('div', { className: 'score-surface score-surface--panel', style: 'display:none', 'aria-label': 'Diagramas de acordes de la progresión' });
    this._chartEl = el('div', { className: 'score-surface score-surface--panel', style: 'display:none', 'aria-label': 'Grilla de cifrado de acordes' });
    this._guideHost = el('aside', { className: 'player-guide-host atril-workspace__side', 'aria-label': 'Guía de estudio y objetivos' });
    this._transportDock = el('div', { className: 'transport-dock', role: 'region', 'aria-label': 'Controles de reproducción' });

    const scoreWrap = el('div', { className: 'score-wrap' }, [
      this._countInEl,
      this._scoreEl,
      this._harmonyEl,
      this._chartEl
    ]);

    const mainCol = el('div', { className: 'atril-workspace__main' }, [
      this._metaStrip,
      this._viewBar,
      this._studyDrawer,
      this._annotationsBar,
      this._liveCompingEl,
      this._liveDiagramTrayEl,
      scoreWrap
    ]);

    this._workspaceEl = el('div', { className: 'atril-workspace' }, [
      mainCol,
      this._guideHost
    ]);

    this._layoutEl = el('div', { className: 'player-layout' }, [
      this._workspaceEl,
      this._transportDock
    ]);

    this._container.appendChild(this._layoutEl);

    // ResizeObserver con debounce para reflujo fluido sin perder posición de lectura ni reproducción
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect?.width || 0);
        if (w > 120 && Math.abs(w - this._lastScoreWidth) > 20) {
          this._scheduleScoreRedraw();
        }
      });
      this._resizeObserver.observe(scoreWrap);

      // Mide en vivo la altura real de la barra de transporte fija para no tapar la Guía de estudio
      this._dockResizeObserver = new ResizeObserver(() => this._syncDockClearance());
      this._dockResizeObserver.observe(this._transportDock);
    }

    this._buildTransportDock();
    this._syncDockClearance();
  }

  /**
   * Actualiza la variable CSS --transport-dock-height según la altura real de la barra inferior
   * para asegurar que la Guía de estudio y la partitura nunca queden cubiertas en móvil.
   */
  _syncDockClearance() {
    if (!this._transportDock) return;
    const rect = this._transportDock.getBoundingClientRect();
    const h = Math.ceil(rect.height || this._transportDock.offsetHeight || 0);
    if (h > 40) {
      document.documentElement.style.setProperty('--transport-dock-height', `${h}px`);
    }
  }

  /**
   * Agenda un redibujo con debounce (120 ms) preservando el scroll actual.
   */
  _scheduleScoreRedraw() {
    if (this._resizeTimer) clearTimeout(this._resizeTimer);
    this._resizeTimer = setTimeout(() => {
      if (!this._container) return;
      const scrollY = window.scrollY;
      this._renderNotationSurface();
      if (Math.abs(window.scrollY - scrollY) > 4) {
        window.scrollTo({ top: scrollY, behavior: 'auto' });
      }
    }, 120);
  }

  /**
   * Vincula los observables del PracticePlayerViewModel a las actualizaciones del DOM.
   */
  _bindObservables() {
    this._unsubs = [
      this._vm.practice.subscribe(() => {
        this._lastScrolledSystemKey = null;
        this._renderHeaderAndGuide();
        this._syncTransportDom();
      }),
      this._vm.renderableAbc.subscribe(() => this._renderNotationSurface()),
      this._vm.viewMode.subscribe(() => {
        this._renderViewBar();
        this._renderAnnotationsBar();
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.showLeftHand.subscribe(() => this._renderAnnotationsBar()),
      this._vm.showRightHand.subscribe(() => this._renderAnnotationsBar()),
      this._vm.showChordsOnScore.subscribe(() => this._renderAnnotationsBar()),
      this._vm.showOtherAnnotations.subscribe(() => this._renderAnnotationsBar()),
      this._vm.showBassFunctions.subscribe(() => this._renderAnnotationsBar()),
      this._vm.zoom.subscribe(() => this._renderNotationSurface()),
      this._vm.transposedKey.subscribe(() => this._renderHeaderAndGuide()),
      this._vm.isPlaying.subscribe(() => this._syncTransportDom()),
      this._vm.isPaused.subscribe(() => this._syncTransportDom()),
      this._vm.bpm.subscribe(() => this._syncTransportDom()),
      this._vm.loopEnabled.subscribe(() => this._syncTransportDom()),
      this._vm.metronomeEnabled.subscribe(() => this._syncTransportDom()),
      this._vm.countInStatus.subscribe((st) => this._renderCountIn(st)),
      this._vm.activeNoteEvents.subscribe((events) => this._highlightActiveNotes(events)),
      this._vm.activeMeasure.subscribe((m) => this._highlightActiveChartBar(m)),
      this._vm.activeChordStepIndex.subscribe((idx) => {
        this._highlightActiveHarmonyStep(idx);
        this._renderLiveVoicingTray();
      }),
      this._vm.harmonySteps.subscribe(() => {
        this._renderViewBar();
        this._renderStudyDrawer();
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.voicingInstrument.subscribe(() => {
        this._previewedStepVar.clear();
        this._renderViewBar();
        this._renderStudyDrawer();
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.fingeringDesignId.subscribe(() => {
        this._renderStudyDrawer();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.compingPattern.subscribe(() => {
        this._renderViewBar();
        this._renderStudyDrawer();
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.compingFeel.subscribe(() => {
        this._previewedStepVar.clear();
        this._renderViewBar();
        this._renderStudyDrawer();
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.chorusPlan.subscribe(() => {
        this._previewedStepVar.clear();
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.activeScoreLayer.subscribe(() => {
        this._renderViewBar();
        this._renderStudyDrawer();
        this._renderLiveCompingBanner();
        this._renderAnnotationsBar();
        this._renderNotationSurface();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.lockChorusVariation.subscribe(() => this._renderLiveCompingBanner()),
      this._vm.showLiveDiagramInStaff.subscribe(() => {
        this._renderLiveCompingBanner();
        this._renderLiveVoicingTray(true);
      }),
      this._vm.liveCompingEvent.subscribe(() => {
        this._renderLiveCompingBanner();
        this._syncLiveVariationOnActiveCard();
        this._renderLiveVoicingTray();
      }),
      this._vm.isPlaying.subscribe(() => {
        this._renderLiveCompingBanner();
        if (!this._vm.isPlaying.value) {
          this._syncLiveVariationOnActiveCard();
          this._renderLiveVoicingTray(true);
        }
      }),
      this._vm.chordsEnabled.subscribe(() => {
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
      }),
      this._vm.bassEnabled.subscribe(() => {
        this._renderLiveCompingBanner();
        this._renderNotationSurface();
      }),
      this._vm.loopStartMeasure.subscribe(() => this._renderLiveCompingBanner()),
      this._vm.loopEndMeasure.subscribe(() => this._renderLiveCompingBanner()),
      this._vm.voiceMode.subscribe(() => this._renderViewBar()),
      this._vm.hasMultipleVoices.subscribe(() => this._renderViewBar()),
      this._vm.showHarmonicAnalysis.subscribe(() => {
        this._renderViewBar();
        this._renderAnnotationsBar();
      }),
      this._vm.generatedWalkingAbc.subscribe(() => {
        this._renderViewBar();
        this._renderStudyDrawer();
        this._renderLiveCompingBanner();
      }),
      this._vm.practiceStats.subscribe(() => this._renderHeaderAndGuide()),
      this._vm.sessionRepetitions.subscribe(() => this._renderHeaderAndGuide()),
      this._vm.isAtrilFullscreen.subscribe((full) => {
        this._metaStrip.style.display = full ? 'none' : 'flex';
        this._guideHost.style.display = full ? 'none' : '';
        this._workspaceEl?.classList.toggle('atril-workspace--full', Boolean(full));
        this._renderViewBar();
        this._renderAnnotationsBar();
        this._scheduleScoreRedraw();
      }),
      this._vm.isExecutionFocus.subscribe((focused) => {
        const active = Boolean(focused);
        this._layoutEl?.classList.toggle('player-layout--execution-focus', active);
        this._workspaceEl?.classList.toggle('atril-workspace--execution-focus', active);
        this._syncTransportDom();
        this._syncDockClearance();
      }),
      this._vm.focusControlsRevealed.subscribe(() => this._syncTransportDom()),
      this._appVm.progress.subscribe(() => this._renderHeaderAndGuide()),
      this._appVm.settings.subscribe(() => {
        this._renderHeaderAndGuide();
        this._renderNotationSurface();
      })
    ];
  }

  /**
   * Renderiza la franja sobria de metadatos (máx. 4–5 píldoras de alto valor),
   * la barra de capas de anotación y la Guía de estudio + Siguiente práctica.
   */
  _renderHeaderAndGuide() {
    const pr = this._vm.practice.value;
    if (!pr || !this._metaStrip) return;

    const notation = this._appVm.settings.value.chordNotation;
    const prog = this._appVm.progress.value;
    const stats = this._vm.practiceStats.value;
    const keyLabel = formatKeyName(this._vm.transposedKey.value, notation);
    const semi = this._vm.transposeSemitones.value;

    this._metaStrip.innerHTML = '';
    const parts = [
      `Nivel ${pr.level}`,
      CATEGORY_LABELS[pr.category] || pr.category,
      `${keyLabel}${semi ? ` (${semi > 0 ? '+' : ''}${semi})` : ''} · ${pr.timeSignature}`,
      pr.form || null,
      stats?.bestBpm > 0 ? `Mejor ${stats.bestBpm}/${pr.tempo.target} BPM` : `Obj. ${pr.tempo.target} BPM`,
      this._vm.sessionRepetitions.value > 0
        ? `${this._vm.sessionRepetitions.value} vuelta${this._vm.sessionRepetitions.value === 1 ? '' : 's'}`
        : null
    ].filter(Boolean);

    parts.forEach((text, i) => {
      if (i > 0) this._metaStrip.appendChild(el('span', { className: 'meta-strip__dot', 'aria-hidden': 'true' }, ['·']));
      this._metaStrip.appendChild(el('span', { className: i === 0 ? 'meta-strip__lead' : 'meta-strip__item' }, [text]));
    });

    this._renderViewBar();
    this._renderAnnotationsBar();

    // Guía de estudio y objetivos: abierta por defecto en escritorio amplio (sidebar) y plegable en móvil
    const existingDetails = this._guideHost.querySelector('details');
    const isWideDesktop = typeof window !== 'undefined' && window.innerWidth >= 1120;
    const wasOpen = existingDetails ? existingDetails.open : isWideDesktop;
    const checkedCount = pr.goals.filter((_, idx) => prog.isGoalChecked(pr.id, idx)).length;

    const focusNodes = pr.focus
      ? Object.entries(pr.focus).map(([instKey, text]) =>
          el('div', { className: 'm3-body-md' }, [
            el('strong', {}, [`Foco ${INSTRUMENT_LABELS[instKey] || instKey}: `]),
            text
          ])
        )
      : [];

    const details = el('details', { className: 'm3-collapsible', open: wasOpen }, [
      el('summary', {}, [
        el('span', {}, [`Guía de estudio (${checkedCount}/${pr.goals.length})`]),
        icon('chevronDown', 20)
      ]),
      el('div', { className: 'm3-collapsible__content' }, [
        ...focusNodes,
        pr.notes ? el('p', { className: 'm3-body-md' }, [pr.notes]) : null,
        pr.goals.length > 0
          ? el(
              'div',
              { className: 'goal-check-list' },
              pr.goals.map((goal, idx) => {
                const isDone = prog.isGoalChecked(pr.id, idx);
                return el('label', { className: `goal-check-item ${isDone ? 'goal-check-item--done' : ''}` }, [
                  el('input', {
                    type: 'checkbox',
                    checked: isDone,
                    onChange: () => this._vm.toggleGoal(idx)
                  }),
                  el('span', {}, [goal])
                ]);
              })
            )
          : null,
        pr.sourceRef
          ? el('div', { className: 'm3-body-md', style: 'font-size:0.8rem' }, [
              el('strong', {}, ['Fuente: ']),
              pr.sourceRef
            ])
          : null,
        el('div', { className: 'm3-body-md' }, [
          `Inicio sugerido ${pr.tempo.start} BPM · Objetivo ${pr.tempo.target} BPM`
        ])
      ])
    ]);

    details.addEventListener('toggle', () => {
      if (details.open && !isWideDesktop) {
        this._syncDockClearance();
        requestAnimationFrame(() => {
          details.scrollIntoView({ behavior: 'smooth', block: 'end' });
        });
      }
    });

    // Tarjeta de continuidad: "Siguiente práctica" para encadenar el estudio sin volver al listado
    const nextPr = this._vm.getNextPracticeInContext();
    const nextCard = nextPr
      ? el('div', { className: 'm3-card next-practice-card' }, [
          el('span', { className: 'm3-label' }, ['SIGUIENTE PRÁCTICA']),
          el('strong', { className: 'm3-title-md' }, [nextPr.title]),
          el('span', { className: 'm3-body-md' }, [`Nivel ${nextPr.level} · ${formatKeyName(nextPr.key, notation)} · Obj. ${nextPr.tempo.target} BPM`]),
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--tonal',
              ripple: true,
              onClick: () => this._vm.openNextPractice()
            },
            ['Continuar con esta', icon('arrowRight', 16)]
          )
        ])
      : null;

    const auditCueCard = pr.auditCue
      ? el('div', { className: 'audit-cue-callout', role: 'note' }, [
          el('div', { className: 'audit-cue-callout__header' }, [
            icon('target', 16),
            el('span', { className: 'm3-label' }, ['PRUEBA AUDITIVA'])
          ]),
          el('p', { className: 'm3-body-md audit-cue-callout__text' }, [pr.auditCue])
        ])
      : null;

    this._guideHost.innerHTML = '';
    if (auditCueCard) this._guideHost.appendChild(auditCueCard);
    this._guideHost.appendChild(details);
    if (nextCard) this._guideHost.appendChild(nextCard);
  }

  /**
   * Renderiza el cajón compacto de capas de anotación (pentagrama + etiquetas de diagramas).
   */
  _renderAnnotationsBar() {
    if (!this._annotationsBar) return;
    const pr = this._vm.practice.value;
    const mode = this._vm.viewMode.value;
    const hasSteps = (this._vm.harmonySteps.value || []).length > 0;
    const isStaffVisible = Boolean(
      pr &&
      (pr.type !== 'harmony' ? mode !== 'cifrado' && mode !== 'diagramas' : mode === 'pentagrama' || mode === 'mixto') &&
      this._vm.renderableAbc.value
    );
    const isDiagramsVisible = Boolean(
      pr &&
      ((pr.type === 'harmony' && mode !== 'cifrado' && mode !== 'pentagrama') || mode === 'diagramas' || (hasSteps && mode === 'mixto'))
    );

    if ((!isStaffVisible && !isDiagramsVisible) || !this._annotationsOpen) {
      this._annotationsBar.style.display = 'none';
      this._annotationsBar.innerHTML = '';
      return;
    }

    this._annotationsBar.style.display = 'flex';
    this._annotationsBar.innerHTML = '';

    const isChordsDisabledByMode = mode === 'pentagrama';
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const layer = this._vm.activeScoreLayer.value;
    const isPiano = layer === 'walking'
      ? false
      : (pr.type === 'harmony' || layer === 'chorus')
        ? vInst === 'piano'
        : (pr.instruments.includes('piano') && (pr.instruments.length === 1 || pr.instruments[0] === 'piano'));
    const isBass = layer === 'walking'
      ? true
      : (pr.type === 'harmony' || layer === 'chorus')
        ? (vInst === 'bajo' || vInst === 'bajo-5')
        : (!isPiano && pr.instruments.includes('bajo'));

    const nodes = [];
    if (isStaffVisible) {
      const chips = [
        {
          label: 'Mano izq.',
          title: isPiano
            ? 'Digitación 1–5 de mano izquierda (clave de fa)'
            : 'Dedos 0–4, cuerdas (①–⑥) y posiciones romanas (I–XII)',
          active: this._vm.showLeftHand.value,
          onClick: () => { this._vm.toggleLeftHand(); this._renderViewBar(); }
        },
        {
          label: 'Mano der.',
          title: isPiano
            ? 'Digitación 1–5 de mano derecha (clave de sol)'
            : 'Dedos de pulsación (p, i, m, a) y rasgueos (↓ ↑)',
          active: this._vm.showRightHand.value,
          onClick: () => { this._vm.toggleRightHand(); this._renderViewBar(); }
        },
        {
          label: 'Acordes',
          title: isChordsDisabledByMode ? 'Cambiá a Mixto para mostrar acordes sobre el pentagrama' : 'Cifrado de acordes sobre la partitura',
          active: !isChordsDisabledByMode && this._vm.showChordsOnScore.value,
          onClick: () => {
            if (isChordsDisabledByMode) {
              this._vm.setViewMode('mixto');
              this._vm.showChordsOnScore.set(true);
            } else {
              this._vm.toggleChordsOnScore();
            }
            this._renderViewBar();
          }
        },
        {
          label: isBass ? 'Funciones' : 'Análisis',
          title: isBass ? 'Funciones armónicas de bajo (R, 3, 5, 7, Crom)' : 'Anotaciones de análisis en partitura',
          active: this._vm.showOtherAnnotations.value,
          onClick: () => { this._vm.toggleOtherAnnotations(); this._renderViewBar(); }
        }
      ];
      if (pr?.harmonicAnalysis?.length > 0 && layer === 'original') {
        chips.push({
          label: 'Grados',
          title: 'Mostrar u ocultar análisis armónico (grados romanos y cadencias)',
          active: this._vm.showHarmonicAnalysis.value,
          onClick: () => {
            this._vm.showHarmonicAnalysis.set(!this._vm.showHarmonicAnalysis.value);
            this._renderViewBar();
          }
        });
      }
      nodes.push(
        ...chips.map((c) =>
          el(
            'button',
            {
              type: 'button',
              className: 'm3-chip m3-chip--compact',
              ripple: true,
              title: c.title,
              'aria-pressed': String(Boolean(c.active)),
              onClick: c.onClick
            },
            [c.label]
          )
        )
      );
    }

    if (isDiagramsVisible) {
      const curLbl = this._appVm.settings.value.diagramLabelMode || 'fingers';
      const labelOpts = [
        { id: 'fingers', label: 'Dedos' },
        { id: 'functions', label: 'Funciones' },
        { id: 'notes', label: 'Notas' }
      ];
      nodes.push(
        el('div', { className: 'm3-segmented', role: 'group', 'aria-label': 'Etiquetas en diagramas' },
          labelOpts.map((opt) =>
            el(
              'button',
              {
                type: 'button',
                className: 'm3-segmented__btn',
                'aria-pressed': String(curLbl === opt.id),
                onClick: () => {
                  this._appVm.updateSettings({ diagramLabelMode: opt.id });
                  this._renderAnnotationsBar();
                }
              },
              [opt.label]
            )
          )
        )
      );
      if (!isPiano) {
        const lh = Boolean(this._appVm.settings.value.leftHanded);
        nodes.push(
          el(
            'button',
            {
              type: 'button',
              className: 'm3-chip m3-chip--compact',
              'aria-pressed': String(lh),
              title: 'Invertir horizontalmente las cuerdas para zurdos',
              onClick: () => {
                this._appVm.updateSettings({ leftHanded: !lh });
                this._renderAnnotationsBar();
              }
            },
            ['Zurdo']
          )
        );
      }
    }

    nodes.push(
      el(
        'button',
        {
          type: 'button',
          className: 'm3-btn m3-btn--compact m3-btn--text annotations-bar__guide',
          ripple: true,
          title: 'Explicación de dedos, cuerdas, trastes y símbolos',
          onClick: () => openNotationGuideModal()
        },
        [icon('help', 15), 'Guía']
      )
    );

    this._annotationsBar.append(...nodes);
  }

  /**
   * Barra superior única de contexto en Modo Atril:
   * Selector de Vista unificado + selector de Capa (cuando hay coro/walking) + botón Estudio + Capas + Pantalla completa.
   */
  _renderViewBar() {
    if (!this._viewBar) return;
    const pr = this._vm.practice.value;
    const mode = this._vm.viewMode.value;
    const isFull = this._vm.isAtrilFullscreen.value;
    const isHarmony = pr?.type === 'harmony';
    const hasHarmonySteps = (this._vm.harmonySteps.value || []).length > 0;
    const hasHarmony = isHarmony || hasHarmonySteps;
    const layer = this._vm.activeScoreLayer.value;

    this._viewBar.innerHTML = '';
    const modeChoices = isHarmony
      ? [
          { id: 'diagramas', label: 'Diagramas' },
          { id: 'pentagrama', label: 'Partitura' },
          { id: 'mixto', label: 'Mixto' },
          { id: 'cifrado', label: 'Cifrado' }
        ]
      : hasHarmonySteps
        ? [
            { id: 'pentagrama', label: 'Pentagrama' },
            { id: 'diagramas', label: 'Diagramas' },
            { id: 'mixto', label: 'Mixto' },
            { id: 'cifrado', label: 'Cifrado' }
          ]
        : [
            { id: 'pentagrama', label: NOTATION_VIEW_LABELS.pentagrama },
            { id: 'cifrado', label: NOTATION_VIEW_LABELS.cifrado },
            { id: 'mixto', label: NOTATION_VIEW_LABELS.mixto }
          ];

    const seg = el(
      'div',
      { className: 'm3-segmented player-mode-seg', role: 'group', 'aria-label': 'Vista de notación' },
      modeChoices.map((m) =>
        el(
          'button',
          {
            type: 'button',
            className: 'm3-segmented__btn',
            ripple: true,
            'aria-pressed': String(mode === m.id),
            onClick: () => {
              if (isHarmony && (m.id === 'pentagrama' || m.id === 'mixto') && layer === 'original') {
                this._vm.setScoreLayer('chorus', { preserveViewMode: true });
              }
              this._vm.setViewMode(m.id);
            }
          },
          [m.label]
        )
      )
    );

    // Selector compacto de capa de partitura cuando existe Walking Bass o Coro generado en prácticas con pentagrama
    const hasWalking = Boolean(this._vm.generatedWalkingAbc.value);
    const showLayerControl = hasHarmony && (hasWalking || (!isHarmony && layer !== 'original') || (isHarmony && (mode === 'pentagrama' || mode === 'mixto')));
    const layerChoices = isHarmony
      ? [
          { id: 'chorus', label: 'Coro' },
          ...(hasWalking ? [{ id: 'walking', label: 'Walking' }] : [])
        ]
      : [
          { id: 'original', label: 'Original' },
          { id: 'chorus', label: 'Coro' },
          ...(hasWalking ? [{ id: 'walking', label: 'Walking' }] : [])
        ];
    const layerControl =
      showLayerControl && layerChoices.length > 1
        ? el(
            'div',
            { className: 'm3-segmented player-layer-seg', role: 'group', 'aria-label': 'Capa de partitura activa' },
            layerChoices.map((lc) =>
              el(
                'button',
                {
                  type: 'button',
                  className: 'm3-segmented__btn',
                  ripple: true,
                  'aria-pressed': String((isHarmony && layer === 'original' ? 'chorus' : layer) === lc.id),
                  onClick: () => this._vm.setScoreLayer(lc.id)
                },
                [lc.label]
              )
            )
          )
        : null;

    // Modo voces para piezas polifónicas (solo cuando hay pentagrama visible)
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isStaffVisibleForBar = Boolean(
      pr &&
      (isHarmony ? mode === 'pentagrama' || mode === 'mixto' : mode !== 'cifrado' && mode !== 'diagramas') &&
      this._vm.renderableAbc.value
    );
    const isPianoPiece = Boolean(
      (isHarmony || layer === 'chorus')
        ? vInst === 'piano'
        : (pr?.instruments?.includes('piano') && (pr.instruments.length === 1 || pr.instruments[0] === 'piano'))
    );
    const voiceControl = isStaffVisibleForBar && this._vm.hasMultipleVoices.value && layer !== 'walking'
      ? el(
          'div',
          { className: 'm3-segmented player-voice-seg', role: 'group', 'aria-label': isPianoPiece ? 'Selección de manos' : 'Modo de voces' },
          (isPianoPiece
            ? [
                { id: 'both', label: 'Ambas' },
                { id: 'v1', label: 'Mano der.' },
                { id: 'v2', label: 'Mano izq.' }
              ]
            : [
                { id: 'both', label: 'Ambas' },
                { id: 'v1', label: 'Melodía' },
                { id: 'v2', label: 'Bajo' }
              ]
          ).map((v) =>
            el(
              'button',
              {
                type: 'button',
                className: 'm3-segmented__btn',
                ripple: true,
                'aria-pressed': String(this._vm.voiceMode.value === v.id),
                onClick: () => this._vm.setVoiceMode(v.id)
              },
              [v.label]
            )
          )
        )
      : null;

    // Botón consolidado "Estudio" (abre cajón único con Patrón, Feel, Digitación y Walking)
    const activeFeelMeta = COMPING_FEEL_MODES.find((f) => f.id === this._vm.compingFeel.value) || COMPING_FEEL_MODES[1];
    const activeInstShort = VOICING_INSTRUMENT_OPTIONS.find((o) => o.id === vInst)?.label?.split(' ')[0] || 'Guitarra';
    const studyToggleBtn = hasHarmony
      ? el(
          'button',
          {
            type: 'button',
            className: 'm3-chip m3-chip--compact',
            ripple: true,
            'aria-pressed': String(this._studyDrawerOpen),
            'aria-expanded': String(this._studyDrawerOpen),
            title: 'Configurar patrón rítmico, interpretación (Fijo/Orgánico/Vivo), digitación y walking bass',
            onClick: () => {
              this._studyDrawerOpen = !this._studyDrawerOpen;
              if (this._studyDrawerOpen) this._annotationsOpen = false;
              this._renderViewBar();
              this._renderStudyDrawer();
              this._renderAnnotationsBar();
            }
          },
          [icon('tune', 15), `Estudio · ${activeFeelMeta.label} · ${activeInstShort}`]
        )
      : null;

    const isStaffVisible = Boolean(
      pr &&
      (isHarmony ? mode === 'pentagrama' || mode === 'mixto' : mode !== 'cifrado' && mode !== 'diagramas') &&
      this._vm.renderableAbc.value
    );
    const isDiagramsVisible = Boolean(
      pr && ((isHarmony && mode !== 'cifrado' && mode !== 'pentagrama') || mode === 'diagramas' || (hasHarmonySteps && mode === 'mixto'))
    );
    const activeLayersCount =
      (isStaffVisible
        ? (this._vm.showLeftHand.value ? 1 : 0) +
          (this._vm.showRightHand.value ? 1 : 0) +
          (mode !== 'pentagrama' && this._vm.showChordsOnScore.value ? 1 : 0) +
          (this._vm.showOtherAnnotations.value ? 1 : 0) +
          (pr?.harmonicAnalysis?.length > 0 && this._vm.showHarmonicAnalysis.value ? 1 : 0)
        : 0) + (isDiagramsVisible ? 1 : 0);

    const layersToggleBtn = isStaffVisible || isDiagramsVisible
      ? el(
          'button',
          {
            type: 'button',
            className: 'm3-chip m3-chip--compact',
            ripple: true,
            'aria-pressed': String(this._annotationsOpen),
            'aria-expanded': String(this._annotationsOpen),
            title: 'Activar o desactivar referencias en partitura y etiquetas en diagramas',
            onClick: () => {
              this._annotationsOpen = !this._annotationsOpen;
              if (this._annotationsOpen) this._studyDrawerOpen = false;
              this._renderViewBar();
              this._renderStudyDrawer();
              this._renderAnnotationsBar();
            }
          },
          [icon('layers', 15), `Capas (${activeLayersCount})`]
        )
      : null;

    const quickRight = el('div', { className: 'stepper-inline player-view-bar__actions' }, [
      studyToggleBtn,
      layersToggleBtn,
      el(
        'button',
        {
          type: 'button',
          className: `m3-icon-btn ${isFull ? 'm3-icon-btn--active' : 'm3-icon-btn--tonal'}`,
          ripple: true,
          'aria-label': isFull ? 'Salir de modo atril' : 'Modo atril pantalla completa',
          title: isFull ? 'Salir de pantalla completa' : 'Modo atril (pantalla completa)',
          onClick: () => this._vm.toggleAtrilFullscreen()
        },
        [icon(isFull ? 'fullscreenExit' : 'fullscreen', 20)]
      )
    ]);

    this._viewBar.appendChild(seg);
    this._viewBar.appendChild(quickRight);
    if (layerControl) this._viewBar.appendChild(layerControl);
    if (voiceControl) this._viewBar.appendChild(voiceControl);
    this._viewBar.classList.toggle('player-view-bar--has-extra', Boolean(layerControl || voiceControl));
    this._renderStudyDrawer();
    this._renderLiveCompingBanner();
  }

  /**
   * Cajón único y consolidado de "Estudio" (plegado por defecto para despejar el atril):
   * reúne Patrón rítmico + flechas, Interpretación (Fijo/Orgánico/Vivo), Instrumento/Criterio de digitación
   * y Generador de Walking Bass con opciones de estilo y aproximación.
   */
  _renderStudyDrawer() {
    if (!this._studyDrawer) return;
    const pr = this._vm.practice.value;
    const hasHarmony = Boolean(pr && (pr.type === 'harmony' || this._vm.harmonySteps.value.length > 0));
    if (!hasHarmony || !this._studyDrawerOpen) {
      this._studyDrawer.style.display = 'none';
      this._studyDrawer.innerHTML = '';
      return;
    }

    this._studyDrawer.style.display = 'flex';
    this._studyDrawer.innerHTML = '';

    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const plan = this._vm.fingeringDesignPlan.value;
    const criteria = this._vm.getAvailableFingeringCriteria();
    const compingSpec = COMPING_PATTERNS[this._vm.compingPattern.value] || COMPING_PATTERNS['negras-abajo'];
    const activeFeel = this._vm.compingFeel.value;

    // 1) Acompañamiento (Patrón + Feel)
    const patSelect = el(
      'select',
      {
        className: 'm3-field__select',
        style: 'padding:6px 10px; min-height:40px; font-size:0.84rem',
        'aria-label': 'Patrón de ritmo',
        onChange: (e) => this._vm.setCompingPattern(e.target.value)
      },
      Object.values(COMPING_PATTERNS).map((pat) =>
        el('option', { value: pat.id, selected: pat.id === this._vm.compingPattern.value }, [pat.label])
      )
    );
    patSelect.value = this._vm.compingPattern.value;

    const feelSeg = el(
      'div',
      { className: 'm3-segmented', role: 'group', 'aria-label': 'Interpretación del acompañamiento' },
      COMPING_FEEL_MODES.map((fm) =>
        el(
          'button',
          {
            type: 'button',
            className: 'm3-segmented__btn',
            ripple: true,
            title: fm.description,
            'aria-pressed': String(activeFeel === fm.id),
            onClick: () => this._vm.setCompingFeel(fm.id)
          },
          [fm.label]
        )
      )
    );

    const compingSection = el('div', { className: 'study-drawer__section' }, [
      el('div', { className: 'study-drawer__heading' }, [
        el('strong', {}, ['Acompañamiento']),
        el('span', { className: 'comping-banner__arrows' }, [compingSpec.patternDisplay])
      ]),
      el('div', { className: 'study-drawer__row' }, [patSelect, feelSeg])
    ]);

    // 2) Digitación (Instrumento + Criterio + Comparar + Guardar diseño)
    const criterionSelect = el(
      'select',
      {
        className: 'm3-field__select fingering-design-select',
        'aria-label': 'Criterio de diseño de digitación',
        onChange: (e) => this._vm.setFingeringDesign(e.target.value)
      },
      criteria.map((c) => el('option', { value: c.id }, [c.label]))
    );
    criterionSelect.value = this._vm.fingeringDesignId.value;

    const fingeringSection = el('div', { className: 'study-drawer__section' }, [
      el('div', { className: 'study-drawer__heading' }, [
        el('strong', {}, ['Digitación de acordes']),
        plan ? el('span', { className: 'm3-body-sm' }, [plan.metrics.summaryLabel]) : null
      ]),
      el('div', { className: 'm3-chip-row', role: 'group', 'aria-label': 'Instrumento de digitación' },
        VOICING_INSTRUMENT_OPTIONS.map((opt) =>
          el(
            'button',
            {
              type: 'button',
              className: 'm3-chip m3-chip--compact',
              ripple: true,
              'aria-pressed': String(vInst === opt.id),
              onClick: () => this._vm.setVoicingInstrument(opt.id)
            },
            [opt.label]
          )
        )
      ),
      el('div', { className: 'study-drawer__row' }, [
        criterionSelect,
        el('button', { type: 'button', className: 'm3-btn m3-btn--compact m3-btn--tonal', ripple: true, onClick: () => this._openCompareDesignsModal() }, ['Comparar']),
        el('button', { type: 'button', className: 'm3-btn m3-btn--compact m3-btn--outlined', ripple: true, onClick: () => this._vm.saveFingeringDesignAsPractice() }, ['Guardar diseño'])
      ])
    ]);

    // 3) Walking Bass integrado y reproducible
    const walkVarSelect = el(
      'select',
      {
        className: 'm3-field__select',
        style: 'padding:6px 10px; min-height:40px; font-size:0.84rem',
        'aria-label': 'Estilo de walking bass',
        onChange: (e) => this._vm.walkingVariant.set(e.target.value)
      },
      [
        { id: 'clasico', label: 'Clásico (negras)' },
        { id: 'movimiento', label: 'Más movimiento' },
        { id: 'tresillos', label: 'Con tresillos swing' }
      ].map((o) => el('option', { value: o.id, selected: o.id === this._vm.walkingVariant.value }, [o.label]))
    );
    walkVarSelect.value = this._vm.walkingVariant.value;

    const walkAppSelect = el(
      'select',
      {
        className: 'm3-field__select',
        style: 'padding:6px 10px; min-height:40px; font-size:0.84rem',
        'aria-label': 'Aproximación de walking bass',
        onChange: (e) => this._vm.walkingApproach.set(e.target.value)
      },
      [
        { id: 'cromatica', label: 'Aprox. cromática' },
        { id: 'diatonica', label: 'Aprox. diatónica' }
      ].map((o) => el('option', { value: o.id, selected: o.id === this._vm.walkingApproach.value }, [o.label]))
    );
    walkAppSelect.value = this._vm.walkingApproach.value;

    const walkingSection = el('div', { className: 'study-drawer__section' }, [
      el('div', { className: 'study-drawer__heading' }, [
        el('strong', {}, ['Walking Bass reproducible']),
        el('span', { className: 'm3-body-sm' }, ['Suena sincronizado con cursor y acordes de piano'])
      ]),
      el('div', { className: 'study-drawer__row' }, [
        walkVarSelect,
        walkAppSelect,
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--compact m3-btn--filled',
            ripple: true,
            onClick: () => {
              this._vm.generateWalkingForCurrent({
                variant: walkVarSelect.value,
                approach: walkAppSelect.value,
                activate: true
              });
              this._studyDrawerOpen = false;
              this._renderViewBar();
              this._renderStudyDrawer();
            }
          },
          [icon('wand', 15), this._vm.generatedWalkingAbc.value ? 'Regenerar walking' : 'Generar walking']
        )
      ])
    ]);

    this._studyDrawer.append(compingSection, fingeringSection, walkingSection);
  }

  /**
   * Barra 2 unificada (Play-along y Acompañamiento en vivo), visible en TODAS las vistas (incluido Cifrado):
   * muestra estado en vivo / patrón, toggles rápidos Acordes/Bajo/Secciones y acciones sin duplicación.
   */
  _renderLiveCompingBanner() {
    if (!this._liveCompingEl) return;
    const pr = this._vm.practice.value;
    const hasHarmony = Boolean(pr && (pr.type === 'harmony' || this._vm.harmonySteps.value.length > 0));

    if (!hasHarmony) {
      this._liveCompingEl.style.display = 'none';
      this._liveCompingEl.innerHTML = '';
      return;
    }

    const liveEv = this._vm.liveCompingEvent.value;
    const isPlaying = this._vm.isPlaying.value;
    const notation = this._appVm.settings.value.chordNotation;
    const feel = this._vm.compingFeel.value;
    const layer = this._vm.activeScoreLayer.value;
    const isWalking = layer === 'walking';
    const isLocked = this._vm.lockChorusVariation.value;
    const compingSpec = COMPING_PATTERNS[this._vm.compingPattern.value] || COMPING_PATTERNS['negras-abajo'];
    const sections = this._vm.getFormSections();
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isBassContext = vInst === 'bajo' || vInst === 'bajo-5' || Boolean(pr?.instruments?.includes('bajo'));

    this._liveCompingEl.style.display = 'flex';
    this._liveCompingEl.classList.toggle('live-comping-bar--fixed-feel', !isWalking && feel === 'fijo');
    this._liveCompingEl.innerHTML = '';

    const statusNodes = [];
    if (isWalking) {
      this._liveCompingEl.classList.add('live-comping-bar--variation');
      statusNodes.push(
        el('span', { className: 'm3-badge m3-badge--primary' }, ['Walking Bass']),
        el('span', { className: 'm3-body-sm' }, [
          isPlaying ? 'Siguiendo la línea de walking con cursor y acordes…' : 'Listo para reproducir en tiempo real con acordes.'
        ])
      );
    } else if (liveEv && feel !== 'fijo') {
      const isVar = Boolean(liveEv.isVariation);
      this._liveCompingEl.classList.toggle('live-comping-bar--variation', isVar);
      statusNodes.push(
        el('span', { className: 'live-comping-bar__meta' }, [
          'Base ',
          el('strong', {}, [createChordSymbolElement(liveEv.baseSymbol || 'C', notation)])
        ]),
        el('span', { className: 'live-comping-bar__arrow', 'aria-hidden': 'true' }, ['→']),
        el('span', { className: 'live-comping-bar__chord' }, [
          createChordSymbolElement(liveEv.displaySymbol || liveEv.baseSymbol || 'C', notation)
        ]),
        el('span', { className: `m3-badge ${isVar ? 'm3-badge--primary' : ''}` }, [
          liveEv.techniqueLabel || 'Base'
        ]),
        isVar && liveEv.motionHint
          ? el('span', { className: 'm3-badge', title: 'Economía de movimiento respecto de la posición base' }, [
              liveEv.motionHint
            ])
          : null
      );
    } else {
      this._liveCompingEl.classList.remove('live-comping-bar--variation');
      statusNodes.push(
        el('span', { className: 'm3-badge' }, [compingSpec.label]),
        el('strong', { className: 'comping-banner__arrows', 'aria-label': `Patrón ${compingSpec.patternDisplay}` }, [
          compingSpec.patternDisplay
        ])
      );
    }

    // Controles rápidos de play-along + secciones (disponibles también en Cifrado y Partitura)
    const playAlongChips = [
      el(
        'button',
        {
          type: 'button',
          className: 'm3-chip m3-chip--compact',
          ripple: true,
          'aria-pressed': String(this._vm.chordsEnabled.value),
          title: 'Activar o silenciar los acordes de acompañamiento',
          onClick: () => this._vm.setChordsEnabled(!this._vm.chordsEnabled.value)
        },
        [this._vm.chordsEnabled.value ? 'Acordes' : 'Acordes off']
      ),
      el(
        'button',
        {
          type: 'button',
          className: 'm3-chip m3-chip--compact',
          ripple: true,
          'aria-pressed': String(this._vm.bassEnabled.value),
          title: isWalking
            ? 'Silenciá el walking para tocarlo vos sobre los acordes de acompañamiento'
            : 'Activar o silenciar el bajo base',
          onClick: () => this._vm.setBassEnabled(!this._vm.bassEnabled.value)
        },
        [isWalking ? (this._vm.bassEnabled.value ? 'Walking ON' : 'Walking silenciado') : (this._vm.bassEnabled.value ? 'Bajo' : 'Bajo off')]
      ),
      ...sections.map((sec) =>
        el(
          'button',
          {
            type: 'button',
            className: 'm3-chip m3-chip--compact',
            ripple: true,
            'aria-pressed': String(
              this._vm.loopEnabled.value &&
              this._vm.loopStartMeasure.value === sec.startMeasure &&
              this._vm.loopEndMeasure.value === sec.endMeasure
            ),
            title: `Repetir sección ${sec.label} (c. ${sec.startMeasure}–${sec.endMeasure})`,
            onClick: () => this._vm.loopSection(sec)
          },
          [`Sec. ${sec.label}`]
        )
      )
    ];

    const actionButtons = [];
    if (isWalking) {
      actionButtons.push(
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--compact m3-btn--tonal',
            ripple: true,
            onClick: () => this._vm.generateWalkingForCurrent({ activate: true })
          },
          [icon('wand', 15), 'Nueva línea']
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--compact m3-btn--outlined',
            ripple: true,
            onClick: () => this._vm.saveGeneratedWalkingAsPractice()
          },
          ['Guardar']
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--compact m3-btn--text',
            onClick: () => this._vm.setScoreLayer(pr.type === 'harmony' ? 'chorus' : 'original')
          },
          ['Salir walking']
        )
      );
    } else {
      if (isBassContext) {
        actionButtons.push(
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--tonal',
              ripple: true,
              title: 'Generar y reproducir un walking bass sobre esta progresión',
              onClick: () => this._vm.generateWalkingForCurrent({ activate: true })
            },
            [icon('wand', 15), 'Walking']
          )
        );
      }
      if (feel !== 'fijo') {
        if (!this._isDiagramStripVisible()) {
          const showLiveTray = this._vm.showLiveDiagramInStaff.value;
          actionButtons.push(
            el(
              'button',
              {
                type: 'button',
                className: 'm3-chip m3-chip--compact',
                ripple: true,
                'aria-pressed': String(showLiveTray),
                title: 'Mostrar u ocultar el diagrama de digitación en vivo (usar con precaución al leer pentagrama)',
                onClick: () => this._vm.toggleLiveDiagramInStaff()
              },
              [showLiveTray ? 'Digitación ON' : 'Digitación en vivo']
            )
          );
        }
        actionButtons.push(
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--tonal',
              ripple: true,
              title: 'Generar una nueva variación aleatoria del coro',
              onClick: () => this._vm.regenerateChorusPlan()
            },
            [icon('wand', 15), 'Nueva']
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'm3-chip m3-chip--compact',
              ripple: true,
              'aria-pressed': String(isLocked),
              title: isLocked
                ? 'Variación fijada en todas las vueltas'
                : 'Fijar esta variación para repetirla igual en bucle',
              onClick: () => this._vm.toggleLockChorusVariation()
            },
            [icon('lock', 14), isLocked ? 'Fijada' : 'Fijar']
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--outlined',
              ripple: true,
              title: 'Guardar esta variación en Mis prácticas',
              onClick: () => this._vm.saveChorusAsPractice()
            },
            ['Guardar']
          )
        );
      }
    }

    this._liveCompingEl.append(
      el('div', { className: 'live-comping-bar__status' }, statusNodes),
      el('div', { className: 'live-comping-bar__actions' }, [...playAlongChips, ...actionButtons])
    );
  }

  /**
   * Indica si la tira completa de diagramas (`_harmonyEl`) está actualmente visible en la vista elegida.
   * @returns {boolean} True en Diagramas o Mixto (o harmony por defecto).
   */
  _isDiagramStripVisible() {
    const pr = this._vm.practice.value;
    if (!pr) return false;
    const mode = this._vm.viewMode.value;
    const isHarmonyOnly = pr.type === 'harmony';
    const hasSteps = this._vm.harmonySteps.value.length > 0;
    return (
      (isHarmonyOnly && mode !== 'cifrado' && mode !== 'pentagrama') ||
      mode === 'diagramas' ||
      (hasSteps && mode === 'mixto')
    );
  }

  /**
   * Renderiza la bandeja compacta opcional de digitación en vivo cuando el alumno está en
   * Pentagrama o Cifrado y activó el apoyo «Digitación en vivo» en modos Orgánico / Vivo.
   * Incluye un recordatorio pedagógico para usar el diagrama con precaución y no depender de él al leer.
   */
  _renderLiveVoicingTray(force = false) {
    if (!this._liveDiagramTrayEl) return;
    const pr = this._vm.practice.value;
    const steps = this._vm.harmonySteps.value || [];
    const feel = this._vm.compingFeel.value;
    const isWalking = this._vm.activeScoreLayer.value === 'walking';
    const shouldShow =
      Boolean(pr && steps.length > 0) &&
      !isWalking &&
      feel !== 'fijo' &&
      !this._isDiagramStripVisible() &&
      this._vm.showLiveDiagramInStaff.value;

    if (!shouldShow) {
      this._liveDiagramTrayEl.style.display = 'none';
      this._liveDiagramTrayEl.innerHTML = '';
      this._lastLiveTraySig = '';
      return;
    }

    const liveEv = this._vm.liveCompingEvent.value;
    const activeIdx = this._vm.activeChordStepIndex.value;
    // Ignora eventos rezagados de otro paso cuando ya avanzó activeChordStepIndex
    const isStaleLiveEv = Boolean(
      liveEv &&
      activeIdx >= 0 &&
      Number.isInteger(liveEv.stepIndex) &&
      liveEv.stepIndex !== activeIdx
    );
    const effectiveLiveEv = isStaleLiveEv ? null : liveEv;
    const stepIdx = activeIdx >= 0
      ? activeIdx
      : (Number.isInteger(effectiveLiveEv?.stepIndex) ? effectiveLiveEv.stepIndex : 0);
    const step = steps[stepIdx] || steps[0];
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isPiano = vInst === 'piano';
    const tuning = isPiano ? null : getTuningForVoicingInstrument(vInst);
    const notation = this._appVm.settings.value.chordNotation;
    const labelMode = this._appVm.settings.value.diagramLabelMode || (this._vm.showFingerings.value ? 'fingers' : 'functions');
    const leftHanded = Boolean(this._appVm.settings.value.leftHanded);

    // Retención anti-parpadeo: si acaba de mostrarse una variación en este mismo paso (< 900 ms)
    // y llega un golpe base inmediato, mantiene visible la variación para que el ojo pueda leerla.
    const nowMs = Date.now();
    if (
      !force &&
      effectiveLiveEv &&
      !effectiveLiveEv.isVariation &&
      this._liveTrayVarStepIdx === stepIdx &&
      nowMs - this._liveTrayVarShownAt < 900
    ) {
      return;
    }

    const isVar = Boolean(effectiveLiveEv?.isVariation);
    if (isVar) {
      this._liveTrayVarShownAt = nowMs;
      this._liveTrayVarStepIdx = stepIdx;
    } else if (this._liveTrayVarStepIdx !== stepIdx || force) {
      this._liveTrayVarShownAt = 0;
      this._liveTrayVarStepIdx = -1;
    }

    let displayVoicing = effectiveLiveEv?.voicing || null;
    let motionHint = effectiveLiveEv?.motionHint || '';
    if (!displayVoicing && isVar && effectiveLiveEv?.displaySymbol) {
      const resolved = this._vm.resolveVariationVoicingInfo(effectiveLiveEv.displaySymbol, {
        stepIndex: stepIdx,
        variant: effectiveLiveEv.variant || (effectiveLiveEv.isAnticipation ? 'anticipation' : 'base')
      });
      displayVoicing = resolved?.voicing || null;
      motionHint = motionHint || resolved?.motionHint || '';
    }
    if (!displayVoicing) {
      displayVoicing = step?.voicing || null;
    }

    const displaySymbol = effectiveLiveEv?.displaySymbol || step?.chord || 'C';
    const baseSymbol = effectiveLiveEv?.baseSymbol || step?.chord || displaySymbol;
    const techniqueLabel = effectiveLiveEv?.techniqueLabel || 'Posición base';
    const voicingKey = displayVoicing?.id || (displayVoicing?.frets ? displayVoicing.frets.join(',') : 'none');
    const sig = `${vInst}|${notation}|${labelMode}|${leftHanded}|${displaySymbol}|${baseSymbol}|${isVar}|${techniqueLabel}|${motionHint}|${voicingKey}|${this._vm.viewMode.value}`;
    if (!force && sig === this._lastLiveTraySig) return;
    this._lastLiveTraySig = sig;

    this._liveDiagramTrayEl.style.display = 'flex';
    this._liveDiagramTrayEl.classList.toggle('live-voicing-tray--variation', isVar);
    this._liveDiagramTrayEl.innerHTML = '';

    const isStaffMode = this._vm.viewMode.value === 'pentagrama';
    const cautionText = isStaffMode
      ? 'Usalo con precaución: priorizá la lectura del pentagrama y el oído; consultá la digitación solo para confirmar posiciones económicas.'
      : 'Apoyo con economía de movimiento: tocá el diagrama para escucharlo o usá «Fijar» para estudiar el enlace despacio.';

    const playCurrentVoicing = () => {
      if (displayVoicing) {
        const midis = isPiano
          ? (typeof displayVoicing.getMidiNotes === 'function' ? displayVoicing.getMidiNotes() : displayVoicing.midis || [])
          : (typeof displayVoicing.getMidiNotes === 'function' ? displayVoicing.getMidiNotes(tuning) : []);
        if (midis.length > 0) {
          this._vm.playPreviewMidis(midis);
          return;
        }
      }
      if (liveEv?.midis?.length) this._vm.playPreviewMidis(liveEv.midis);
      else if (step) this._vm.playStepVoicing(step);
    };

    const diagramBox = el('div', { className: 'live-voicing-tray__diagram' }, [
      displayVoicing
        ? renderVoicingDiagram(displayVoicing, {
            tuning,
            notation,
            size: 'sm',
            labelMode,
            leftHanded,
            isPiano,
            showTitle: false,
            onPlay: playCurrentVoicing
          })
        : el('span', { className: 'm3-label' }, ['Sin diagrama'])
    ]);

    const infoBox = el('div', { className: 'live-voicing-tray__info' }, [
      el('div', { className: 'live-voicing-tray__head' }, [
        isVar
          ? el('span', { className: 'live-comping-bar__meta' }, [
              'Base ',
              el('strong', {}, [createChordSymbolElement(baseSymbol, notation)]),
              ' →'
            ])
          : null,
        el('strong', { className: 'live-comping-bar__chord' }, [createChordSymbolElement(displaySymbol, notation)]),
        el('span', { className: `m3-badge ${isVar ? 'm3-badge--primary' : ''}` }, [techniqueLabel]),
        motionHint
          ? el('span', { className: 'm3-badge', title: 'Movimiento sugerido desde la posición base' }, [motionHint])
          : null
      ]),
      el('p', { className: 'live-voicing-tray__caution' }, [
        el('strong', {}, ['Precaución: ']),
        cautionText
      ])
    ]);

    const closeBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--compact m3-btn--text',
        title: 'Ocultar apoyo de digitación en vivo',
        onClick: () => this._vm.toggleLiveDiagramInStaff()
      },
      ['Ocultar']
    );

    this._liveDiagramTrayEl.append(diagramBox, infoBox, closeBtn);
  }

  /**
   * Actualiza in-place el diagrama de la tarjeta activa dentro de la vista Diagramas / Mixto
   * cuando suena un acorde agregado en Orgánico o Vivo, sin reconstruir toda la tira ni perder scroll.
   * - En anticipaciones (`→`): resalta directamente la tarjeta del paso siguiente (lectura hacia adelante).
   * - En adornos/colores del paso actual: aplica retención mínima anti-parpadeo (900 ms) para evitar
   *   el rebote Base → Variación → Base en pocos milisegundos.
   */
  _syncLiveVariationOnActiveCard() {
    if (!this._harmonyEl || this._harmonyEl.style.display === 'none') return;
    const feel = this._vm.compingFeel.value;
    const isWalking = this._vm.activeScoreLayer.value === 'walking';
    const steps = this._vm.harmonySteps.value || [];
    const liveEv = this._vm.liveCompingEvent.value;

    const clearAnticipating = () => {
      this._harmonyEl.querySelectorAll('.harmony-step-card--anticipating').forEach((c) => {
        c.classList.remove('harmony-step-card--anticipating');
      });
    };

    // Si se detuvo la reproducción, volvió a modo Fijo o está en Walking: restaura cualquier tarjeta en vivo
    if (!liveEv || feel === 'fijo' || isWalking) {
      clearAnticipating();
      if (this._liveCardOverrideStepIdx !== null) {
        const prevCard = this._harmonyEl.querySelector(`.harmony-step-card[data-step-index="${this._liveCardOverrideStepIdx}"]`);
        if (prevCard) this._restoreHarmonyCardToBase(prevCard, this._liveCardOverrideStepIdx);
        this._liveCardOverrideStepIdx = null;
        this._liveCardVarShownAt = 0;
        this._lastLiveCardSig = '';
      }
      return;
    }

    const activeIdx = this._vm.activeChordStepIndex.value;
    // Ignora cualquier golpe rezagado de un paso anterior una vez que activeChordStepIndex ya avanzó
    if (activeIdx >= 0 && Number.isInteger(liveEv.stepIndex) && liveEv.stepIndex !== activeIdx) {
      return;
    }
    const stepIdx = activeIdx >= 0
      ? activeIdx
      : (Number.isInteger(liveEv.stepIndex) ? liveEv.stepIndex : -1);
    if (stepIdx < 0 || !steps[stepIdx]) return;

    // Si cambió el paso, restaura de inmediato la tarjeta anterior (siempre avanzando hacia adelante)
    if (this._liveCardOverrideStepIdx !== null && this._liveCardOverrideStepIdx !== stepIdx) {
      const prevCard = this._harmonyEl.querySelector(`.harmony-step-card[data-step-index="${this._liveCardOverrideStepIdx}"]`);
      if (prevCard) this._restoreHarmonyCardToBase(prevCard, this._liveCardOverrideStepIdx);
      this._liveCardOverrideStepIdx = null;
      this._liveCardVarShownAt = 0;
      this._lastLiveCardSig = '';
    }

    const card = this._harmonyEl.querySelector(`.harmony-step-card[data-step-index="${stepIdx}"]`);
    if (!card) return;

    // Anticipación (→): en lugar de sobreescribir la tarjeta vieja con el acorde siguiente
    // (lo que provocaba "va atrás y vuelve" al pasar de compás), ilumina la tarjeta SIGUIENTE que ya lo muestra.
    if (liveEv.isAnticipation && steps.length > 1) {
      clearAnticipating();
      const nextIdx = (stepIdx + 1) % steps.length;
      const nextCard = this._harmonyEl.querySelector(`.harmony-step-card[data-step-index="${nextIdx}"]`);
      if (nextCard) nextCard.classList.add('harmony-step-card--anticipating');
      card.querySelectorAll('.harmony-var-chip').forEach((chip) => {
        const match = chip.dataset.varAnt === 'true' && chip.dataset.varSymbol === liveEv.displaySymbol;
        chip.classList.toggle('harmony-var-chip--live', match);
      });
      return;
    }

    clearAnticipating();

    const nowMs = Date.now();
    if (!liveEv.isVariation) {
      // Retención mínima anti-parpadeo: evita volver bruscamente a base 180 ms después de mostrar un adorno
      if (this._liveCardOverrideStepIdx === stepIdx) {
        if (nowMs - this._liveCardVarShownAt < 900) return;
        this._restoreHarmonyCardToBase(card, stepIdx);
        this._liveCardOverrideStepIdx = null;
        this._liveCardVarShownAt = 0;
        this._lastLiveCardSig = '';
      }
      return;
    }

    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isPiano = vInst === 'piano';
    const tuning = isPiano ? null : getTuningForVoicingInstrument(vInst);
    const notation = this._appVm.settings.value.chordNotation;
    const labelMode = this._appVm.settings.value.diagramLabelMode || (this._vm.showFingerings.value ? 'fingers' : 'functions');
    const leftHanded = Boolean(this._appVm.settings.value.leftHanded);

    let liveVoicing = liveEv.voicing || null;
    let motionHint = liveEv.motionHint || '';
    if (!liveVoicing && liveEv.displaySymbol) {
      const info = this._vm.resolveVariationVoicingInfo(liveEv.displaySymbol, {
        stepIndex: stepIdx,
        variant: liveEv.variant || 'base'
      });
      liveVoicing = info?.voicing || null;
      motionHint = motionHint || info?.motionHint || '';
    }
    if (!liveVoicing) return;

    const voicingKey = liveVoicing.id || (liveVoicing.frets ? liveVoicing.frets.join(',') : 'v');
    const sig = `${stepIdx}|${liveEv.displaySymbol}|${liveEv.techniqueLabel}|${motionHint}|${voicingKey}`;
    this._liveCardVarShownAt = nowMs;
    if (sig === this._lastLiveCardSig) return;
    this._lastLiveCardSig = sig;
    this._liveCardOverrideStepIdx = stepIdx;

    card.classList.add('harmony-step-card--live-var');

    const titleEl = card.querySelector('.harmony-step-card__title');
    if (titleEl) {
      titleEl.replaceChildren(createChordSymbolElement(liveEv.displaySymbol, notation));
    }

    const diagHost = card.querySelector('.harmony-step-card__diagram');
    if (diagHost) {
      diagHost.replaceChildren(
        renderVoicingDiagram(liveVoicing, {
          tuning,
          notation,
          size: 'sm',
          labelMode,
          leftHanded,
          isPiano,
          showTitle: false,
          onPlay: () => {
            const midis = isPiano
              ? (typeof liveVoicing.getMidiNotes === 'function' ? liveVoicing.getMidiNotes() : liveEv.midis || [])
              : (typeof liveVoicing.getMidiNotes === 'function' ? liveVoicing.getMidiNotes(tuning) : liveEv.midis || []);
            if (midis.length > 0) this._vm.playPreviewMidis(midis);
          }
        })
      );
    }

    const motionEl = card.querySelector('.harmony-step-card__motion');
    if (motionEl) {
      motionEl.textContent = motionHint || liveEv.techniqueLabel || '';
      motionEl.title = [liveEv.techniqueLabel, motionHint].filter(Boolean).join(' · ');
    }

    // Resalta el chip correspondiente dentro de la tarjeta
    const chips = card.querySelectorAll('.harmony-var-chip');
    chips.forEach((chip) => {
      const match =
        chip.dataset.varSymbol === liveEv.displaySymbol &&
        (chip.dataset.varAnt === 'true') === Boolean(liveEv.isAnticipation);
      chip.classList.toggle('harmony-var-chip--live', match);
    });
  }

  /**
   * Restaura una tarjeta de diagrama a su acorde base (o previsualización manual si el usuario la dejó abierta).
   */
  _restoreHarmonyCardToBase(card, stepIdx) {
    const steps = this._vm.harmonySteps.value || [];
    const step = steps[stepIdx];
    if (!card || !step) return;

    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isPiano = vInst === 'piano';
    const tuning = isPiano ? null : getTuningForVoicingInstrument(vInst);
    const notation = this._appVm.settings.value.chordNotation;
    const labelMode = this._appVm.settings.value.diagramLabelMode || (this._vm.showFingerings.value ? 'fingers' : 'functions');
    const leftHanded = Boolean(this._appVm.settings.value.leftHanded);
    const activePreviewVar = this._previewedStepVar.get(stepIdx) || null;
    const displayVoicing = activePreviewVar?.voicing || step.voicing;
    const displayChord = activePreviewVar?.displaySymbol || step.chord;

    card.classList.remove('harmony-step-card--live-var');

    const titleEl = card.querySelector('.harmony-step-card__title');
    if (titleEl) {
      titleEl.replaceChildren(createChordSymbolElement(displayChord, notation));
    }

    const diagHost = card.querySelector('.harmony-step-card__diagram');
    if (diagHost && displayVoicing) {
      diagHost.replaceChildren(
        renderVoicingDiagram(displayVoicing, {
          tuning,
          notation,
          size: 'sm',
          labelMode,
          leftHanded,
          isPiano,
          showTitle: false,
          onPlay: () => {
            if (activePreviewVar?.midis?.length) this._vm.playPreviewMidis(activePreviewVar.midis);
            else this._vm.playStepVoicing(step);
          }
        })
      );
    }

    const motionEl = card.querySelector('.harmony-step-card__motion');
    if (motionEl) {
      motionEl.textContent = activePreviewVar
        ? [activePreviewVar.techniqueLabel, activePreviewVar.motionHint].filter(Boolean).join(' · ')
        : '';
    }

    card.querySelectorAll('.harmony-var-chip--live').forEach((chip) => chip.classList.remove('harmony-var-chip--live'));
  }

  /**
   * Renderiza la superficie activa de notación (`_scoreEl`, `_harmonyEl`, `_chartEl`)
   * usando el pipeline unificado `activeScoreLayer` ('original' | 'chorus' | 'walking').
   */
  _renderNotationSurface() {
    if (!this._scoreEl || !this._chartEl || !this._harmonyEl) return;
    const pr = this._vm.practice.value;
    if (!pr) return;

    const mode = this._vm.viewMode.value;
    const isHarmonyOnly = pr.type === 'harmony';
    const hasSteps = this._vm.harmonySteps.value.length > 0;
    const layer = this._vm.activeScoreLayer.value;
    const hasRenderableScore = Boolean(this._vm.renderableAbc.value);

    const showStaff =
      hasRenderableScore &&
      (isHarmonyOnly ? (mode === 'pentagrama' || mode === 'mixto') : (mode !== 'cifrado' && mode !== 'diagramas'));
    const showDiagrams =
      (isHarmonyOnly && mode !== 'cifrado' && mode !== 'pentagrama') ||
      mode === 'diagramas' ||
      (hasSteps && mode === 'mixto');
    const showChart = mode === 'cifrado';

    this._scoreEl.style.display = showStaff ? 'block' : 'none';
    this._harmonyEl.style.display = showDiagrams ? 'block' : 'none';
    this._chartEl.style.display = showChart ? 'block' : 'none';

    if (showStaff) {
      const width = this._scoreEl.clientWidth || this._container?.clientWidth || 340;
      this._lastScoreWidth = width;
      const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
      const isWalking = layer === 'walking';
      const isChorus = layer === 'chorus' || (isHarmonyOnly && layer === 'original');
      const isPiano = isWalking
        ? false
        : isChorus
          ? vInst === 'piano'
          : (pr.instruments.includes('piano') && (pr.instruments.length === 1 || pr.instruments[0] === 'piano'));
      const isBass = isWalking
        ? true
        : isChorus
          ? (vInst === 'bajo' || vInst === 'bajo-5')
          : (!isPiano && pr.instruments.includes('bajo'));

      const { visualObj } = this._abc.renderScore(this._scoreEl, this._vm.renderableAbc.value, {
        width,
        zoom: this._vm.zoom.value,
        isPiano
      });
      const timeline = this._abc.extractTimeline(visualObj, this._vm.activeAbcSource.value, {
        instrument: isWalking ? 'bajo' : isPiano ? 'piano' : (isChorus ? (isBass ? 'bajo' : 'guitarra') : (pr.instruments[0] || 'guitarra')),
        isBass,
        isPiano,
        timeSignature: pr.timeSignature
      });
      this._vm.registerVisualTimeline(timeline);
    }

    if (showDiagrams) {
      this._renderHarmonyDiagrams();
    }

    if (showChart) {
      this._renderChordChart();
    }
  }

  /**
   * Renderiza la tira de diagramas de acordes (horizontal en móvil, grilla completa en escritorio)
   * con rangos exactos de compases (`c. 1–4`), mapa de diapasón para bajo y previsualización real
   * de diagramas al tocar cualquier chip de variación (`A13`, `D/A`, `Ab7`…).
   * Preserva el desplazamiento horizontal/vertical y el foco del elemento interactuado para evitar
   * saltos bruscos al inicio al tocar un acorde o variación.
   * @param {{ focusSelector?: string }} [options={}] Selector opcional para restaurar foco sin scroll.
   */
  _renderHarmonyDiagrams(options = {}) {
    const plan = this._vm.fingeringDesignPlan.value;
    const steps = this._vm.harmonySteps.value;
    const notation = this._appVm.settings.value.chordNotation;
    const labelMode = this._appVm.settings.value.diagramLabelMode || (this._vm.showFingerings.value ? 'fingers' : 'functions');
    const leftHanded = Boolean(this._appVm.settings.value.leftHanded);
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isPiano = vInst === 'piano';
    const tuning = isPiano ? null : (plan?.tuning || getTuningForVoicingInstrument(vInst));
    const isBass = !isPiano && tuning.instrument === 'bass';
    const activeIdx = this._vm.activeChordStepIndex.value;

    const prevStrip = this._harmonyEl.querySelector('.harmony-strip');
    const prevStripScrollLeft = prevStrip ? prevStrip.scrollLeft : 0;
    const scrollParent = this._findVerticalScrollContainer(this._harmonyEl);
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : window.scrollY;

    if (steps.length === 0) {
      this._harmonyEl.replaceChildren(
        el('p', { className: 'm3-body-md' }, ['Esta práctica no tiene pasos de progresión armónica.'])
      );
      return;
    }

    const fragmentNodes = [];

    // 1) Leyenda de colores compacta + mapa del diapasón en Bajo (actualizado in-place durante Play)
    if (isBass) {
      const focusStep = steps[activeIdx >= 0 ? activeIdx : 0] || steps[0];
      const bassMapHost = el('div', { className: 'bass-fretboard-map-host' }, [
        createBassFretboardMapElement(focusStep.chord, {
          tuning,
          notation,
          labelMode: labelMode === 'notes' ? 'notes' : 'functions'
        })
      ]);
      fragmentNodes.push(bassMapHost);
    } else {
      fragmentNodes.push(createChordColorLegendElement());
    }

    // 2) Tira de diagramas con rango exacto de compases y previsualización real de variaciones
    const chorusPlan = this._vm.compingFeel.value !== 'fijo' ? this._vm.chorusPlan.value : null;
    const strip = el(
      'div',
      {
        className: `harmony-strip ${isPiano ? 'harmony-strip--piano' : ''}`.trim(),
        role: 'list',
        'aria-label': 'Progresión de acordes con diagramas'
      },
      steps.map((step, idx) => {
        const stepVars = chorusPlan?.stepVariations?.[idx] || [];
        const startM = Number(step.startMeasure) || 1;
        const barsNum = Number(step.bars) || 1;
        const endM = barsNum >= 1 ? startM + Math.ceil(barsNum) - 1 : startM;
        const barRangeLabel = barsNum < 1
          ? `c. ${startM} (½)`
          : endM > startM
            ? `c. ${startM}–${endM}`
            : `c. ${startM}`;

        const activePreviewVar = this._previewedStepVar.get(idx) || null;
        const displayVoicing = activePreviewVar?.voicing || step.voicing;
        const displayChord = activePreviewVar?.displaySymbol || step.chord;
        const previewMotionText = activePreviewVar
          ? [activePreviewVar.techniqueLabel, activePreviewVar.motionHint].filter(Boolean).join(' · ')
          : '';

        return el(
          'div',
          {
            className: `harmony-step-card ${idx === activeIdx ? 'harmony-step-card--active' : ''}`,
            dataset: { stepIndex: idx }
          },
          [
            el('div', { className: 'player-toolbar', style: 'margin-bottom:4px; width:100%' }, [
              el('div', { style: 'display:flex; align-items:center; gap:4px' }, [
                step.section ? el('span', { className: 'm3-badge m3-badge--primary', style: 'padding:1px 6px' }, [step.section]) : null,
                el('strong', { className: 'harmony-step-card__title' }, [createChordSymbolElement(displayChord, notation)]),
                activePreviewVar
                  ? el(
                      'button',
                      {
                        type: 'button',
                        className: 'm3-btn m3-btn--compact m3-btn--text',
                        style: 'min-height:22px; padding:0 4px; font-size:0.7rem',
                        title: 'Volver al diagrama base',
                        onClick: () => {
                          this._previewedStepVar.delete(idx);
                          this._renderHarmonyDiagrams({
                            focusSelector: `.harmony-step-card[data-step-index="${idx}"] .chord-diagram-box`
                          });
                        }
                      },
                      ['Base']
                    )
                  : null
              ]),
              el('span', { className: 'm3-label', title: `${barsNum} compás(es)` }, [barRangeLabel])
            ]),
            el('div', { className: 'harmony-step-card__diagram' }, [
              displayVoicing
                ? renderVoicingDiagram(displayVoicing, {
                    tuning,
                    notation,
                    size: 'sm',
                    labelMode,
                    leftHanded,
                    isPiano,
                    showTitle: false,
                    onPlay: () => {
                      if (activePreviewVar?.voicing) {
                        const vMidis = isPiano
                          ? (typeof activePreviewVar.voicing.getMidiNotes === 'function' ? activePreviewVar.voicing.getMidiNotes() : activePreviewVar.midis)
                          : (typeof activePreviewVar.voicing.getMidiNotes === 'function' ? activePreviewVar.voicing.getMidiNotes(tuning) : activePreviewVar.midis);
                        if (vMidis?.length) {
                          this._vm.playPreviewMidis(vMidis);
                          return;
                        }
                      }
                      if (activePreviewVar?.midis?.length) this._vm.playPreviewMidis(activePreviewVar.midis);
                      else this._vm.playStepVoicing(step);
                    }
                  })
                : el('button', {
                    type: 'button',
                    className: 'm3-btn m3-btn--compact m3-btn--tonal',
                    onClick: () => this._vm.playStepVoicing(step)
                  }, [createChordSymbolElement(step.chord, notation)])
            ]),
            el('div', { className: 'harmony-step-card__motion' }, [previewMotionText]),
            stepVars.length > 0
              ? el(
                  'div',
                  {
                    className: 'harmony-step-card__vars',
                    'aria-label': 'Variaciones activas en este paso'
                  },
                  stepVars.map((v) => {
                    const isPreviewed =
                      activePreviewVar?.displaySymbol === v.displaySymbol &&
                      Boolean(activePreviewVar?.isAnticipation) === Boolean(v.isAnticipation);
                    const measureTag = v.measure ? `c.${v.measure} ` : '';
                    const hintSuffix = v.motionHint ? ` · ${v.motionHint}` : '';
                    return el(
                      'button',
                      {
                        type: 'button',
                        className: `harmony-var-chip ${v.isAnticipation ? 'harmony-var-chip--ant' : ''} ${isPreviewed ? 'harmony-var-chip--active' : ''}`.trim(),
                        dataset: {
                          varSymbol: v.displaySymbol,
                          varAnt: String(Boolean(v.isAnticipation))
                        },
                        'aria-pressed': String(isPreviewed),
                        title: `${v.techniqueLabel}${hintSuffix}${v.measure ? ` (compás ${v.measure})` : ''} — Tocá para escuchar y ver su digitación económica`,
                        onClick: (e) => {
                          e.stopPropagation();
                          const resolvedInfo = v.voicing
                            ? { voicing: v.voicing, motionHint: v.motionHint || '' }
                            : this._vm.resolveVariationVoicingInfo(v.displaySymbol, {
                                stepIndex: idx,
                                variant: v.variant || (v.isAnticipation ? 'anticipation' : 'base')
                              });
                          const previewVoicing = resolvedInfo?.voicing || null;
                          const previewMidis = previewVoicing
                            ? (isPiano
                                ? (typeof previewVoicing.getMidiNotes === 'function' ? previewVoicing.getMidiNotes() : v.midis)
                                : (typeof previewVoicing.getMidiNotes === 'function' ? previewVoicing.getMidiNotes(tuning) : v.midis))
                            : v.midis;
                          this._vm.playPreviewMidis(previewMidis?.length ? previewMidis : v.midis);
                          if (isPreviewed) {
                            this._previewedStepVar.delete(idx);
                          } else {
                            this._previewedStepVar.set(idx, {
                              ...v,
                              voicing: previewVoicing,
                              motionHint: resolvedInfo?.motionHint || v.motionHint || '',
                              midis: previewMidis?.length ? previewMidis : v.midis
                            });
                          }
                          this._renderHarmonyDiagrams({
                            focusSelector: `.harmony-step-card[data-step-index="${idx}"] .harmony-var-chip[data-var-symbol="${CSS.escape ? CSS.escape(v.displaySymbol) : v.displaySymbol}"][data-var-ant="${String(Boolean(v.isAnticipation))}"]`
                          });
                        }
                      },
                      [
                        measureTag ? el('span', { className: 'harmony-var-chip__bar' }, [measureTag]) : null,
                        v.isAnticipation ? '→ ' : '',
                        createChordSymbolElement(v.displaySymbol, notation)
                      ]
                    );
                  })
                )
              : null,
            step.rationale
              ? el('span', { className: 'm3-label harmony-step-card__rationale', title: step.rationale }, [step.rationale])
              : null,
            step.candidates && step.candidates.length > 1
              ? el(
                  'button',
                  {
                    type: 'button',
                    className: 'm3-btn m3-btn--compact m3-btn--text',
                    style: 'width:100%; min-height:32px; padding:2px 6px; font-size:0.76rem',
                    title: `Elegir otra digitación para ${formatChordSymbol(step.chord, notation)}`,
                    onClick: () => this._openStepVoicingPickerModal(idx, step, tuning, notation)
                  },
                  [step.isManualOverride ? 'Forma manual · cambiar' : `Cambiar forma (${step.candidates.length})`]
                )
              : null
          ]
        );
      })
    );

    fragmentNodes.push(strip);
    this._harmonyEl.replaceChildren(...fragmentNodes);

    if (prevStripScrollLeft > 0) {
      strip.scrollLeft = prevStripScrollLeft;
    }
    if (scrollParent) {
      if (scrollParent.scrollTop !== prevScrollTop) scrollParent.scrollTop = prevScrollTop;
    } else if (typeof window.scrollTo === 'function' && window.scrollY !== prevScrollTop) {
      window.scrollTo({ top: prevScrollTop, behavior: 'auto' });
    }
    if (options.focusSelector) {
      const target = this._harmonyEl.querySelector(options.focusSelector);
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
    }
  }

  /**
   * Abre un modal comparativo con todos los diseños de digitación propuestos por el especialista
   * en teoría y técnica para la progresión actual y el instrumento elegido.
   */
  _openCompareDesignsModal() {
    const plans = this._vm.compareFingeringDesigns();
    if (!plans.length) return;
    const notation = this._appVm.settings.value.chordNotation;
    const activeId = this._vm.fingeringDesignId.value;
    const instLabel =
      VOICING_INSTRUMENT_OPTIONS.find((o) => o.id === normalizeVoicingInstrument(this._vm.voicingInstrument.value))?.label ||
      'Guitarra';

    let closeFn = null;
    const cards = plans.map((plan) => {
      const isActive = plan.criterion.id === activeId;
      const previewChips = plan.steps.slice(0, 6).map((st) =>
        el('span', { className: 'm3-badge' }, [
          `${formatChordSymbol(st.chord, notation)} · ${st.voicing ? st.voicing.getPositionLabel() : '—'}`
        ])
      );
      return el('div', { className: `m3-card ${isActive ? 'm3-card--elevated' : ''}`, style: 'display:flex; flex-direction:column; gap:8px' }, [
        el('div', { className: 'player-toolbar' }, [
          el('strong', {}, [plan.criterion.label]),
          el('span', { className: `m3-badge ${isActive ? 'm3-badge--success' : 'm3-badge--primary'}` }, [
            isActive ? 'Activo' : plan.metrics.summaryLabel
          ])
        ]),
        el('p', { className: 'm3-body-md' }, [plan.criterion.description]),
        el('p', { className: 'm3-label' }, [
          `Traste medio: ${plan.metrics.averageFret || 1} · Salto máx.: ${Math.round(plan.metrics.maxShiftFrets)} trastes · Enlace prom.: ${plan.metrics.avgVoiceLeadingSemitones} st · Notas comunes: ${plan.metrics.commonTonesTotal}`
        ]),
        el('div', { className: 'm3-chip-row' }, previewChips),
        el('div', { className: 'm3-chip-row', style: 'justify-content:flex-end' }, [
          el(
            'button',
            {
              type: 'button',
              className: `m3-btn m3-btn--compact ${isActive ? 'm3-btn--outlined' : 'm3-btn--filled'}`,
              ripple: true,
              onClick: () => {
                this._vm.setFingeringDesign(plan.criterion.id);
                closeFn?.();
              }
            },
            [isActive ? 'Diseño activo' : 'Aplicar este diseño']
          )
        ])
      ]);
    });

    const body = el('div', { style: 'display:flex; flex-direction:column; gap:10px; max-height:70dvh; overflow-y:auto' }, [
      el('p', { className: 'm3-body-md' }, [
        `Distintas soluciones técnicas y armónicas para digitar esta progresión en ${instLabel}. Elegí la que mejor se adapte a tu objetivo musical:`
      ]),
      ...cards
    ]);

    const dlg = openModalDialog({
      title: `Diseños de digitación — ${instLabel}`,
      body,
      actions: [{ label: 'Cerrar', variant: 'text' }]
    });
    closeFn = dlg.close;
  }

  /**
   * Abre un selector puntual para cambiar el voicing de un solo compás/paso dentro del diseño activo.
   * @param {number} stepIndex Índice del paso.
   * @param {object} step Paso enriquecido con candidatos.
   * @param {import('../models/Tuning.js').Tuning} tuning Afinación activa.
   * @param {'americano'|'latino'} notation Sistema de cifrado.
   */
  _openStepVoicingPickerModal(stepIndex, step, tuning, notation) {
    let closeFn = null;
    const grid = el(
      'div',
      { className: 'voicing-group-grid', style: 'max-height:65dvh; overflow-y:auto' },
      step.candidates.map((v) => {
        const isCurrent = step.voicing && v.id === step.voicing.id;
        const isPianoV = Boolean(v.isPianoVoicing);
        return el('div', { className: `m3-card ${isCurrent ? 'm3-card--elevated' : ''}`, style: 'display:flex; flex-direction:column; gap:6px; align-items:center' }, [
          el('span', { className: 'm3-label' }, [
            isPianoV ? v.getPositionLabel() : `${v.getPositionLabel()} · ${v.getUsedStringsLabel(tuning)}`
          ]),
          renderVoicingDiagram(v, {
            tuning,
            notation,
            size: 'sm',
            labelMode: this._appVm.settings.value.diagramLabelMode || (this._vm.showFingerings.value ? 'fingers' : 'functions'),
            leftHanded: Boolean(this._appVm.settings.value.leftHanded),
            isPiano: isPianoV,
            showTitle: false,
            onPlay: () => this._vm.playStepVoicing({ ...step, voicing: v })
          }),
          el(
            'button',
            {
              type: 'button',
              className: `m3-btn m3-btn--compact ${isCurrent ? 'm3-btn--outlined' : 'm3-btn--filled'}`,
              ripple: true,
              onClick: () => {
                this._vm.setStepVoicingOverride(stepIndex, v);
                closeFn?.();
              }
            },
            [isCurrent ? 'Seleccionada' : 'Usar esta forma']
          )
        ]);
      })
    );

    const dlg = openModalDialog({
      title: `Elegir forma para ${formatChordSymbol(step.chord, notation)} (paso ${stepIndex + 1})`,
      body: grid,
      actions: [{ label: 'Cerrar', variant: 'text' }]
    });
    closeFn = dlg.close;
  }

  /**
   * Resalta el diagrama del acorde que suena actualmente (y anticipa visualmente el siguiente)
   * acomodando la vista horizontal o vertical para ver el acorde actual y los próximos.
   * @param {number} stepIndex Índice del paso activo (-1 si detenido).
   */
  _highlightActiveHarmonyStep(stepIndex) {
    if (!this._harmonyEl) return;
    if (stepIndex < 0) {
      this._lastScrolledSystemKey = null;
    }
    // Restaura inmediatamente cualquier tarjeta anterior que estuviera mostrando una variación en vivo
    this._harmonyEl.querySelectorAll('.harmony-step-card--anticipating').forEach((c) => {
      c.classList.remove('harmony-step-card--anticipating');
    });
    if (this._liveCardOverrideStepIdx !== null && this._liveCardOverrideStepIdx !== stepIndex) {
      const prevCard = this._harmonyEl.querySelector(`.harmony-step-card[data-step-index="${this._liveCardOverrideStepIdx}"]`);
      if (prevCard) this._restoreHarmonyCardToBase(prevCard, this._liveCardOverrideStepIdx);
      this._liveCardOverrideStepIdx = null;
      this._liveCardVarShownAt = 0;
      this._lastLiveCardSig = '';
    }
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    if ((vInst === 'bajo' || vInst === 'bajo-5') && stepIndex >= 0) {
      // Actualiza únicamente el mapa del diapasón sin destruir ni re-renderizar todo _harmonyEl
      const host = this._harmonyEl.querySelector('.bass-fretboard-map-host');
      const steps = this._vm.harmonySteps.value || [];
      const focusStep = steps[stepIndex];
      if (host && focusStep) {
        host.replaceChildren(
          createBassFretboardMapElement(focusStep.chord, {
            tuning: getTuningForVoicingInstrument(vInst),
            notation: this._appVm.settings.value.chordNotation,
            labelMode: 'functions'
          })
        );
      }
    }
    const strip = this._harmonyEl.querySelector('.harmony-strip');
    const cards = this._harmonyEl.querySelectorAll('.harmony-step-card');
    const total = cards.length;
    const nextIdx = stepIndex >= 0 && total > 1 ? (stepIndex + 1) % total : -1;

    cards.forEach((card) => {
      const idx = Number(card.dataset.stepIndex);
      const match = idx === stepIndex;
      card.classList.toggle('harmony-step-card--active', match);
      card.classList.toggle('harmony-step-card--next', !match && idx === nextIdx);
      if (match) {
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const behavior = reduced ? 'auto' : 'smooth';
        // En tira horizontal (móvil), ubica el acorde actual cerca del borde izquierdo para ver los 2-3 que vienen
        if (strip && strip.scrollWidth > strip.clientWidth + 8) {
          const targetLeft = Math.max(0, card.offsetLeft - 12);
          strip.scrollTo({ left: targetLeft, behavior });
        }
        // En vertical (cuando NO hay pentagrama compitiendo en Mixto), deja espacio debajo para ver las filas siguientes
        const isMixedWithStaff = this._scoreEl && this._scoreEl.style.display !== 'none';
        if (!isMixedWithStaff) {
          this._scrollToFollowReading(card, { systemQuantizePx: 60 });
        }
      }
    });
  }

  /**
   * Construye la fila compacta de variaciones precalculadas para un compás dentro de la grilla de Cifrado.
   * @param {number} measureNumber Número de compás (1-based).
   * @param {'americano'|'latino'} notation Sistema de cifrado.
   * @returns {HTMLElement|null} Nodo DOM de secuencia enriquecida o null si no hay variaciones en este compás.
   */
  _createBarLiveSequenceEl(measureNumber, notation) {
    if (this._vm.compingFeel.value === 'fijo') return null;
    const plan = this._vm.chorusPlan.value;
    const summary = plan?.barsSummary?.[measureNumber];
    if (!summary || !Array.isArray(summary.sequence) || summary.sequence.length === 0) return null;
    const hasInteresting = summary.sequence.some((it) => it.isVariation || it.isAnticipation);
    if (!hasInteresting) return null;

    const nodes = [];
    summary.sequence.forEach((item, i) => {
      if (i > 0) {
        nodes.push(el('span', { className: 'chord-bar-cell__live-sep', 'aria-hidden': 'true' }, [item.isAnticipation ? '→' : '·']));
      }
      nodes.push(
        el(
          'span',
          {
            className: `chord-bar-cell__live-chip ${item.isVariation ? 'chord-bar-cell__live-chip--var' : ''} ${item.isAnticipation ? 'chord-bar-cell__live-chip--ant' : ''}`.trim(),
            title: item.techniqueLabel
          },
          [
            item.isAnticipation ? '(' : '',
            createChordSymbolElement(item.displaySymbol, notation),
            item.isAnticipation ? ')' : ''
          ]
        )
      );
    });
    return el('div', { className: 'chord-bar-cell__live-seq', 'aria-label': 'Secuencia del coro activo en este compás' }, nodes);
  }

  /**
   * Renderiza la grilla de compases de acordes en modo Cifrado de forma 100 % unificada
   * para prácticas `harmony`, `mixed` y `melody` usando `HarmonicChartService`.
   * Tocar cualquier compás reproduce el acorde y muestra su diagrama en un modal rápido.
   */
  _renderChordChart() {
    const ex = this._vm.exercise.value;
    const notation = this._appVm.settings.value.chordNotation;
    const activeM = this._vm.activeMeasure.value;
    const activeStepIdx = this._vm.activeChordStepIndex.value;
    const steps = this._vm.harmonySteps.value || [];
    this._chartEl.innerHTML = '';

    const bars = buildHarmonicChartBars({
      harmonySteps: steps,
      exerciseMeasures: ex?.measures || [],
      chorusPlan: this._vm.chorusPlan.value,
      compingFeel: this._vm.compingFeel.value
    });

    if (bars.length === 0) {
      this._chartEl.appendChild(el('p', { className: 'm3-body-md' }, ['Esta práctica no tiene compases detectables.']));
      return;
    }

    const hasAnyChord = bars.some((b) => b.slots.length > 0);
    if (!hasAnyChord) {
      this._chartEl.appendChild(
        el('p', { className: 'm3-body-md', style: 'margin-bottom:10px' }, [
          'Práctica de lectura pura sin cifrado explícito.'
        ])
      );
    }

    const gridChildren = [];
    let lastSection = null;
    let prevPrimaryChord = '';

    for (const barObj of bars) {
      if (barObj.section && barObj.section !== lastSection) {
        lastSection = barObj.section;
        gridChildren.push(
          el('div', { className: 'chord-chart-section-header', role: 'heading', 'aria-level': '3' }, [
            `Sección ${barObj.section}`
          ])
        );
      }

      const isSplit = barObj.slots.length > 1;
      const isActiveBar =
        barObj.measureNumber === activeM ||
        (activeStepIdx >= 0 && barObj.slots.some((s) => s.stepIndex === activeStepIdx));

      const chordNodes = [];
      if (barObj.slots.length === 0) {
        chordNodes.push(el('span', {}, ['%']));
      } else {
        barObj.slots.forEach((slot, sIdx) => {
          if (sIdx > 0) {
            chordNodes.push(el('span', { className: 'chord-bar-cell__sep', 'aria-hidden': 'true' }, ['|']));
          }
          const isRepeatSameStep =
            !isSplit &&
            slot.stepIndex >= 0 &&
            prevPrimaryChord === `${slot.stepIndex}:${slot.chord}` &&
            barObj.measureNumber > 1;
          chordNodes.push(
            isRepeatSameStep
              ? el('span', {}, ['%'])
              : createChordSymbolElement(slot.chord, notation)
          );
        });
      }
      prevPrimaryChord =
        !isSplit && barObj.slots[0] && barObj.slots[0].stepIndex >= 0
          ? `${barObj.slots[0].stepIndex}:${barObj.slots[0].chord}`
          : '';

      const liveSeqEl = this._createBarLiveSequenceEl(barObj.measureNumber, notation);
      const firstChord = barObj.slots[0]?.chord || null;
      const firstStepIdx = barObj.slots[0]?.stepIndex ?? -1;

      gridChildren.push(
        el(
          'div',
          {
            className: `chord-bar-cell ${firstChord ? 'chord-bar-cell--clickable' : ''} ${isSplit ? 'chord-bar-cell--split' : ''} ${liveSeqEl ? 'chord-bar-cell--enriched' : ''} ${isActiveBar ? 'chord-bar-cell--active' : ''}`.trim(),
            dataset: { measure: barObj.measureNumber },
            role: firstChord ? 'button' : undefined,
            tabindex: firstChord ? '0' : undefined,
            title: firstChord ? `Tocá para escuchar y ver el diagrama de ${formatChordSymbol(firstChord, notation)}` : undefined,
            onClick: firstChord ? () => this._openChartBarPreviewModal(barObj, firstStepIdx, notation) : undefined,
            onKeydown: firstChord
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this._openChartBarPreviewModal(barObj, firstStepIdx, notation);
                  }
                }
              : undefined
          },
          [
            el('span', { className: 'chord-bar-cell__num' }, [String(barObj.measureNumber)]),
            el('div', { className: 'chord-bar-cell__chords' }, chordNodes),
            liveSeqEl
          ]
        )
      );
    }

    this._chartEl.appendChild(el('div', { className: 'chord-chart-grid' }, gridChildren));
  }

  /**
   * Abre una previsualización rápida con sonido y diagrama del acorde tocado en la vista Cifrado.
   */
  _openChartBarPreviewModal(barObj, stepIdx, notation) {
    const steps = this._vm.harmonySteps.value || [];
    const vInst = normalizeVoicingInstrument(this._vm.voicingInstrument.value);
    const isPiano = vInst === 'piano';
    const tuning = isPiano ? null : getTuningForVoicingInstrument(vInst);
    const labelMode = this._appVm.settings.value.diagramLabelMode || 'fingers';
    const leftHanded = Boolean(this._appVm.settings.value.leftHanded);

    const uniqueChords = [...new Map((barObj.slots || []).map((s) => [s.chord, s])).values()];
    if (uniqueChords.length === 0) return;

    const firstStep = stepIdx >= 0 ? steps[stepIdx] : null;
    if (firstStep?.voicing) {
      this._vm.playStepVoicing(firstStep);
    } else {
      const v0 = this._vm.resolveVariationVoicing(uniqueChords[0].chord);
      if (v0) this._vm.playPreviewMidis(v0.getMidiNotes(tuning));
    }

    const cards = uniqueChords.map((slot) => {
      const stepObj = slot.stepIndex >= 0 ? steps[slot.stepIndex] : null;
      const voicing = stepObj?.voicing || this._vm.resolveVariationVoicing(slot.chord);
      return el('div', { className: 'm3-card', style: 'display:flex; flex-direction:column; align-items:center; gap:8px' }, [
        el('strong', {}, [createChordSymbolElement(slot.chord, notation)]),
        voicing
          ? renderVoicingDiagram(voicing, {
              tuning,
              notation,
              size: 'md',
              labelMode,
              leftHanded,
              isPiano,
              showTitle: false,
              onPlay: () => {
                if (stepObj?.voicing) this._vm.playStepVoicing(stepObj);
                else this._vm.playPreviewMidis(voicing.getMidiNotes(tuning));
              }
            })
          : el('span', { className: 'm3-body-sm' }, ['Sin diagrama disponible para este símbolo.'])
      ]);
    });

    openModalDialog({
      title: `Compás ${barObj.measureNumber} — ${uniqueChords.map((u) => formatChordSymbol(u.chord, notation)).join(' | ')}`,
      body: el('div', { style: 'display:flex; flex-direction:column; gap:10px' }, [createChordColorLegendElement(), ...cards]),
      actions: [{ label: 'Cerrar', variant: 'text' }]
    });
  }

  /**
   * Construye la barra de transporte fija inferior (siempre accesible sin desplazarse).
   */
  _buildTransportDock() {
    this._playFab = el(
      'button',
      {
        type: 'button',
        className: 'm3-fab m3-fab--primary m3-fab--round',
        ripple: true,
        'aria-label': 'Reproducir práctica',
        onClick: () => this._vm.togglePlay()
      },
      [icon('play', 24)]
    );

    const stopBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-icon-btn m3-icon-btn--tonal',
        ripple: true,
        'aria-label': 'Detener reproducción',
        onClick: () => this._vm.stop()
      },
      [icon('stop', 20)]
    );

    this._loopBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-icon-btn transport-dock__setup-only',
        ripple: true,
        'aria-label': 'Activar o desactivar bucle',
        title: 'Bucle',
        onClick: () => this._vm.setLoop({ enabled: !this._vm.loopEnabled.value })
      },
      [icon('loop', 20)]
    );

    this._metroBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-icon-btn transport-dock__setup-only',
        ripple: true,
        'aria-label': 'Activar o desactivar metrónomo',
        title: 'Metrónomo',
        onClick: () => this._vm.setMetronomeEnabled(!this._vm.metronomeEnabled.value)
      },
      [icon('metronome', 20)]
    );

    const repBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--compact m3-btn--tonal transport-dock__setup-only',
        ripple: true,
        'aria-label': 'Registrar vuelta completada',
        onClick: () => this._vm.logManualRepetition()
      },
      [icon('check', 16), 'Vuelta']
    );

    const tuneBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-icon-btn m3-icon-btn--tonal transport-dock__setup-only',
        ripple: true,
        'aria-label': 'Abrir mezcla y ajustes avanzados',
        title: 'Mezcla, bucle, transposición y vista',
        onClick: () => this._openSettingsSheet()
      },
      [icon('tune', 20)]
    );

    this._focusControlsBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--compact m3-btn--tonal transport-dock__focus-toggle',
        style: 'display:none',
        ripple: true,
        'aria-label': 'Mostrar u ocultar controles durante la reproducción',
        title: 'Mostrar controles sin pausar',
        onClick: () => this._vm.toggleFocusControlsRevealed()
      },
      [icon('tune', 15), 'Controles']
    );

    this._bpmReadout = el('span', { className: 'bpm-readout' }, [`${this._vm.bpm.value}`]);
    this._bpmSlider = el('input', {
      type: 'range',
      className: 'm3-slider m3-slider--slim transport-dock__setup-only',
      min: 40,
      max: 240,
      step: 1,
      'aria-label': 'Tempo en BPM',
      onInput: (e) => this._vm.setTempo(Number(e.target.value))
    });
    this._bpmSlider.value = String(this._vm.bpm.value);

    this._targetBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--compact m3-btn--text transport-dock__setup-only',
        ripple: true,
        'aria-label': 'Ir al tempo objetivo de la práctica',
        title: 'Ir al tempo objetivo',
        onClick: () => {
          const target = this._vm.practice.value?.tempo?.target;
          if (target) this._vm.setTempo(target);
        }
      },
      [icon('target', 16), 'Obj.']
    );

    const mainRow = el('div', { className: 'transport-dock__row' }, [
      el('div', { className: 'transport-dock__group' }, [this._playFab, stopBtn, this._loopBtn, this._metroBtn]),
      el('div', { className: 'transport-dock__group' }, [repBtn, tuneBtn, this._focusControlsBtn])
    ]);

    const bpmRow = el('div', { className: 'transport-dock__bpm-row' }, [
      el('button', { type: 'button', className: 'm3-icon-btn', ripple: true, 'aria-label': 'Bajar 5 BPM', title: 'Bajar 5 BPM', onClick: () => this._vm.stepTempo(-5) }, ['−']),
      this._bpmReadout,
      el('button', { type: 'button', className: 'm3-icon-btn', ripple: true, 'aria-label': 'Subir 5 BPM', title: 'Subir 5 BPM', onClick: () => this._vm.stepTempo(5) }, ['+']),
      this._bpmSlider,
      this._targetBtn
    ]);

    this._transportDock.innerHTML = '';
    this._transportDock.appendChild(mainRow);
    this._transportDock.appendChild(bpmRow);
  }

  /**
   * Sincroniza los estados visuales de la barra de transporte fija.
   */
  _syncTransportDom() {
    if (!this._playFab) return;
    const playing = this._vm.isPlaying.value;
    this._playFab.innerHTML = '';
    this._playFab.appendChild(icon(playing ? 'pause' : 'play', 24));
    this._playFab.setAttribute('aria-label', playing ? 'Pausar práctica' : 'Reproducir práctica');

    this._loopBtn.classList.toggle('m3-icon-btn--active', this._vm.loopEnabled.value);
    this._loopBtn.setAttribute('aria-pressed', String(this._vm.loopEnabled.value));

    this._metroBtn.classList.toggle('m3-icon-btn--active', this._vm.metronomeEnabled.value);
    this._metroBtn.setAttribute('aria-pressed', String(this._vm.metronomeEnabled.value));

    this._bpmReadout.textContent = `${this._vm.bpm.value} BPM`;
    this._bpmSlider.value = String(this._vm.bpm.value);
    const targetBpm = this._vm.practice.value?.tempo?.target;
    if (this._targetBtn && targetBpm) {
      this._targetBtn.setAttribute('aria-label', `Ir al tempo objetivo (${targetBpm} BPM)`);
      this._targetBtn.setAttribute('title', `Ir al tempo objetivo (${targetBpm} BPM)`);
    }

    if (this._focusControlsBtn) {
      const autoFocus = this._appVm.settings.value.autoFocusOnPlay ?? true;
      const showBtn = playing && autoFocus;
      this._focusControlsBtn.style.display = showBtn ? 'inline-flex' : 'none';
      if (showBtn) {
        const revealed = this._vm.focusControlsRevealed.value;
        this._focusControlsBtn.replaceChildren(
          icon(revealed ? 'fullscreen' : 'tune', 15),
          revealed ? 'Atril' : 'Controles'
        );
        this._focusControlsBtn.title = revealed
          ? 'Volver al modo ejecución despejado'
          : 'Mostrar todos los controles sin pausar';
      }
    }
  }

  /**
   * Muestra un diálogo con todos los detalles, derechos, forma y referencia bibliográfica de la práctica.
   * @param {import('../models/Practice.js').Practice} pr Práctica actual.
   * @param {'americano'|'latino'} notation Sistema de cifrado.
   */
  _openPracticeDetailsModal(pr, notation) {
    const prog = this._appVm.progress.value;
    const isVerified = prog.isPracticeVerified(pr);
    const content = el('div', { style: 'display:flex; flex-direction:column; gap:8px' }, [
      el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Tipo: ']), PRACTICE_TYPE_LABELS[pr.type] || pr.type]),
      el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Nivel y tonalidad: ']), `Nivel ${pr.level} · ${formatKeyName(pr.key, notation)} · ${pr.timeSignature}`]),
      pr.form ? el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Forma: ']), pr.form]) : null,
      pr.style ? el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Estilo: ']), STYLE_LABELS[pr.style] || pr.style]) : null,
      pr.rights ? el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Derechos: ']), RIGHTS_LABELS[pr.rights] || pr.rights]) : null,
      pr.isRepertoire ? el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Estado de transcripción: ']), isVerified ? 'Verificada' : 'A verificar']) : null,
      pr.sourceRef ? el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Referencia: ']), pr.sourceRef]) : null,
      pr.auditCue ? el('div', { className: 'm3-body-md' }, [el('strong', {}, ['Prueba auditiva: ']), pr.auditCue]) : null,
      pr.notes ? el('p', { className: 'm3-body-md' }, [pr.notes]) : null
    ]);
    openModalDialog({
      title: pr.title,
      content,
      actions: [{ label: 'Cerrar', variant: 'tonal' }]
    });
  }

  /**
   * Abre el Bottom Sheet (vertical) / Side Sheet (apaisado y escritorio) con 4 pestañas:
   * Mezcla, Bucle, Timbre y Vista.
   */
  _openSettingsSheet() {
    this._closeSheet();

    const tabsBar = el('div', { className: 'm3-sheet__tabs', role: 'tablist' });
    const panelHost = el('div', { style: 'display:flex; flex-direction:column; gap:14px' });

    const renderTab = (tabId) => {
      this._vm.activeSheetTab.set(tabId);
      tabsBar.innerHTML = '';
      for (const tab of SHEET_TABS) {
        tabsBar.appendChild(
          el(
            'button',
            {
              type: 'button',
              role: 'tab',
              className: 'm3-sheet__tab',
              'aria-selected': String(tab.id === tabId),
              onClick: () => renderTab(tab.id)
            },
            [tab.label]
          )
        );
      }

      panelHost.innerHTML = '';
      if (tabId === 'mezcla') {
        const prActive = this._vm.practice.value;
        const isPianoPractice = Boolean(prActive?.instruments?.includes('piano') && (prActive.instruments.length === 1 || prActive.instruments[0] === 'piano'));
        const chordsToggle = createSwitchRow({
          id: 'sheet-chords-toggle',
          label: isPianoPractice ? 'Acompañamiento de acordes' : 'Acompañamiento de acordes (guitarra)',
          checked: this._vm.chordsEnabled.value,
          onChange: (v) => this._vm.setChordsEnabled(v)
        });
        const bassToggle = createSwitchRow({
          id: 'sheet-bass-toggle',
          label: 'Pista de bajo (play-along)',
          checked: this._vm.bassEnabled.value,
          onChange: (v) => this._vm.setBassEnabled(v)
        });
        const metroToggle = createSwitchRow({
          id: 'sheet-metro-toggle',
          label: 'Clic del metrónomo',
          checked: this._vm.metronomeEnabled.value,
          onChange: (v) => this._vm.setMetronomeEnabled(v)
        });
        const melodySlider = createSliderGroup({
          id: 'sheet-vol-melody',
          label: 'Melodía / Voz principal',
          min: 0, max: 100,
          value: Math.round(this._vm.melodyVolume.value * 100),
          formatValue: (v) => `${v}%`,
          onInput: (v) => this._vm.setVolumes({ melody: v / 100 })
        });
        const chordsSlider = createSliderGroup({
          id: 'sheet-vol-chords',
          label: 'Acordes',
          min: 0, max: 100,
          value: Math.round(this._vm.chordsVolume.value * 100),
          formatValue: (v) => `${v}%`,
          onInput: (v) => this._vm.setVolumes({ chords: v / 100 })
        });
        const bassSlider = createSliderGroup({
          id: 'sheet-vol-bass',
          label: 'Bajo',
          min: 0, max: 100,
          value: Math.round(this._vm.bassVolume.value * 100),
          formatValue: (v) => `${v}%`,
          onInput: (v) => this._vm.setVolumes({ bass: v / 100 })
        });
        const metroSlider = createSliderGroup({
          id: 'sheet-vol-metro',
          label: 'Volumen del clic',
          min: 0, max: 100,
          value: Math.round(this._vm.metronomeVolume.value * 100),
          formatValue: (v) => `${v}%`,
          onInput: (v) => this._vm.setVolumes({ metronome: v / 100 })
        });
        const resetBtn = el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--outlined',
            ripple: true,
            onClick: async () => {
              await this._vm.resetPracticeMix();
              renderTab('mezcla');
            }
          },
          ['Restablecer mezcla (100 % voz principal)']
        );
        const currentFeel = this._vm.compingFeel.value;
        const feelSeg = el(
          'div',
          { className: 'm3-segmented m3-segmented--full', role: 'group', 'aria-label': 'Interpretación del acompañamiento' },
          COMPING_FEEL_MODES.map((fm) =>
            el(
              'button',
              {
                type: 'button',
                className: 'm3-segmented__btn',
                ripple: true,
                title: fm.description,
                'aria-pressed': String(currentFeel === fm.id),
                onClick: () => {
                  this._vm.setCompingFeel(fm.id);
                  renderTab('mezcla');
                }
              },
              [fm.label]
            )
          )
        );
        const feelDesc = COMPING_FEEL_MODES.find((fm) => fm.id === currentFeel)?.description || '';

        panelHost.append(
          melodySlider.wrap,
          chordsToggle.row,
          chordsSlider.wrap,
          el('div', {}, [
            el('div', { className: 'm3-body-md', style: 'margin-bottom:6px' }, ['Interpretación del acompañamiento']),
            feelSeg,
            el('p', { className: 'm3-body-sm', style: 'margin:6px 0 0; color:var(--md-sys-color-on-surface-variant)' }, [feelDesc])
          ]),
          bassToggle.row,
          bassSlider.wrap,
          metroToggle.row,
          metroSlider.wrap,
          resetBtn
        );
      } else if (tabId === 'bucle') {
        const maxM = Math.max(1, this._vm.measureCount.value);
        const loopToggle = createSwitchRow({
          id: 'sheet-loop-toggle',
          label: 'Bucle por compases',
          checked: this._vm.loopEnabled.value,
          onChange: (v) => this._vm.setLoop({ enabled: v })
        });
        const startIn = el('input', {
          type: 'number', min: 1, max: maxM, value: this._vm.loopStartMeasure.value,
          className: 'm3-field__input', style: 'padding:8px 10px; min-height:44px; width:76px',
          'aria-label': 'Compás inicial',
          onChange: (e) => this._vm.setLoop({ start: Number(e.target.value) })
        });
        const endIn = el('input', {
          type: 'number', min: 1, max: maxM, value: this._vm.loopEndMeasure.value,
          className: 'm3-field__input', style: 'padding:8px 10px; min-height:44px; width:76px',
          'aria-label': 'Compás final',
          onChange: (e) => this._vm.setLoop({ end: Number(e.target.value) })
        });
        const countInSeg = el(
          'div',
          { className: 'm3-segmented m3-segmented--full', role: 'group', 'aria-label': 'Conteo previo' },
          [0, 1, 2].map((n) =>
            el(
              'button',
              {
                type: 'button',
                className: 'm3-segmented__btn',
                ripple: true,
                'aria-pressed': String(this._vm.countInMeasures.value === n),
                onClick: () => {
                  this._vm.setCountIn(n);
                  renderTab('bucle');
                }
              },
              [n === 0 ? 'Sin conteo' : `${n} ${n === 1 ? 'compás' : 'compases'}`]
            )
          )
        );
        const trainerToggle = createSwitchRow({
          id: 'sheet-trainer-toggle',
          label: 'Entrenador de velocidad',
          description: 'Sube el BPM cada 2 vueltas del bucle hasta el objetivo',
          checked: this._vm.speedTrainerEnabled.value,
          onChange: (v) => this._vm.setSpeedTrainer({ enabled: v })
        });

        panelHost.append(
          loopToggle.row,
          el('div', { className: 'stepper-inline' }, [
            el('span', { className: 'm3-body-md' }, ['Del compás']),
            startIn,
            el('span', { className: 'm3-body-md' }, ['al']),
            endIn,
            el('span', { className: 'm3-body-md' }, [`(de ${maxM})`])
          ]),
          el('div', {}, [
            el('div', { className: 'm3-body-md', style: 'margin-bottom:6px' }, ['Conteo previo']),
            countInSeg
          ]),
          trainerToggle.row
        );
      } else if (tabId === 'timbre') {
        const notation = this._appVm.settings.value.chordNotation;
        const semi = this._vm.transposeSemitones.value;
        const keyLabel = formatKeyName(this._vm.transposedKey.value, notation);
        const transLabel = el('strong', {}, [semi === 0 ? `${keyLabel} (Original)` : `${keyLabel} (${semi > 0 ? '+' : ''}${semi} st)`]);

        const synthSelect = el(
          'select',
          {
            className: 'm3-field__select',
            style: 'padding:10px 12px; min-height:48px',
            'aria-label': 'Instrumento de síntesis',
            onChange: (e) => this._vm.setSynthInstrument(e.target.value)
          },
          Object.entries(SYNTH_INSTRUMENT_LABELS).map(([val, lbl]) => el('option', { value: val }, [lbl]))
        );
        synthSelect.value = this._vm.synthInstrument.value;

        const currentReg = this._appVm.settings.value.listeningRegister || 'real';
        const regSeg = el(
          'div',
          { className: 'm3-segmented m3-segmented--full', role: 'group', 'aria-label': 'Registro de escucha' },
          [
            { value: 'real', label: 'Real' },
            { value: '+1oct', label: '+1 octava (celular)' }
          ].map((opt) =>
            el(
              'button',
              {
                type: 'button',
                className: 'm3-segmented__btn',
                ripple: true,
                'aria-pressed': String(currentReg === opt.value),
                onClick: () => {
                  this._vm.setListeningRegister(opt.value);
                  renderTab('timbre');
                }
              },
              [opt.label]
            )
          )
        );

        const syncSlider = createSliderGroup({
          id: 'sheet-av-offset-slider',
          label: 'Calibración visual vs. audio',
          min: -200,
          max: 250,
          step: 10,
          value: this._appVm.settings.value.audioVisualOffsetMs ?? 0,
          formatValue: (v) => (v === 0 ? '0 ms (Auto)' : `${v > 0 ? '+' : ''}${v} ms`),
          onInput: (v) => this._vm.setAudioVisualOffsetMs(v)
        });

        panelHost.append(
          el('div', {}, [
            el('div', { className: 'm3-body-md', style: 'margin-bottom:8px' }, ['Transposición (melodía + cifrado)']),
            el('div', { className: 'stepper-inline' }, [
              el('button', { type: 'button', className: 'm3-icon-btn m3-icon-btn--tonal', ripple: true, onClick: () => { this._vm.transpose(this._vm.transposeSemitones.value - 1); renderTab('timbre'); } }, ['−½']),
              transLabel,
              el('button', { type: 'button', className: 'm3-icon-btn m3-icon-btn--tonal', ripple: true, onClick: () => { this._vm.transpose(this._vm.transposeSemitones.value + 1); renderTab('timbre'); } }, ['+½']),
              el('button', { type: 'button', className: 'm3-btn m3-btn--compact m3-btn--text', ripple: true, onClick: () => { this._vm.resetTranspose(); renderTab('timbre'); } }, ['Original'])
            ])
          ]),
          el('div', {}, [
            el('label', { className: 'm3-body-md', style: 'display:block; margin-bottom:6px' }, ['Timbre del sintetizador (offline)']),
            synthSelect
          ]),
          el('div', {}, [
            el('div', { className: 'm3-body-md', style: 'margin-bottom:6px' }, ['Registro de escucha']),
            regSeg
          ]),
          el('div', {}, [
            syncSlider.wrap,
            el('div', { className: 'm3-body-sm', style: 'color:var(--md-sys-color-on-surface-variant); margin-top:4px' }, [
              'Compensación automática activa. Ajustá (+) si el brillo se adelanta con Bluetooth.'
            ])
          ])
        );
      } else {
        const pr = this._vm.practice.value;
        const isPiano = Boolean(pr?.instruments?.includes('piano') && (pr.instruments.length === 1 || pr.instruments[0] === 'piano'));
        const isBass = !isPiano && pr?.instruments?.includes('bajo');
        const lhSwitch = createSwitchRow({
          id: 'sheet-lh-toggle',
          label: 'Mano izquierda',
          description: isPiano
            ? 'Digitación 1–5 en pentagrama inferior (clave de fa)'
            : 'Dedos 0–4, cuerdas (①–⑥) y posiciones romanas (I–XII)',
          checked: this._vm.showLeftHand.value,
          onChange: () => this._vm.toggleLeftHand()
        });
        const rhSwitch = createSwitchRow({
          id: 'sheet-rh-toggle',
          label: 'Mano derecha',
          description: isPiano
            ? 'Digitación 1–5 en pentagrama superior (clave de sol)'
            : 'Dedos p, i, m, a y direcciones de rasgueo (↓ ↑)',
          checked: this._vm.showRightHand.value,
          onChange: () => this._vm.toggleRightHand()
        });
        const chordsScoreSwitch = createSwitchRow({
          id: 'sheet-chords-score-toggle',
          label: 'Acordes sobre la partitura',
          description: 'Cifrado armónico encima del pentagrama (modo Mixto)',
          checked: this._vm.showChordsOnScore.value,
          onChange: () => this._vm.toggleChordsOnScore()
        });
        const otherAnnSwitch = createSwitchRow({
          id: 'sheet-other-ann-toggle',
          label: 'Otras anotaciones y análisis',
          description: 'Grados romanos y marcas textuales de estudio',
          checked: this._vm.showOtherAnnotations.value,
          onChange: () => this._vm.toggleOtherAnnotations()
        });
        const bassFnSwitch = isBass
          ? createSwitchRow({
              id: 'sheet-bassfn-toggle',
              label: 'Funciones armónicas de bajo (R, 3, 5, 7)',
              description: 'Análisis de walking bass debajo del pentagrama',
              checked: this._vm.showBassFunctions.value,
              onChange: () => this._vm.toggleBassFunctions()
            })
          : null;
        const zoomSlider = createSliderGroup({
          id: 'sheet-zoom-slider',
          label: 'Tamaño de partitura (Zoom)',
          min: 75, max: 160, step: 5,
          value: Math.round(this._vm.zoom.value * 100),
          formatValue: (v) => `${v}%`,
          onInput: (v) => this._vm.setZoom(v / 100)
        });
        const autoFocusSwitch = createSwitchRow({
          id: 'sheet-autofocus-toggle',
          label: 'Modo atril automático al reproducir',
          description: 'Oculta barras y controles no esenciales al poner Play; al pausar vuelve todo',
          checked: this._appVm.settings.value.autoFocusOnPlay ?? true,
          onChange: (v) => this._vm.setAutoFocusOnPlay(v)
        });
        const guideBtn = el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--outlined',
            ripple: true,
            onClick: () => {
              this._closeSheet();
              openNotationGuideModal();
            }
          },
          [icon('help', 18), 'Abrir guía de referencias y símbolos']
        );
        panelHost.append(
          autoFocusSwitch.row,
          lhSwitch.row,
          rhSwitch.row,
          chordsScoreSwitch.row,
          otherAnnSwitch.row,
          bassFnSwitch ? bassFnSwitch.row : null,
          zoomSlider.wrap,
          guideBtn
        );
      }
    };

    const body = el('div', { style: 'display:flex; flex-direction:column; gap:12px' }, [tabsBar, panelHost]);
    renderTab(this._vm.activeSheetTab.value || 'mezcla');

    this._activeSheet = openSheetModal({
      title: 'Ajustes de práctica',
      body,
      sideOnWide: true,
      onClose: () => {
        this._activeSheet = null;
        this._vm.isSheetOpen.set(false);
      }
    });
    this._vm.isSheetOpen.set(true);
  }

  /**
   * Cierra el sheet modal si está abierto.
   */
  _closeSheet() {
    if (this._activeSheet) {
      this._activeSheet.close();
      this._activeSheet = null;
    }
  }

  /**
   * Muestra el conteo previo grande y visible (4 - 3 - 2 - 1) antes de comenzar.
   * @param {{ beat: number, countDown: number, totalBeats: number }|null} status Estado del conteo.
   */
  _renderCountIn(status) {
    if (!this._countInEl) return;
    if (!status) {
      this._countInEl.style.display = 'none';
      return;
    }
    this._countInEl.style.display = 'flex';
    this._countInEl.innerHTML = '';
    this._countInEl.appendChild(el('span', {}, ['Preparate…']));
    this._countInEl.appendChild(el('span', { className: 'count-in-overlay__num' }, [String(status.countDown ?? status.beat)]));
  }

  /**
   * Resalta simultáneamente en tiempo real los elementos SVG de todas las voces/notas
   * activas en el pulso actual y acomoda suavemente la vista para ver la línea actual y las siguientes.
   * @param {Array<object>} noteEvents Lista de eventos de nota activos en este pulso.
   */
  _highlightActiveNotes(noteEvents) {
    for (const node of this._highlightedSvgNodes) {
      node.classList?.remove('acordate-note-active');
    }
    this._highlightedSvgNodes = [];

    if (!Array.isArray(noteEvents) || noteEvents.length === 0) {
      this._lastScrolledSystemKey = null;
      this._lastScrolledMeasure = 0;
      return;
    }

    const seen = new Set();
    let anchor = null;

    for (const noteEvent of noteEvents) {
      if (!noteEvent || !Array.isArray(noteEvent.svgElements)) continue;
      for (const node of noteEvent.svgElements) {
        if (node && node.classList && !seen.has(node)) {
          seen.add(node);
          node.classList.add('acordate-note-active');
          this._highlightedSvgNodes.push(node);
          if (!anchor) anchor = node;
        }
      }
    }

    // Si el pentagrama está oculto (ej. modo Diagramas o Cifrado), nunca forzar scroll hacia la partitura.
    if (!this._scoreEl || this._scoreEl.style.display === 'none') return;

    // En modo Mixto (Partitura arriba + Diagramas abajo): si el alumno bajó a mirar las digitaciones,
    // respetar su foco y no volver a arrastrar la pantalla hacia la partitura en cada compás.
    if (this._harmonyEl && this._harmonyEl.style.display !== 'none') {
      const scoreRect = this._scoreEl.getBoundingClientRect();
      const harmRect = this._harmonyEl.getBoundingClientRect();
      const vh = window.innerHeight || 700;
      const userViewingDiagrams = scoreRect.bottom < 140 || (scoreRect.top < -40 && harmRect.top < vh * 0.58);
      if (userViewingDiagrams) return;
    }

    // Evita forzar layout reflow (getBoundingClientRect) en cada corchea/semicorchea:
    // solo evalúa el seguimiento vertical al cambiar de compás o al iniciar la reproducción.
    const primaryMeasure = noteEvents[0]?.measureIndex || 0;
    if (anchor && (primaryMeasure === 0 || primaryMeasure !== this._lastScrolledMeasure)) {
      this._lastScrolledMeasure = primaryMeasure;
      this._scrollToFollowReading(anchor, { systemQuantizePx: 44 });
    }
  }

  /**
   * Busca el ancestro con desplazamiento vertical activo (o null para usar window).
   * @param {Element} elNode Nodo de referencia dentro del reproductor.
   * @returns {HTMLElement|null} Contenedor scrollable vertical o null.
   */
  _findVerticalScrollContainer(elNode) {
    let cur = elNode?.parentElement || null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const style = window.getComputedStyle ? window.getComputedStyle(cur) : null;
      const oy = style ? style.overflowY : '';
      if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 12) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  /**
   * Acomoda la vista durante la reproducción ubicando la línea/compás actual en el tercio superior
   * libre (debajo de la barra superior y por encima del dock fijo de transporte), dejando ~75 %
   * del espacio visible debajo para leer con anticipación los compases que vienen.
   * Solo dispara scroll al cambiar de sistema o salir de la zona cómoda, evitando tirones.
   * @param {Element} targetEl Elemento activo (nota SVG, tarjeta de acorde o compás).
   * @param {{ force?: boolean, systemQuantizePx?: number }} [options={}] Opciones de encuadre.
   */
  _scrollToFollowReading(targetEl, { force = false, systemQuantizePx = 44 } = {}) {
    if (!targetEl || typeof targetEl.getBoundingClientRect !== 'function') return;

    const scrollParent = this._findVerticalScrollContainer(targetEl);
    if (!this._cachedTopBarEl || !this._cachedTopBarEl.isConnected) {
      this._cachedTopBarEl = document.querySelector('.m3-top-bar');
    }
    const topBar = this._cachedTopBarEl;
    const topBarRect = topBar ? topBar.getBoundingClientRect() : null;
    const dockRect = this._transportDock ? this._transportDock.getBoundingClientRect() : null;

    const viewportTop = scrollParent ? scrollParent.getBoundingClientRect().top : 0;
    const viewportBottom = scrollParent ? scrollParent.getBoundingClientRect().bottom : window.innerHeight;
    const topSafe = Math.max(viewportTop, topBarRect ? topBarRect.bottom : 0) + 16;
    const bottomSafe =
      Math.min(viewportBottom, dockRect && dockRect.top > topSafe + 120 ? dockRect.top : viewportBottom) - 20;
    const visibleHeight = Math.max(140, bottomSafe - topSafe);

    const rect = targetEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const currentScrollTop = scrollParent ? scrollParent.scrollTop : window.scrollY;
    const absoluteTop = rect.top + currentScrollTop;
    const systemKey = Math.round(absoluteTop / systemQuantizePx);

    // Tercio superior (~22 % desde topSafe): muestra claramente lo que suena y 1-3 sistemas siguientes debajo
    const idealTop = topSafe + Math.min(54, Math.max(16, visibleHeight * 0.22));
    const comfortLowerBound = topSafe + visibleHeight * 0.48;
    const isOutOfComfortBand = rect.top < topSafe || rect.bottom > comfortLowerBound;

    if (!force && systemKey === this._lastScrolledSystemKey && !isOutOfComfortBand) {
      return;
    }
    if (!force && !isOutOfComfortBand && Math.abs(rect.top - idealTop) < 34) {
      this._lastScrolledSystemKey = systemKey;
      return;
    }

    this._lastScrolledSystemKey = systemKey;
    const deltaY = rect.top - idealTop;
    const nextScrollTop = Math.max(0, currentScrollTop + deltaY);
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior = reduced ? 'auto' : 'smooth';

    if (scrollParent) {
      scrollParent.scrollTo({ top: nextScrollTop, behavior });
    } else if (typeof window.scrollTo === 'function') {
      window.scrollTo({ top: nextScrollTop, behavior });
    }
  }

  /**
   * Resalta el compás activo (y anticipa el siguiente) dentro de la grilla de Cifrado cuando está visible.
   * @param {number} measureIndex Número de compás (1-based).
   */
  _highlightActiveChartBar(measureIndex) {
    if (!this._chartEl || this._vm.viewMode.value !== 'cifrado') return;
    const cells = this._chartEl.querySelectorAll('.chord-bar-cell');
    cells.forEach((cell) => {
      const num = Number(cell.dataset.measure);
      const isMatch = num === measureIndex;
      cell.classList.toggle('chord-bar-cell--active', isMatch);
      cell.classList.toggle('chord-bar-cell--next', measureIndex > 0 && num === measureIndex + 1);
      if (isMatch) {
        this._scrollToFollowReading(cell, { systemQuantizePx: 54 });
      }
    });
  }
}
