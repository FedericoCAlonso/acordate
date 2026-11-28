import { CATEGORY_LABELS, INSTRUMENT_LABELS, PRACTICE_TYPE_LABELS, RIGHTS_LABELS, STYLE_LABELS, formatKeyName } from '../core/i18n.js';
import { DIFFICULTY_LABELS, getDifficultyLabel } from '../models/StudyGoal.js';
import { ABC_IMPORT_RIGHTS_NOTICE } from '../services/ImportExportService.js';
import {
  createFloatingField,
  el,
  icon,
  openConfirmDialog,
  openModalDialog,
  openSheetModal
} from './uiHelpers.js';

/** Instrumentos disponibles en el selector superior de Prácticas. */
const INSTRUMENT_TABS = [
  { value: 'guitarra-clasica', label: 'Clásica', fullLabel: 'Guitarra clásica' },
  { value: 'guitarra', label: 'Guitarra', fullLabel: 'Guitarra' },
  { value: 'bajo', label: 'Bajo', fullLabel: 'Bajo' },
  { value: 'piano', label: 'Piano', fullLabel: 'Piano' }
];

/**
 * Vista de la pantalla de Prácticas (#/practicas) organizada en 4 pestañas claras:
 * - Técnica (6 objetivos técnicos de fundamento sin candados, ordenados por dificultad)
 * - Caminos (objetivos musicales integradores por estilo pertinentes al instrumento)
 * - Repertorio (filtros compactos por estilo, dificultad y derechos)
 * - Mis prácticas (creación, importación .json/.abc y sesiones propias)
 * Al seleccionar cualquier práctica abre directamente el Modo Atril (#/practica/:id).
 */
export class PracticeListView {
  /**
   * Inicializa la vista con su ViewModel, el AppViewModel y el servicio de importar/exportar.
   * @param {import('../viewmodels/PracticeListViewModel.js').PracticeListViewModel} vm ViewModel de lista.
   * @param {import('../viewmodels/AppViewModel.js').AppViewModel} appVm ViewModel global.
   * @param {import('../services/ImportExportService.js').ImportExportService} [ioService] Servicio para importar sets.
   */
  constructor(vm, appVm, ioService = null) {
    /** ViewModel de la lista de prácticas. */
    this._vm = vm;
    /** ViewModel global. */
    this._appVm = appVm;
    /** Servicio de importación rápida de sets. */
    this._io = ioService;
    /** Suscripciones activas. */
    this._unsubs = [];
    /** Contenedor DOM. */
    this._container = null;
  }

  /**
   * Abre una pestaña específica desde el router hash (#/practicas/tecnica|caminos|repertorio|mias).
   * @param {string} tab Nombre de pestaña.
   */
  openSection(tab) {
    this._vm.setActiveSection(tab);
  }

