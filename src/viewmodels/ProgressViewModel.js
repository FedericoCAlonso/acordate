import { ComputedObservable, Observable } from '../core/Observable.js';
import { LEVELS } from '../models/Level.js';
import { VALID_INSTRUMENTS } from '../models/Practice.js';
import { UserProgress } from '../models/UserProgress.js';
import {
  getStylePathsForInstrument,
  getTechnicalGoalsForInstrument
} from '../services/StudyGoalService.js';

/**
 * ViewModel de la pantalla de Progreso (#/progreso).
 * Expone métricas acumuladas, racha de días, resumen semanal, avance por objetivos técnicos
 * y caminos de estilo, historial por práctica y exportación/importación JSON.
 */
export class ProgressViewModel {
  /**
   * Inicializa el ViewModel inyectando el AppViewModel y el servicio de importar/exportar.
   * @param {import('./AppViewModel.js').AppViewModel} appVm ViewModel raíz.
   * @param {import('../services/ImportExportService.js').ImportExportService} importExportService Servicio JSON.
   */
  constructor(appVm, importExportService) {
    /** Referencia al ViewModel raíz. */
    this._appVm = appVm;
    /** Servicio de respaldo en JSON. */
    this._io = importExportService;

    /** Instrumento mostrado en el desglose de progreso por objetivos. */
    this.instrument = new Observable(appVm.settings.value.defaultInstrument || 'guitarra');

    /** Prácticas del instrumento seleccionado. */
    this.instrumentPractices = new ComputedObservable(
      [appVm.allPractices, this.instrument],
      () => appVm.allPractices.value.filter((p) => p.instruments.includes(this.instrument.value))
    );

    /** Totales globales: tiempo total, repeticiones, prácticas estudiadas y objetivos logrados. */
    this.totals = new ComputedObservable(
      [appVm.progress],
      () => appVm.progress.value.getTotals()
    );

    /** Racha actual de días consecutivos con sesiones registradas. */
    this.streakDays = new ComputedObservable(
      [appVm.progress],
      () => appVm.progress.value.getCurrentStreak()
    );

    /** Resumen de los últimos 7 días con segundos y sesiones por día. */
    this.weeklySummary = new ComputedObservable(
      [appVm.progress],
      () => appVm.progress.value.getWeeklySummary()
    );

    /** Progreso por Objetivos Técnicos del instrumento seleccionado. */
    this.technicalGoalsOverview = new ComputedObservable(
      [this.instrument, this.instrumentPractices, appVm.progress],
      () => getTechnicalGoalsForInstrument(this.instrument.value, this.instrumentPractices.value, appVm.progress.value)
    );

    /** Progreso por Caminos de Estilo del instrumento seleccionado. */
    this.stylePathsOverview = new ComputedObservable(
      [this.instrument, this.instrumentPractices, appVm.progress],
      () => getStylePathsForInstrument(this.instrument.value, this.instrumentPractices.value, appVm.progress.value)
    );

    /** Estado heredado por nivel (conservado por compatibilidad con APIs y tests previos). */
    this.levelsOverview = new ComputedObservable(
      [appVm.progress, appVm.allPractices],
      () => {
        const statusMap = appVm.progress.value.getLevelsStatus(appVm.allPractices.value);
        return LEVELS.map((level) => ({
          level,
          ...(statusMap[level.number] || { unlocked: level.number === 1, completedCount: 0, requiredCount: 2, totalPractices: 0, skipped: false })
        }));
      }
    );

    /** Lista de prácticas con actividad registrada, ordenadas por última sesión más reciente. */
    this.studiedPractices = new ComputedObservable(
      [appVm.progress, appVm.allPractices],
      () => {
        const prog = appVm.progress.value;
        const byId = new Map();
        for (const p of appVm.allPractices.value) byId.set(p.id, p);
        return Object.entries(prog.byPractice)
          .filter(([, stats]) => stats.repetitions > 0 || stats.studySeconds > 0)
          .map(([id, stats]) => ({
            practiceId: id,
            practice: byId.get(id) || null,
            stats
          }))
          .sort((a, b) => (b.stats.lastSessionAt || '').localeCompare(a.stats.lastSessionAt || ''));
      }
    );

    /** Mantiene el instrumento sincronizado con cambios globales en Ajustes. */
    this._unsubSettings = appVm.settings.subscribe((s) => {
      if (s?.defaultInstrument && s.defaultInstrument !== this.instrument.value) {
        this.instrument.set(s.defaultInstrument);
      }
    });
  }

  /** Cambia el instrumento consultado en el desglose de objetivos. */
  setInstrument(value) {
    if (!VALID_INSTRUMENTS.includes(value)) return;
    this.instrument.set(value);
  }

  /** Fija un objetivo como activo y navega a la pestaña correspondiente en Prácticas. */
  async openGoal(kind, id, label = '') {
    await this._appVm.setActiveStudyGoal(this.instrument.value, kind, id, label);
    this._appVm.navigate(kind === 'path' ? '#/practicas/caminos' : '#/practicas/tecnica');
  }

  /**
   * Desbloquea manualmente un nivel (compatibilidad heredada).
   * @param {number} levelNumber Nivel a desbloquear (2 a 5).
   * @returns {Promise<void>}
   */
  async skipToLevel(levelNumber) {
    await this._appVm.skipToLevel(levelNumber);
  }

  /** Exporta el progreso completo en un archivo JSON descargable. */
  exportProgress() {
    const content = this._io.exportProgressJson(this._appVm.progress.value);
    this._io.triggerBrowserDownload('acordate-progreso.json', content, 'application/json');
    this._appVm.showSnackbar('Progreso exportado en JSON.');
  }

  /**
   * Importa un respaldo de progreso desde texto JSON y reemplaza el estado local.
   * @param {string} jsonText Contenido JSON del backup.
   * @returns {Promise<{ ok: boolean, errors: string[] }>} Resultado de la importación.
   */
  async importProgress(jsonText) {
    const { progress, errors } = this._io.importProgressJson(jsonText);
    if (!progress || errors.length > 0) {
      this._appVm.showSnackbar(errors[0] || 'No se pudo importar el progreso.');
      return { ok: false, errors };
    }
    await this._appVm.replaceProgress(progress);
    this._appVm.showSnackbar('Progreso importado correctamente.');
    return { ok: true, errors: [] };
  }

  /** Reinicia todo el historial de progreso del usuario. */
  async resetProgress() {
    await this._appVm.replaceProgress(new UserProgress());
    this._appVm.showSnackbar('Progreso reiniciado.');
  }

  /** Abre una práctica directamente desde la tabla de progreso. */
  openPractice(practiceId) {
    this._appVm.activePracticeId.set(practiceId);
    this._appVm.navigate(`#/practica/${encodeURIComponent(practiceId)}`);
  }

  /** Libera todos los `ComputedObservable` y suscripciones. */
  dispose() {
    if (this._unsubSettings) {
      this._unsubSettings();
      this._unsubSettings = null;
    }
    this.studiedPractices.dispose();
    this.levelsOverview.dispose();
    this.stylePathsOverview.dispose();
    this.technicalGoalsOverview.dispose();
    this.weeklySummary.dispose();
    this.streakDays.dispose();
    this.totals.dispose();
    this.instrumentPractices.dispose();
  }
}