  /**
   * Monta la vista de Prácticas dentro del contenedor.
   * @param {HTMLElement} container Elemento destino.
   */
  mount(container) {
    this.unmount();
    this._container = container;
    container.innerHTML = '';

    this._instBar = el('div', { className: 'practices-top-bar' });
    this._sectionTabs = el('div', { className: 'm3-tabs', role: 'tablist', 'aria-label': 'Secciones de prácticas' });
    this._searchRow = el('div', { className: 'm3-search-row' });
    this._bodyHost = el('div', { className: 'route-stack' });

    this._searchInput = el('input', {
      type: 'search',
      placeholder: 'Buscar práctica, estilo o tono…',
      'aria-label': 'Buscar prácticas',
      value: this._vm.searchQuery.value,
      onInput: (e) => this._vm.setSearchQuery(e.target.value)
    });

    this._filterBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--tonal',
        ripple: true,
        'aria-label': 'Abrir filtros avanzados',
        onClick: () => this._openFiltersSheet()
      },
      [icon('filter', 18), el('span', {}, ['Filtros'])]
    );

    const searchBar = el('div', { className: 'm3-search-bar' }, [
      icon('search', 20),
      this._searchInput
    ]);

    this._searchRow.append(searchBar, this._filterBtn);

    const stack = el('div', { className: 'route-stack practices-page' }, [
      this._instBar,
      this._sectionTabs,
      this._searchRow,
      this._bodyHost
    ]);

    container.append(stack);

    this._unsubs = [
      this._vm.instrumentFilter.subscribe(() => {
        this._renderInstrumentBar();
        this._renderSectionTabs();
        this._renderBody();
      }),
      this._vm.activeSection.subscribe(() => {
        this._renderSectionTabs();
        this._renderBody();
      }),
      this._vm.activeFilterCount.subscribe(() => this._syncFilterButton()),
      this._vm.isFiltering.subscribe(() => this._renderBody()),
      this._vm.filteredPractices.subscribe(() => {
        if (this._vm.isFiltering.value) this._renderBody();
      }),
      this._vm.technicalGoals.subscribe(() => this._renderBody()),
      this._vm.stylePaths.subscribe(() => {
        this._renderSectionTabs();
        this._renderBody();
      }),
      this._vm.selectedTechnicalGoalId.subscribe(() => this._renderBody()),
      this._vm.selectedStylePathId.subscribe(() => this._renderBody()),
      this._vm.goalDifficultyFilter.subscribe(() => this._renderBody()),
      this._vm.activeGoalRef.subscribe(() => this._renderBody()),
      this._vm.userPractices.subscribe(() => {
        this._renderSectionTabs();
        this._renderBody();
      }),
      this._vm.repertoirePractices.subscribe(() => {
        this._renderSectionTabs();
        this._renderBody();
      }),
      this._appVm.studySessions.subscribe(() => this._renderBody()),
      this._appVm.settings.subscribe(() => this._renderBody()),
      this._appVm.progress.subscribe(() => this._renderBody())
    ];

    this._renderInstrumentBar();
    this._renderSectionTabs();
    this._syncFilterButton();
    this._renderBody();
  }

  /** Libera todas las suscripciones al desmontar. */
  unmount() {
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
    this._container = null;
  }

  /** Renderiza el selector de instrumento y el botón integrado "+ Nueva". */
  _renderInstrumentBar() {
    if (!this._instBar) return;
    const active = this._vm.instrumentFilter.value;
    this._instBar.innerHTML = '';

    const seg = el(
      'div',
      { className: 'm3-segmented practices-inst-seg', role: 'group', 'aria-label': 'Seleccionar instrumento' },
      INSTRUMENT_TABS.map((inst) =>
        el(
          'button',
          {
            type: 'button',
            className: 'm3-segmented__btn',
            ripple: true,
            title: inst.fullLabel,
            'aria-pressed': String(active === inst.value),
            onClick: () => this._vm.setInstrument(inst.value)
          },
          [inst.label]
        )
      )
    );

    const newBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--compact m3-btn--filled',
        ripple: true,
        'aria-label': 'Crear nueva práctica',
        onClick: () => this._vm.createNewPractice()
      },
      [icon('plus', 18), 'Nueva']
    );

    this._instBar.append(seg, newBtn);
  }

  /** Renderiza las 4 pestañas principales de Prácticas: Técnica · Caminos · Repertorio · Mis prácticas. */
  _renderSectionTabs() {
    if (!this._sectionTabs) return;
    const active = this._vm.activeSection.value;
    const pathsCount = this._vm.stylePaths.value.length;
    const repCount = this._vm.repertoirePractices.value.length;
    const myCount = this._vm.userPractices.value.length;

    const tabs = [
      { id: 'tecnica', label: 'Técnica', count: null },
      { id: 'caminos', label: 'Caminos', count: pathsCount },
      { id: 'repertorio', label: 'Repertorio', count: repCount },
      { id: 'mias', label: 'Mis prácticas', count: myCount }
    ];

    this._sectionTabs.innerHTML = '';
    for (const t of tabs) {
      this._sectionTabs.appendChild(
        el(
          'button',
          {
            type: 'button',
            role: 'tab',
            className: 'm3-tabs__btn',
            ripple: true,
            'aria-pressed': String(active === t.id),
            'aria-selected': String(active === t.id),
            onClick: () => {
              this._vm.setActiveSection(t.id);
              this._appVm.navigate(`#/practicas/${t.id}`);
            }
          },
          [t.label, t.count !== null ? el('span', { className: 'm3-tabs__count' }, [String(t.count)]) : null]
        )
      );
    }
  }

  /** Actualiza la etiqueta del botón "Filtros" indicando cuántos filtros están activos. */
  _syncFilterButton() {
    if (!this._filterBtn) return;
    const count = this._vm.activeFilterCount.value;
    this._filterBtn.innerHTML = '';
    this._filterBtn.appendChild(icon('filter', 18));
    this._filterBtn.appendChild(el('span', {}, [count > 0 ? `Filtros (${count})` : 'Filtros']));
  }

  /** Renderiza una tira compacta de filtro por dificultad dentro de Técnica / Caminos. */
  _buildDifficultyFilterChips() {
    const activeDiff = this._vm.goalDifficultyFilter.value;
    const options = [
      { value: 'todos', label: 'Todas las dificultades' },
      ...[1, 2, 3, 4, 5].map((n) => ({ value: n, label: DIFFICULTY_LABELS[n] }))
    ];
    return el(
      'div',
      { className: 'm3-chip-row', role: 'group', 'aria-label': 'Filtrar por dificultad' },
      options.map((opt) =>
        el(
          'button',
          {
            type: 'button',
            className: 'm3-chip m3-chip--compact',
            ripple: true,
            'aria-pressed': String(activeDiff === opt.value),
            onClick: () => this._vm.setGoalDifficulty(opt.value)
          },
          [opt.label]
        )
      )
    );
  }

  /** Renderiza el cuerpo según si hay búsqueda/filtros globales activos o la pestaña seleccionada. */
  _renderBody() {
    if (!this._bodyHost) return;
    this._bodyHost.innerHTML = '';

    if (this._vm.isFiltering.value) {
      this._renderSearchResults();
      return;
    }

    const tab = this._vm.activeSection.value;
    if (tab === 'caminos') {
      this._bodyHost.appendChild(this._buildStylePathsSection());
    } else if (tab === 'repertorio') {
      this._bodyHost.appendChild(this._buildRepertoireSection());
    } else if (tab === 'mias') {
      this._bodyHost.appendChild(this._buildMyPracticesSection());
    } else {
      this._bodyHost.appendChild(this._buildTechnicalGoalsSection());
    }
  }

  /**
   * Pestaña 1 — Objetivos Técnicos (6 fundamentos adaptados al instrumento, sin candados).
   * @returns {HTMLElement} Sección de Técnica por objetivos.
   */
  _buildTechnicalGoalsSection() {
    const goals = this._vm.technicalGoals.value;
    const selected = this._vm.getSelectedTechnicalGoal();
    const activeRef = this._vm.activeGoalRef.value;

    const selectorGrid = el(
      'div',
      { className: 'goal-selector-grid', role: 'tablist', 'aria-label': 'Objetivos técnicos' },
      goals.map((g) => {
        const isCurrent = g.id === selected?.id;
        const isActiveFocus = activeRef?.kind === 'technical' && activeRef?.id === g.id;
        return el(
          'button',
          {
            type: 'button',
            role: 'tab',
            className: `goal-pill ${isCurrent ? 'goal-pill--active' : ''} ${g.completed ? 'goal-pill--done' : ''}`,
            ripple: true,
            'aria-selected': String(isCurrent),
            onClick: () => this._vm.selectTechnicalGoal(g.id)
          },
          [
            el('div', { className: 'goal-pill__top' }, [
              el('span', { className: 'goal-pill__icon' }, [icon(g.icon || 'target', 16)]),
              el('span', { className: 'goal-pill__count' }, [`${g.masteredCount}/${g.totalCount}`]),
              isActiveFocus ? el('span', { className: 'goal-pill__star', title: 'Objetivo activo' }, [icon('star', 14)]) : null
            ]),
            el('span', { className: 'goal-pill__title' }, [g.shortTitle])
          ]
        );
      })
    );

    if (!selected) {
      return el('div', { className: 'route-stack' }, [selectorGrid]);
    }

    const isGoalActive = activeRef?.kind === 'technical' && activeRef?.id === selected.id;
    const diffFilter = this._vm.goalDifficultyFilter.value;
    const visiblePractices = diffFilter === 'todos'
      ? selected.practices
      : selected.practices.filter((p) => p.level === Number(diffFilter));

    const headerCard = this._buildGoalSummaryStrip(selected, isGoalActive);
    const diffChips = this._buildDifficultyFilterChips();

    const listEl = visiblePractices.length > 0
      ? el('div', { className: 'practice-grid practice-grid--responsive' }, visiblePractices.map((pr) => this._buildCompactPracticeCard(pr)))
      : el('div', { className: 'empty-state' }, [
          el('div', { className: 'm3-title-md' }, ['Sin ejercicios en esa dificultad']),
          el('p', { className: 'm3-body-md' }, ['Probá seleccionando "Todas las dificultades" para ver el recorrido completo de este objetivo.'])
        ]);

    return el('div', { className: 'route-stack' }, [selectorGrid, headerCard, diffChips, listEl]);
  }

  /**
   * Pestaña 2 — Caminos de estilo (objetivos musicales integradores con etapas progresivas).
   * @returns {HTMLElement} Sección de Caminos.
   */
  _buildStylePathsSection() {
    const paths = this._vm.stylePaths.value;
    const selected = this._vm.getSelectedStylePath();
    const activeRef = this._vm.activeGoalRef.value;

    const selectorGrid = el(
      'div',
      { className: 'goal-selector-grid', role: 'tablist', 'aria-label': 'Caminos de estilo' },
      paths.map((p) => {
        const isCurrent = p.id === selected?.id;
        const isActiveFocus = activeRef?.kind === 'path' && activeRef?.id === p.id;
        return el(
          'button',
          {
            type: 'button',
            role: 'tab',
            className: `goal-pill ${isCurrent ? 'goal-pill--active' : ''} ${p.completed ? 'goal-pill--done' : ''}`,
            ripple: true,
            'aria-selected': String(isCurrent),
            onClick: () => this._vm.selectStylePath(p.id)
          },
          [
            el('div', { className: 'goal-pill__top' }, [
              el('span', { className: 'goal-pill__icon' }, [icon(p.icon || 'music', 16)]),
              el('span', { className: 'goal-pill__count' }, [`${p.masteredCount}/${p.totalCount}`]),
              isActiveFocus ? el('span', { className: 'goal-pill__star', title: 'Objetivo activo' }, [icon('star', 14)]) : null
            ]),
            el('span', { className: 'goal-pill__title' }, [p.shortTitle])
          ]
        );
      })
    );

    if (!selected) {
      return el('div', { className: 'route-stack' }, [selectorGrid]);
    }

    const isPathActive = activeRef?.kind === 'path' && activeRef?.id === selected.id;
    const diffFilter = this._vm.goalDifficultyFilter.value;
    const headerCard = this._buildGoalSummaryStrip(selected, isPathActive);
    const diffChips = this._buildDifficultyFilterChips();

    const stageBlocks = selected.stages
      .map((stage) => {
        const items = diffFilter === 'todos'
          ? stage.practices
          : stage.practices.filter((p) => p.level === Number(diffFilter));
        return { ...stage, practices: items };
      })
      .filter((st) => st.practices.length > 0)
      .map((stage) =>
        el('section', { className: 'area-block' }, [
          el('div', { className: 'area-block__header' }, [
            el('h3', { className: 'm3-title-md' }, [stage.title]),
            el('span', { className: 'm3-label' }, [`${stage.practices.length} práctica${stage.practices.length === 1 ? '' : 's'}`])
          ]),
          el(
            'div',
            { className: 'practice-grid practice-grid--responsive' },
            stage.practices.map((pr) => this._buildCompactPracticeCard(pr, { showRepertoireBadges: pr.isRepertoire }))
          )
        ])
      );

    const body = stageBlocks.length > 0
      ? stageBlocks
      : [
          el('div', { className: 'empty-state' }, [
            el('div', { className: 'm3-title-md' }, ['Sin prácticas en esa dificultad']),
            el('p', { className: 'm3-body-md' }, ['Probá seleccionando "Todas las dificultades" para ver todas las etapas de este camino.'])
          ])
        ];

    return el('div', { className: 'route-stack' }, [selectorGrid, headerCard, diffChips, ...body]);
  }

  /**
   * Construye la cabecera común de resumen y acciones para un Objetivo Técnico o Camino de Estilo.
   * @param {object} goal Objetivo técnico o camino enriquecido.
   * @param {boolean} isActive Indica si es el objetivo activo actual del instrumento.
   * @returns {HTMLElement} Tarjeta de cabecera.
   */
  _buildGoalSummaryStrip(goal, isActive) {
    const progressText = goal.totalCount > 0
      ? `${goal.masteredCount}/${goal.totalCount} dominadas (${goal.progressPct}%)`
      : 'Sin prácticas disponibles todavía';

    return el('section', { className: 'goal-summary-strip' }, [
      el('div', { className: 'goal-summary-strip__main' }, [
        el('div', { className: 'goal-summary-strip__title-row' }, [
          el('h2', { className: 'm3-title-md' }, [goal.title]),
          isActive ? el('span', { className: 'm3-badge m3-badge--success' }, [icon('star', 13), 'Objetivo activo']) : null
        ]),
        el('p', { className: 'm3-body-md' }, [goal.subtitle]),
        goal.plannedWaveLabel
          ? el('span', { className: 'm3-badge m3-badge--tertiary', style: 'align-self:flex-start' }, [goal.plannedWaveLabel])
          : null,
        el('div', { className: 'goal-summary-strip__progress' }, [
          el('div', { className: 'm3-linear-progress', style: 'max-width:220px; flex:1 1 140px' }, [
            el('div', {
              className: `m3-linear-progress__fill ${goal.completed ? 'm3-linear-progress__fill--done' : ''}`,
              style: `width:${goal.progressPct}%`
            })
          ]),
          el('span', { className: 'm3-label' }, [progressText])
        ])
      ]),
      el('div', { className: 'm3-chip-row', style: 'align-self:flex-start' }, [
        !isActive
          ? el(
              'button',
              {
                type: 'button',
                className: 'm3-btn m3-btn--compact m3-btn--tonal',
                ripple: true,
                onClick: () => this._vm.setActiveGoal(goal.kind, goal.id, goal.title)
              },
              [icon('starOutline', 16), 'Fijar objetivo']
            )
          : null,
        goal.practices.length > 0
          ? el(
              'button',
              {
                type: 'button',
                className: 'm3-btn m3-btn--compact m3-btn--filled',
                ripple: true,
                onClick: () => this._vm.startGoalRoutine(goal)
              },
              [icon('play', 16), 'Iniciar rutina']
            )
          : null
      ])
    ]);
  }

  /**
   * Pestaña 3 — Repertorio con barra compacta de filtros desplegables (estilo, dificultad, derechos).
   * @returns {HTMLElement} Sección Repertorio.
   */
  _buildRepertoireSection() {
    const items = this._vm.repertoirePractices.value;
    const styleF = this._vm.repertoireStyleFilter.value;
    const rightsF = this._vm.repertoireRightsFilter.value;
    const lvlF = this._vm.repertoireLevelFilter.value;
    const hasRepFilters = styleF !== 'todos' || rightsF !== 'todos' || lvlF !== 'todos';

    const styleSelect = el(
      'select',
      {
        className: 'm3-field__select compact-select',
        'aria-label': 'Filtrar repertorio por estilo',
        onChange: (e) => this._vm.repertoireStyleFilter.set(e.target.value)
      },
      [
        el('option', { value: 'todos' }, ['Estilo: Todos']),
        ...Object.entries(STYLE_LABELS).map(([val, lbl]) => el('option', { value: val }, [lbl]))
      ]
    );
    styleSelect.value = styleF;

    const levelSelect = el(
      'select',
      {
        className: 'm3-field__select compact-select',
        'aria-label': 'Filtrar repertorio por dificultad',
        onChange: (e) => this._vm.repertoireLevelFilter.set(e.target.value === 'todos' ? 'todos' : Number(e.target.value))
      },
      [
        el('option', { value: 'todos' }, ['Dificultad: Todas']),
        ...[1, 2, 3, 4, 5].map((n) => el('option', { value: String(n) }, [DIFFICULTY_LABELS[n]]))
      ]
    );
    levelSelect.value = String(lvlF);

    const rightsSelect = el(
      'select',
      {
        className: 'm3-field__select compact-select',
        'aria-label': 'Filtrar repertorio por tipo de partitura',
        onChange: (e) => this._vm.repertoireRightsFilter.set(e.target.value)
      },
      [
        el('option', { value: 'todos' }, ['Tipo: Todos']),
        ...Object.entries(RIGHTS_LABELS).map(([val, lbl]) => el('option', { value: val }, [lbl]))
      ]
    );
    rightsSelect.value = rightsF;

    const filterToolbar = el('div', { className: 'repertoire-filter-bar' }, [
      styleSelect,
      levelSelect,
      rightsSelect,
      hasRepFilters
        ? el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--text',
              ripple: true,
              onClick: () => {
                this._vm.repertoireStyleFilter.set('todos');
                this._vm.repertoireLevelFilter.set('todos');
                this._vm.repertoireRightsFilter.set('todos');
              }
            },
            ['Limpiar']
          )
        : null
    ]);

    const listEl = items.length > 0
      ? el('div', { className: 'practice-grid practice-grid--responsive' }, items.map((pr) => this._buildCompactPracticeCard(pr, { showRepertoireBadges: true })))
      : el('div', { className: 'empty-state' }, [
          el('div', { className: 'm3-title-md' }, ['Sin piezas con esos filtros']),
          el('p', { className: 'm3-body-md' }, ['Probá cambiando el estilo, la dificultad o el instrumento activo.'])
        ]);

    return el('section', { className: 'route-stack', 'aria-label': 'Repertorio' }, [
      el('div', { className: 'm3-card', style: 'display:flex; flex-direction:column; gap:10px' }, [
        el('div', { className: 'player-toolbar' }, [
          el('div', {}, [
            el('h2', { className: 'm3-title-md' }, [`Repertorio (${items.length})`]),
            el('span', { className: 'm3-body-md' }, ['Standards en modo solo armonía, temas tradicionales y obras de dominio público'])
          ])
        ]),
        filterToolbar
      ]),
      listEl
    ]);
  }

  /**
   * Pestaña 4 — Mis prácticas + sesiones personalizadas + importación .json / .abc.
   * @returns {HTMLElement} Sección Mis prácticas.
   */
  _buildMyPracticesSection() {
    const userItems = this._vm.userPractices.value;
    const savedSessions = this._appVm.studySessions.value.filter(
      (s) => s.instrument === this._vm.instrumentFilter.value
    );

    const fileInput = el('input', {
      type: 'file',
      accept: '.json,.abc,application/json,text/plain',
      className: 'sr-only',
      'aria-label': 'Importar archivo de prácticas JSON o ABC',
      onChange: async (e) => {
        const f = e.target.files?.[0];
        if (!f || !this._io) return;
        const text = await f.text();
        if (f.name.toLowerCase().endsWith('.abc')) {
          const ok = await openConfirmDialog({
            title: 'Importar partitura .abc',
            message: ABC_IMPORT_RIGHTS_NOTICE,
            confirmLabel: 'Confirmar e importar'
          });
          if (!ok) {
            e.target.value = '';
            return;
          }
          const { practice, errors } = this._io.importPracticeFromAbc(text, f.name);
          if (practice) {
            await this._appVm.upsertUserPractice(practice);
            this._appVm.showSnackbar(`Importada "${practice.title}".`);
          } else {
            this._appVm.showSnackbar(errors[0] || 'Error al importar .abc');
          }
        } else {
          const { practices, errors } = this._io.importPracticesFromJson(text);
          if (practices.length > 0) {
            const count = await this._appVm.importUserPractices(practices);
            this._appVm.showSnackbar(`${count} práctica${count === 1 ? '' : 's'} importada${count === 1 ? '' : 's'}.`);
          } else {
            this._appVm.showSnackbar(errors[0] || 'Error al importar JSON');
          }
        }
        e.target.value = '';
      }
    });

    const exportPackageBtn =
      userItems.length > 0 && this._io
        ? el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--outlined',
              ripple: true,
              title: 'Exportar o compartir las prácticas propias de este instrumento',
              onClick: async () => {
                const json = this._io.exportPracticesCollection(userItems);
                const filename = `acordate-paquete-${this._vm.instrumentFilter.value}.json`;
                if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
                  try {
                    const file = new File([json], filename, { type: 'application/json' });
                    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
                      await navigator.share({ title: 'Paquete de prácticas Acordate', files: [file] });
                      return;
                    }
                  } catch {
                    // Si el usuario cancela o no soporta archivos, cae a descarga directa
                  }
                }
                this._io.downloadTextFile(json, filename, 'application/json');
                this._appVm.showSnackbar(`Paquete exportado (${userItems.length} práctica${userItems.length === 1 ? '' : 's'}).`);
              }
            },
            [icon('download', 16), 'Exportar paquete']
          )
        : null;

    const actionsCard = el('div', { className: 'm3-card', style: 'display:flex; flex-direction:column; gap:10px' }, [
      el('div', { className: 'player-toolbar' }, [
        el('div', {}, [
          el('h2', { className: 'm3-title-md' }, [`Mis prácticas (${userItems.length})`]),
          el('span', { className: 'm3-body-md' }, ['Ejercicios creados con el editor o importados desde .json / .abc'])
        ]),
        el('div', { className: 'm3-chip-row' }, [
          fileInput,
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--filled',
              ripple: true,
              onClick: () => this._vm.createNewPractice()
            },
            [icon('plus', 17), 'Crear práctica']
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--outlined',
              ripple: true,
              onClick: () => fileInput.click()
            },
            [icon('upload', 16), 'Importar']
          ),
          exportPackageBtn,
          el(
            'button',
            {
              type: 'button',
              className: 'm3-btn m3-btn--compact m3-btn--tonal',
              ripple: true,
              onClick: () => this._openSessionBuilderDialog()
            },
            [icon('playlist', 16), 'Armar sesión']
          )
        ])
      ]),
      savedSessions.length > 0
        ? el('div', { style: 'display:flex; flex-direction:column; gap:6px' }, [
            el('span', { className: 'm3-label' }, ['Tus sesiones guardadas']),
            el(
              'div',
              { className: 'm3-chip-row' },
              savedSessions.map((ses) =>
                el('div', { className: 'stepper-inline', style: 'gap:4px' }, [
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'm3-chip',
                      ripple: true,
                      onClick: () => this._appVm.startStudySession(ses)
                    },
                    [icon('play', 15), `${ses.title} (${ses.items.reduce((a, b) => a + b.minutes, 0)} min)`]
                  ),
                  el(
                    'button',
                    {
                      type: 'button',
                      className: 'm3-icon-btn',
                      style: 'width:32px; height:32px; min-width:32px; min-height:32px',
                      'aria-label': `Eliminar sesión ${ses.title}`,
                      title: 'Eliminar sesión guardada',
                      onClick: async () => {
                        const ok = await openConfirmDialog({
                          title: 'Eliminar sesión guardada',
                          message: `¿Querés eliminar "${ses.title}"? Las prácticas no se borran.`,
                          confirmLabel: 'Eliminar',
                          danger: true
                        });
                        if (ok) {
                          await this._appVm.deleteStudySession(ses.id);
                          this._appVm.showSnackbar(`Sesión "${ses.title}" eliminada.`);
                        }
                      }
                    },
                    [icon('trash', 15)]
                  )
                ])
              )
            )
          ])
        : null
    ]);

    const content =
      userItems.length === 0
        ? el('div', { className: 'empty-state' }, [
            this._buildEmptyIllustration(),
            el('div', { className: 'm3-title-md' }, ['Todavía no creaste prácticas para este instrumento']),
            el('p', { className: 'm3-body-md' }, ['Armá tu propia escala, progresión o walking bass en el editor, o importá un archivo JSON/.abc.']),
            el(
              'button',
              {
                type: 'button',
                className: 'm3-btn m3-btn--tonal',
                ripple: true,
                onClick: () => this._vm.createNewPractice()
              },
              [icon('plus', 18), 'Crear mi primera práctica']
            )
          ])
        : el('div', { className: 'practice-grid practice-grid--responsive' }, userItems.map((pr) => this._buildCompactPracticeCard(pr)));

    return el('section', { className: 'route-stack', 'aria-label': 'Mis prácticas' }, [actionsCard, content]);
  }

  /** Dibuja una ilustración vectorial liviana para el estado vacío de Mis prácticas. */
  _buildEmptyIllustration() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 120 64');
    svg.setAttribute('width', '104');
    svg.setAttribute('height', '56');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `
      <g stroke="var(--md-sys-color-outline)" stroke-width="2" opacity="0.55">
        <line x1="8" y1="16" x2="112" y2="16"/>
        <line x1="8" y1="26" x2="112" y2="26"/>
        <line x1="8" y1="36" x2="112" y2="36"/>
        <line x1="8" y1="46" x2="112" y2="46"/>
      </g>
      <circle cx="44" cy="40" r="8" fill="var(--md-sys-color-primary)"/>
      <rect x="50" y="12" width="3" height="28" fill="var(--md-sys-color-primary)"/>
      <circle cx="76" cy="30" r="8" fill="var(--md-sys-color-tertiary)"/>
      <rect x="82" y="8" width="3" height="22" fill="var(--md-sys-color-tertiary)"/>
      <path d="M50 12 L85 8 L85 14 L50 18 Z" fill="var(--md-sys-color-primary)"/>
    `;
    return svg;
  }

  /** Renderiza los resultados planos cuando hay búsqueda o filtros activos. */
  _renderSearchResults() {
    const items = this._vm.filteredPractices.value;
    const header = el('div', { className: 'player-toolbar' }, [
      el('span', { className: 'm3-body-md' }, [`${items.length} resultado${items.length === 1 ? '' : 's'}`]),
      el(
        'button',
        {
          type: 'button',
          className: 'm3-btn m3-btn--compact m3-btn--text',
          ripple: true,
          onClick: () => {
            this._vm.resetFilters();
            this._searchInput.value = '';
          }
        },
        ['Limpiar filtros']
      )
    ]);

    this._bodyHost.appendChild(header);

    if (items.length === 0) {
      this._bodyHost.appendChild(
        el('div', { className: 'empty-state' }, [
          el('div', { className: 'm3-title-md' }, ['Sin coincidencias']),
          el('p', { className: 'm3-body-md' }, ['Probá con otra palabra clave o limpiá los filtros activos.'])
        ])
      );
      return;
    }

    this._bodyHost.appendChild(
      el('div', { className: 'practice-grid practice-grid--responsive' }, items.map((pr) => this._buildCompactPracticeCard(pr, { showRepertoireBadges: true })))
    );
  }

  /**
   * Construye una tarjeta limpia y legible de práctica (sin candados ni sobrecarga de insignias).
   * @param {import('../models/Practice.js').Practice} pr Instancia de práctica.
   * @param {{ showRepertoireBadges?: boolean }} [opts={}] Opciones de visualización.
   * @returns {HTMLElement} Botón tarjeta.
   */
  _buildCompactPracticeCard(pr, { showRepertoireBadges = false } = {}) {
    const prog = this._appVm.progress.value;
    const stats = prog.getPracticeStats(pr.id);
    const status = prog.getPracticeStatus(pr.id, pr.tempo.target);
    const notation = this._appVm.settings.value.chordNotation;
    const pct = Math.min(100, Math.round(((stats.bestBpm || 0) / (pr.tempo.target || 100)) * 100));

    const statusIconName = status === 'dominada' ? 'check' : status === 'en-curso' ? 'progress' : 'circle';
    const statusLabel = status === 'dominada' ? 'Dominada' : status === 'en-curso' ? 'En curso' : 'Nueva';
    const diffLabel = getDifficultyLabel(pr.level);

    const repBadges = [];
    if (showRepertoireBadges && pr.style) {
      repBadges.push(el('span', { className: 'm3-badge' }, [STYLE_LABELS[pr.style] || pr.style]));
    }
    if (showRepertoireBadges && pr.rights) {
      repBadges.push(el('span', { className: 'm3-badge m3-badge--tertiary' }, [RIGHTS_LABELS[pr.rights] || pr.rights]));
    }

    return el(
      'button',
      {
        type: 'button',
        className: 'practice-card',
        ripple: true,
        onClick: () => this._vm.openPractice(pr.id)
      },
      [
        el('div', { className: 'practice-card__top' }, [
          el('span', { className: 'practice-card__title' }, [pr.title]),
          el(
            'span',
            {
              className: `practice-card__status practice-card__status--${status}`,
              title: statusLabel,
              'aria-label': statusLabel
            },
            [icon(statusIconName, 16)]
          )
        ]),
        el('div', { className: 'm3-body-md' }, [
          `${diffLabel} · ${PRACTICE_TYPE_LABELS[pr.type] || 'Melodía'} · ${formatKeyName(pr.key, notation)} · ${pr.timeSignature}${pr.origin === 'user' ? ' · Propia' : ''}`
        ]),
        repBadges.length > 0 ? el('div', { className: 'm3-chip-row', style: 'gap:4px' }, repBadges) : null,
        el('div', { className: 'practice-card__progress-row' }, [
          el('div', { className: 'm3-linear-progress', style: 'flex:1 1 auto' }, [
            el('div', {
              className: `m3-linear-progress__fill ${status === 'dominada' ? 'm3-linear-progress__fill--done' : ''}`,
              style: `width:${pct}%`
            })
          ]),
          el('span', { style: 'white-space:nowrap; font-variant-numeric:tabular-nums' }, [
            stats.bestBpm > 0 ? `${stats.bestBpm}/${pr.tempo.target} BPM` : `Obj. ${pr.tempo.target} BPM`
          ])
        ])
      ]
    );
  }

  /** Abre el Bottom/Side Sheet de filtros secundarios (Tipo, Área, Dificultad, Origen y Etiqueta). */
  _openFiltersSheet() {
    const content = el('div', { style: 'display:flex; flex-direction:column; gap:14px' });

    const renderFilters = (closeFn) => {
      content.innerHTML = '';

      const typeRow = this._buildFilterChipGroup(
        'Tipo',
        [
          { value: 'todos', label: 'Todos' },
          { value: 'melody', label: 'Melodía' },
          { value: 'harmony', label: 'Armonía' },
          { value: 'mixed', label: 'Mixta' }
        ],
        this._vm.typeFilter.value,
        (v) => {
          this._vm.setType(v);
          renderFilters(closeFn);
        }
      );

      const catRow = this._buildFilterChipGroup(
        'Área',
        [{ value: 'todos', label: 'Todas' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))],
        this._vm.categoryFilter.value,
        (v) => {
          this._vm.setCategory(v);
          renderFilters(closeFn);
        }
      );

      const levelRow = this._buildFilterChipGroup(
        'Dificultad',
        [{ value: 'todos', label: 'Todas' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: n, label: DIFFICULTY_LABELS[n] }))],
        this._vm.levelFilter.value,
        (v) => {
          this._vm.setLevel(v);
          renderFilters(closeFn);
        }
      );

      const originRow = this._buildFilterChipGroup(
        'Origen',
        [
          { value: 'todos', label: 'Todas' },
          { value: 'builtin', label: 'Catálogo' },
          { value: 'user', label: 'Mis prácticas' }
        ],
        this._vm.originFilter.value,
        (v) => {
          this._vm.setOrigin(v);
          renderFilters(closeFn);
        }
      );

      const tags = this._vm.availableTags.value.slice(0, 14);
      const tagRow =
        tags.length > 0
          ? this._buildFilterChipGroup(
              'Etiqueta',
              [{ value: '', label: 'Cualquiera' }, ...tags.map((t) => ({ value: t, label: t }))],
              this._vm.tagFilter.value,
              (v) => {
                this._vm.setTag(v);
                renderFilters(closeFn);
              }
            )
          : null;

      const footer = el('div', { className: 'm3-dialog__actions' }, [
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--text',
            ripple: true,
            onClick: () => {
              this._vm.resetFilters();
              renderFilters(closeFn);
            }
          },
          ['Limpiar']
        ),
        el(
          'button',
          {
            type: 'button',
            className: 'm3-btn m3-btn--filled',
            ripple: true,
            onClick: closeFn
          },
          [`Ver resultados (${this._vm.filteredPractices.value.length})`]
        )
      ]);

      content.append(typeRow, catRow, levelRow, originRow, tagRow, footer);
    };

    const sheet = openSheetModal({
      title: 'Filtrar prácticas',
      body: content,
      sideOnWide: true
    });
    renderFilters(sheet.close);
  }

  /** Construye un bloque rotulado de chips para el sheet de filtros. */
  _buildFilterChipGroup(title, options, current, onSelect) {
    return el('div', {}, [
      el('div', { className: 'm3-body-md', style: 'margin-bottom:6px; font-weight:600' }, [title]),
      el(
        'div',
        { className: 'm3-chip-row', role: 'group', 'aria-label': title },
        options.map((opt) =>
          el(
            'button',
            {
              type: 'button',
              className: 'm3-chip',
              ripple: true,
              'aria-pressed': String(opt.value === current),
              onClick: () => onSelect(opt.value)
            },
            [opt.label]
          )
        )
      )
    ]);
  }

  /** Abre el constructor modal para armar una sesión de estudio ordenada con tiempos por práctica. */
  _openSessionBuilderDialog() {
    const pool = this._vm.instrumentPractices.value;
    if (pool.length === 0) return;

    const titleField = createFloatingField({
      id: 'ses-title',
      label: 'Nombre de la sesión',
      value: `Rutina ${INSTRUMENT_LABELS[this._vm.instrumentFilter.value] || ''}`.trim()
    });

    const selected = [
      { practiceId: pool[0].id, minutes: 4 },
      ...(pool[1] ? [{ practiceId: pool[1].id, minutes: 5 }] : [])
    ];

    const listHost = el('div', { style: 'display:flex; flex-direction:column; gap:8px' });

    const renderSelected = () => {
      listHost.innerHTML = '';
      selected.forEach((entry, idx) => {
        const prSelect = el(
          'select',
          {
            className: 'm3-field__select',
            style: 'padding:8px 10px; min-height:44px; flex:1 1 auto',
            'aria-label': `Práctica paso ${idx + 1}`,
            onChange: (e) => {
              selected[idx].practiceId = e.target.value;
            }
          },
          pool.map((p) => el('option', { value: p.id, selected: p.id === entry.practiceId }, [`${getDifficultyLabel(p.level)} · ${p.title}`]))
        );
        prSelect.value = entry.practiceId;

        const minInput = el('input', {
          type: 'number',
          min: 1,
          max: 60,
          value: entry.minutes,
          className: 'm3-field__input',
          style: 'padding:8px; min-height:44px; width:68px',
          'aria-label': 'Minutos',
          onChange: (e) => {
            selected[idx].minutes = Math.max(1, Math.min(60, Number(e.target.value) || 3));
          }
        });

        const delBtn = el(
          'button',
          {
            type: 'button',
            className: 'm3-icon-btn',
            'aria-label': 'Quitar paso',
            onClick: () => {
              if (selected.length <= 1) return;
              selected.splice(idx, 1);
              renderSelected();
            }
          },
          [icon('close', 18)]
        );

        listHost.appendChild(
          el('div', { className: 'stepper-inline', style: 'width:100%' }, [prSelect, minInput, el('span', { className: 'm3-body-md' }, ['min']), delBtn])
        );
      });
    };

    renderSelected();

    const addBtn = el(
      'button',
      {
        type: 'button',
        className: 'm3-btn m3-btn--compact m3-btn--outlined',
        ripple: true,
        onClick: () => {
          selected.push({ practiceId: pool[selected.length % pool.length].id, minutes: 4 });
          renderSelected();
        }
      },
      [icon('plus', 16), 'Agregar bloque']
    );

    const body = el('div', { style: 'display:flex; flex-direction:column; gap:12px' }, [
      titleField.wrap,
      listHost,
      addBtn
    ]);

    openModalDialog({
      title: 'Armar sesión de estudio',
      body,
      actions: [
        { label: 'Cancelar', variant: 'm3-btn--text', onClick: (close) => close() },
        {
          label: 'Guardar',
          variant: 'm3-btn--tonal',
          onClick: async (close) => {
            await this._appVm.saveStudySession({
              title: titleField.control.value,
              instrument: this._vm.instrumentFilter.value,
              items: [...selected]
            });
            close();
          }
        },
        {
          label: 'Guardar e iniciar',
          variant: 'm3-btn--filled',
          onClick: async (close) => {
            const payload = {
              title: titleField.control.value,
              instrument: this._vm.instrumentFilter.value,
              items: [...selected]
            };
            await this._appVm.saveStudySession(payload);
            close();
            this._appVm.startStudySession(payload);
          }
        }
      ]
    });
  }
}
