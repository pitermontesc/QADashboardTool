import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { formatDmy } from '../../shared/dates';
import { perfMinutes, perfSummary, type PerfStatus } from '../../shared/perf';
import {
  SCENARIO_REVIEW_DAYS, coverageByModule, perfWrites, reviewStatus, scenarioIn, scenariosCsvRows, scenariosMarkdown, sortScenarios, PRIORITY_LABEL,
} from '../../shared/scenarios';
import { PERF_SITES, SCENARIO_PRIORITIES, type PerfSite, type PerfState, type Scenario, type ScenarioInput, type ScenarioPriority, type ScenariosState } from '../../shared/types';
import { api } from '../api';
import { setPerfSite, usePerfSite } from '../perfSite';
import { PERF_SITE_HOST, PERF_SITE_LABEL } from '../../shared/perfReport';
import { csvCell, download } from '../exporters';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';
import type { PerfJira } from './PerfCheckPanel';
import { AnswerChangesPanel } from './AnswerChangesPanel';
import { CallChangesPanel } from './CallChangesPanel';
import { PerfRound } from './PerfRound';
import { ScenarioForm, emptyScenario } from './ScenarioForm';
import { STATUS_LOOK, ScenarioRow } from './ScenarioRow';
import { Menu } from './ui';

const TEXT = {
  es: {
    title: 'Escenarios críticos',
    intro: 'Los flujos principales de la app bajo prueba: si responden, cuánto tardan y qué hace el usuario en cada uno.',
    review: 'Revisión quincenal',
    reviewHint: `Cada ${SCENARIO_REVIEW_DAYS} días, revisa que los escenarios cubran toda la app: módulos nuevos, flujos que cambiaron y llamadas a la API nuevas.`,
    never: 'Aún no hay revisiones.',
    lastReview: (ago: number, by: string) => `Última revisión hace ${ago} ${ago === 1 ? 'día' : 'días'}${by ? ` por ${by}` : ''}.`,
    nextReview: (date: string, days: number) => (days > 0 ? `Próxima el ${date} (en ${days} ${days === 1 ? 'día' : 'días'}).` : `Tocaba el ${date}.`),
    dueNow: 'Toca revisar los escenarios.',
    markReviewed: 'Marcar revisión hecha',
    reviewNotes: 'Qué revisaste o cambiaste (opcional)',
    confirmReview: 'Guardar revisión',
    cancel: 'Cancelar',
    reviewed: 'Revisión guardada',
    scripts: (n: number, total: number) => `${n} de ${total} escenarios con script`,
    byModule: 'Ver por módulo', hideModules: 'Ocultar módulos',
    coverage: 'Cobertura por módulo',
    coverageHint: 'En rojo, los módulos sin escenarios; en ámbar, con escenarios sin script; en verde, todos con script. Pulsa uno para filtrar.',
    moduleCount: (n: number, scripted: number) => (n === 0 ? 'Sin escenarios' : `${n} ${n === 1 ? 'escenario' : 'escenarios'} · ${scripted} con script`),
    criticalOpen: (n: number) => `${n} crítico${n === 1 ? '' : 's'} sin script`,
    editModules: 'Editar módulos',
    modulesHint: 'Un módulo por línea: todos los que la app tiene, para ver cuáles faltan.',
    saveModules: 'Guardar módulos',
    search: 'Buscar escenarios…',
    priority: 'Prioridad', module: 'Módulo', allPriorities: 'Toda prioridad', allModules: 'Todos los módulos', clear: 'Quitar filtros',
    results: 'Cómo responden los escenarios',
    tile: {
      fail: ['Con fallos', 'Alguna llamada falla'], slow: ['Lentos', 'Pasan de su límite'], problem: ['Sin resultado', 'No se pudieron comprobar'],
      ok: ['Responden bien', 'Todo a tiempo'], unchecked: ['Sin comprobar', 'Listos para comprobar'], none: ['No se comprueban', 'Sin script terminado'],
    } satisfies Record<PerfStatus, [string, string]>,
    group: { critical: 'Prioridad crítica', high: 'Prioridad alta', medium: 'Prioridad media' } satisfies Record<ScenarioPriority, string>,
    checkAll: (n: number) => `Comprobar ${n === 1 ? '1 escenario' : `los ${n}`}`, about: (min: number) => `~${min} min`,
    checkAllTitle: 'Uno tras otro, con 1 usuario. Solo lee: deja fuera los que escriben. Se puede detener.',
    site: 'Sitio de las comprobaciones', siteBusy: (site: string) => `Las comprobaciones en curso son en ${site}: espera a que terminen, o detenlas, para cambiar de sitio.`,
    more: 'Más',
    newScenario: 'Nuevo escenario',
    editScenario: 'Editar escenario',
    exportMd: 'Markdown', exportMdTitle: 'Documento para leer y compartir con el equipo',
    exportCsv: 'CSV para JMeter', exportCsvTitle: 'Una fila por llamada a la API, para armar el plan de JMeter',
    exportJson: 'JSON', exportJsonTitle: 'El catálogo, para importarlo en la app de otro QA',
    importJson: 'Importar', importTitle: 'Importa un JSON exportado por otra app: actualiza los escenarios con el mismo módulo y título y agrega los demás',
    imported: (added: number, updated: number) => `Escenarios importados: ${added} nuevos, ${updated} actualizados`,
    badFile: 'Ese archivo no es un catálogo de escenarios exportado por QA Dashboard.',
    empty: 'Todavía no hay escenarios. Crea el primero o importa un catálogo.',
    noMatch: 'Ningún escenario coincide con los filtros.',
    count: (n: number, total: number) => (n === total ? `${total} escenarios` : `${n} de ${total} escenarios`),
    removed: 'Escenario borrado', saved: 'Escenario guardado',
    translating: (n: number) => `Traduciendo ${n} ${n === 1 ? 'escenario' : 'escenarios'} al español con Claude… Mientras tanto se muestra el original.`,
  },
  en: {
    title: 'Critical scenarios',
    intro: 'The main flows of the app under test: whether they answer, how long they take and what the user does in each.',
    review: 'Two-weekly review',
    reviewHint: `Every ${SCENARIO_REVIEW_DAYS} days, check that the scenarios cover the whole app: new modules, flows that changed and new API calls.`,
    never: 'No review yet.',
    lastReview: (ago: number, by: string) => `Last review ${ago} ${ago === 1 ? 'day' : 'days'} ago${by ? ` by ${by}` : ''}.`,
    nextReview: (date: string, days: number) => (days > 0 ? `Next on ${date} (in ${days} ${days === 1 ? 'day' : 'days'}).` : `It was due on ${date}.`),
    dueNow: 'The scenarios are due for review.',
    markReviewed: 'Mark review done',
    reviewNotes: 'What you checked or changed (optional)',
    confirmReview: 'Save review',
    cancel: 'Cancel',
    reviewed: 'Review saved',
    scripts: (n: number, total: number) => `${n} of ${total} scenarios scripted`,
    byModule: 'See by module', hideModules: 'Hide modules',
    coverage: 'Coverage by module',
    coverageHint: 'Red: modules without scenarios; amber: scenarios without a script; green: all scripted. Click one to filter.',
    moduleCount: (n: number, scripted: number) => (n === 0 ? 'No scenarios' : `${n} ${n === 1 ? 'scenario' : 'scenarios'} · ${scripted} scripted`),
    criticalOpen: (n: number) => `${n} critical without a script`,
    editModules: 'Edit modules',
    modulesHint: 'One module per line: every module the app has, to see which ones are missing.',
    saveModules: 'Save modules',
    search: 'Search scenarios…',
    priority: 'Priority', module: 'Module', allPriorities: 'Any priority', allModules: 'All modules', clear: 'Clear filters',
    results: 'How the scenarios answer',
    tile: {
      fail: ['Failing', 'Some call fails'], slow: ['Slow', 'Over their limit'], problem: ['No result', 'Could not be checked'],
      ok: ['Answer well', 'Everything in time'], unchecked: ['Not checked', 'Ready to check'], none: ['Not checkable', 'No finished script'],
    } satisfies Record<PerfStatus, [string, string]>,
    group: { critical: 'Critical priority', high: 'High priority', medium: 'Medium priority' } satisfies Record<ScenarioPriority, string>,
    checkAll: (n: number) => (n === 1 ? 'Check 1 scenario' : `Check all ${n}`), about: (min: number) => `~${min} min`,
    checkAllTitle: 'One after another, with 1 user. It only reads: the ones that write are left out. You can stop it.',
    site: 'Site for the checks', siteBusy: (site: string) => `The checks in progress are on ${site}: wait for them, or stop them, to change the site.`,
    more: 'More',
    newScenario: 'New scenario',
    editScenario: 'Edit scenario',
    exportMd: 'Markdown', exportMdTitle: 'A document to read and share with the team',
    exportCsv: 'CSV for JMeter', exportCsvTitle: 'One row per API call, to build the JMeter test plan',
    exportJson: 'JSON', exportJsonTitle: 'The catalog, to import it in another QA\'s app',
    importJson: 'Import', importTitle: 'Imports a JSON exported by another app: updates the scenarios with the same module and title and adds the rest',
    imported: (added: number, updated: number) => `Scenarios imported: ${added} new, ${updated} updated`,
    badFile: 'That file is not a scenario catalog exported by QA Dashboard.',
    empty: 'No scenarios yet. Create the first one or import a catalog.',
    noMatch: 'No scenario matches the filters.',
    count: (n: number, total: number) => (n === total ? `${total} scenarios` : `${n} of ${total} scenarios`),
    removed: 'Scenario deleted', saved: 'Scenario saved',
    translating: (n: number) => `Translating ${n} ${n === 1 ? 'scenario' : 'scenarios'} into English with Claude… The original is shown meanwhile.`,
  },
};

/** The tiles, worst first: what needs attention is read before what is fine. */
const TILES: readonly PerfStatus[] = ['fail', 'slow', 'problem', 'ok', 'unchecked', 'none'];
const DAY_MS = 86_400_000;

/** The file the JSON export writes and the import reads. */
interface CatalogFile {
  kind: 'qa-dashboard-scenarios';
  modules: string[];
  items: ScenarioInput[];
}

/** What is edited or exported: the texts in the language they are shown in, which `lang` names. */
const toInput = ({ id: _id, createdAt: _c, updatedAt: _u, translations: _t, ...input }: Scenario): ScenarioInput => input;

interface ScenariosViewProps {
  scenarios: ScenariosState;
  /** Translations with Claude still queued or running (reports and scenarios). */
  translating: number;
  /** 1-user checks; missing when the server is older than v1.35.0 (a browser tab left open across an update). */
  perf?: PerfState;
  onChange: (next: ScenariosState) => void;
  onPerf?: (next: PerfState) => void;
  /** Opens the window with what the checks are doing, line by line: also when the QA starts them. */
  onLive?: () => void;
  /** Where a check's findings can be reported in Jira. */
  jira?: PerfJira;
  /** Scenario to open and bring into view at first (from a notice). */
  focusId?: string;
  /** Result to filter by at first (from the dashboard). */
  focusResult?: PerfStatus;
  onFocused?: () => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

export function ScenariosView({ scenarios, translating, perf, onChange, onPerf, onLive, jira, focusId, focusResult, onFocused, onNotice, onError }: ScenariosViewProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const chosenSite = usePerfSite();
  // While a round runs, everything in it runs on its site: that is the one shown.
  const busy = Boolean(perf?.running || perf?.waiting.length);
  const site: PerfSite = busy ? (perf?.round?.site ?? 'test') : chosenSite;
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<ScenarioPriority | ''>('');
  const [result, setResult] = useState<PerfStatus | ''>(focusResult ?? '');
  const [module, setModule] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(focusId ? [focusId] : []));
  const [form, setForm] = useState<{ id: string | null; input: ScenarioInput } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const [showModules, setShowModules] = useState(false);
  const [editingModules, setEditingModules] = useState(false);
  const [modulesText, setModulesText] = useState('');
  const [armed, setArmed] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (armed === null) return;
    const timer = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  useEffect(() => {
    if (focusId) document.getElementById(`scenario-${focusId}`)?.scrollIntoView({ block: 'start' });
    if (focusId || focusResult) onFocused?.();
  }, [focusId, focusResult, onFocused]);

  const review = reviewStatus(scenarios.reviews, now);
  // Each scenario in the app's language: as written, or its translation once Claude made it.
  const shown = useMemo(() => scenarios.items.map((s) => scenarioIn(s, lang)), [scenarios.items, lang]);
  const items = useMemo(() => shown.map((x) => x.scenario), [shown]);
  const untranslated = shown.filter((x) => x.pending).length;
  const map = useMemo(() => coverageByModule(items, scenarios.modules), [items, scenarios.modules]);
  const moduleNames = map.map((m) => m.module);
  const status = useMemo(() => new Map(items.map((s) => [s.id, perfSummary(s, perf)])), [items, perf]);
  const matching = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortScenarios(items).filter(
      (s) =>
        (!priority || s.priority === priority) &&
        (!module || s.module.trim().toLowerCase() === module.toLowerCase()) &&
        (!q || [s.title, s.module, s.goal, s.notes, ...s.steps, ...s.requests.map((r) => r.path)].join(' ').toLowerCase().includes(q)),
    );
  }, [items, query, priority, module]);
  const list = result ? matching.filter((s) => status.get(s.id)?.status === result) : matching;
  const scripted = items.filter((s) => s.coverage === 'scripted').length;
  const criticalOpen = map.reduce((n, m) => n + m.criticalOpen, 0);
  const filtered = Boolean(query.trim() || priority || module || result);
  // What "Check all" covers: what is in the list, except what is already in the round.
  const checkable = list.filter((s) => status.get(s.id)?.plan && !status.get(s.id)?.writes && perf && perf.running?.scenarioId !== s.id && !perf.waiting.includes(s.id));
  const checkMinutes = perfMinutes(checkable.map((s) => status.get(s.id)?.plan ?? null));

  const fail = (error: unknown): void => onError(error instanceof Error ? error.message : String(error));
  const replaceItem = (item: Scenario): void =>
    onChange({ ...scenarios, items: scenarios.items.some((s) => s.id === item.id) ? scenarios.items.map((s) => (s.id === item.id ? item : s)) : [...scenarios.items, item] });

  const save = async (input: ScenarioInput): Promise<boolean> => {
    try {
      const saved = form?.id ? await api.updateScenario(form.id, input) : await api.createScenario(input);
      replaceItem(saved);
      onNotice(t.saved);
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };
  const remove = async (scenario: Scenario): Promise<void> => {
    if (armed !== scenario.id) return setArmed(scenario.id);
    setArmed(null);
    try {
      await api.deleteScenario(scenario.id);
      onChange({ ...scenarios, items: scenarios.items.filter((s) => s.id !== scenario.id) });
      onNotice(t.removed);
    } catch (error) {
      fail(error);
    }
  };
  const check = async (ids: string[], writes = false): Promise<void> => {
    try {
      onPerf?.(await api.checkScenarios(ids, site, writes));
      onLive?.();
    } catch (error) {
      fail(error);
    }
  };
  const ticket = async (id: string, issue: Parameters<typeof api.createPerfTicket>[1]): Promise<string> => {
    const { key, perf: next } = await api.createPerfTicket(id, issue);
    onPerf?.(next);
    return key;
  };
  const stopCheck = async (id?: string): Promise<void> => {
    try {
      onPerf?.(await api.stopScenarioChecks(id));
    } catch (error) {
      fail(error);
      throw error;
    }
  };
  const saveReview = async (): Promise<void> => {
    try {
      onChange(await api.reviewScenarios(reviewNotes.trim()));
      setReviewing(false);
      setReviewNotes('');
      onNotice(t.reviewed);
    } catch (error) {
      fail(error);
    }
  };
  const saveModules = async (): Promise<void> => {
    try {
      onChange(await api.saveScenarioModules(modulesText.split('\n')));
      setEditingModules(false);
    } catch (error) {
      fail(error);
    }
  };

  const stamp = new Date(now).toISOString().slice(0, 10);
  const exportMd = (): void => download(`${lang === 'en' ? 'scenarios' : 'escenarios'}-${stamp}.md`, scenariosMarkdown(items, scenarios.modules, lang, now), 'text/markdown');
  const exportCsv = (): void =>
    download(`${lang === 'en' ? 'scenarios' : 'escenarios'}-jmeter-${stamp}.csv`, `﻿${scenariosCsvRows(items).map((row) => row.map(csvCell).join(',')).join('\r\n')}`, 'text/csv');
  const exportJson = (): void => {
    const file: CatalogFile = { kind: 'qa-dashboard-scenarios', modules: scenarios.modules, items: sortScenarios(scenarios.items).map(toInput) };
    download(`${lang === 'en' ? 'scenarios' : 'escenarios'}-${stamp}.json`, JSON.stringify(file, null, 2), 'application/json');
  };
  const importFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as Partial<CatalogFile>;
      if (data.kind !== 'qa-dashboard-scenarios' || !Array.isArray(data.items)) return onError(t.badFile);
      const result = await api.importScenarios(data.items, Array.isArray(data.modules) ? data.modules : [], 'merge');
      onChange(result.state);
      onNotice(t.imported(result.added, result.updated));
    } catch (error) {
      fail(error);
    }
  };
  const toggle = (id: string): void =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="scenarios">
      <div className="scn-top">
        <div>
          <h2>{t.title}</h2>
          <p className="hint">{t.intro}</p>
        </div>
        <div className="spacer" />
        <Menu label={t.more}>
          <button onClick={exportMd} disabled={!items.length}><b>{t.exportMd}</b><span>{t.exportMdTitle}</span></button>
          <button onClick={exportCsv} disabled={!items.length}><b>{t.exportCsv}</b><span>{t.exportCsvTitle}</span></button>
          <button onClick={exportJson} disabled={!items.length}><b>{t.exportJson}</b><span>{t.exportJsonTitle}</span></button>
          <button onClick={() => fileInput.current?.click()}><b>{t.importJson}</b><span>{t.importTitle}</span></button>
        </Menu>
        <input ref={fileInput} type="file" accept="application/json,.json" aria-label={t.importJson} hidden onChange={(e) => void importFile(e)} />
        <button className="btn" onClick={() => setForm({ id: null, input: emptyScenario(module) })}><Icon name="plus" size={14} /> {t.newScenario}</button>
        {perf && items.some((s) => status.get(s.id)?.plan) && (
          <div className="seg" role="group" aria-label={t.site} title={busy ? t.siteBusy(PERF_SITE_LABEL[site]) : undefined}>
            {PERF_SITES.map((x) => (
              <button key={x} className={x === site ? 'on' : ''} aria-pressed={x === site} disabled={busy} title={PERF_SITE_HOST[x]} onClick={() => setPerfSite(x)}>
                {PERF_SITE_LABEL[x]}
              </button>
            ))}
          </div>
        )}
        {checkable.length > 0 && (
          <button className="btn primary" title={t.checkAllTitle} onClick={() => void check(checkable.map((s) => s.id))}>
            <Icon name="gauge" size={14} /> {t.checkAll(checkable.length)} <span className="scn-about">{t.about(checkMinutes)}</span>
          </button>
        )}
      </div>

      {perf && items.length > 0 && (
        <div className="scn-tiles" role="group" aria-label={t.results}>
          {TILES.map((key) => {
            const n = matching.filter((s) => status.get(s.id)?.status === key).length;
            if (key === 'problem' && n === 0 && result !== key) return null;
            return (
              <button key={key} className={`scn-tile tone-${STATUS_LOOK[key].tone}${n === 0 ? ' zero' : ''}${result === key ? ' on' : ''}`} aria-pressed={result === key} onClick={() => setResult((r) => (r === key ? '' : key))}>
                <span className="scn-tile-icon"><Icon name={STATUS_LOOK[key].icon} size={15} /></span>
                <span className="scn-tile-n">{n}</span>
                <span className="scn-tile-text"><b>{t.tile[key][0]}</b><span>{t.tile[key][1]}</span></span>
              </button>
            );
          })}
        </div>
      )}

      {perf && <PerfRound items={items} perf={perf} onStopAll={() => stopCheck()} onLive={onLive} />}

      {perf?.calls && onPerf && (
        <CallChangesPanel
          calls={perf.calls}
          items={scenarios.items}
          onPerf={onPerf}
          onScenario={(next) => onChange({ ...scenarios, items: scenarios.items.map((s) => (s.id === next.id ? next : s)) })}
          onNotice={onNotice}
          onError={onError}
        />
      )}

      {perf?.answers && onPerf && <AnswerChangesPanel answers={perf.answers} items={scenarios.items} onPerf={onPerf} onNotice={onNotice} onError={onError} />}

      <div className="card scn-care">
        <div className="scn-care-row">
          <div className="scn-care-item">
            <span className="scn-meter" aria-hidden><i style={{ width: `${items.length ? (scripted / items.length) * 100 : 0}%` }} /></span>
            <p><b>{t.scripts(scripted, items.length)}</b>{criticalOpen > 0 && <span> · {t.criticalOpen(criticalOpen)}</span>}</p>
            <button className="link" aria-expanded={showModules} onClick={() => setShowModules((v) => !v)}>{showModules ? t.hideModules : t.byModule}</button>
          </div>
          <div className={`scn-care-item${review.due ? ' due' : ''}`}>
            <Icon name={review.due ? 'alert' : 'clock'} size={15} />
            <p title={review.last?.notes || undefined}>
              <b>{review.due ? t.dueNow : t.review}</b>{' '}
              <span>
                {review.last ? t.lastReview(Math.max(0, Math.floor((now - review.last.at) / DAY_MS)), review.last.by) : t.never}{' '}
                {review.dueAt !== null && review.daysLeft !== null && t.nextReview(formatDmy(new Date(review.dueAt).toISOString().slice(0, 10), lang), review.daysLeft)}
              </span>
            </p>
            {!reviewing && <button className={review.due ? 'btn small' : 'link'} onClick={() => setReviewing(true)}>{t.markReviewed}</button>}
          </div>
        </div>
        {reviewing && (
          <div className="scn-review-form">
            <p className="hint">{t.reviewHint}</p>
            <textarea rows={2} aria-label={t.reviewNotes} placeholder={t.reviewNotes} value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} />
            <div className="btn-row">
              <button className="btn small" onClick={() => setReviewing(false)}>{t.cancel}</button>
              <button className="btn primary small" onClick={() => void saveReview()}><Icon name="check" size={13} /> {t.confirmReview}</button>
            </div>
          </div>
        )}
        {showModules && (
          <div className="scn-modules">
            <div className="card-head">
              <p className="hint">{t.coverageHint}</p>
              <div className="spacer" />
              <button className="btn small" onClick={() => { setModulesText(moduleNames.join('\n')); setEditingModules((v) => !v); }}><Icon name="edit" size={13} /> {t.editModules}</button>
            </div>
            {editingModules && (
              <div className="scn-modules-edit">
                <p className="hint">{t.modulesHint}</p>
                <textarea rows={8} aria-label={t.editModules} value={modulesText} onChange={(e) => setModulesText(e.target.value)} />
                <div className="btn-row">
                  <button className="btn small" onClick={() => setEditingModules(false)}>{t.cancel}</button>
                  <button className="btn primary small" onClick={() => void saveModules()}>{t.saveModules}</button>
                </div>
              </div>
            )}
            <div className="scn-map" role="group" aria-label={t.coverage}>
              {map.map((m) => {
                const on = module.toLowerCase() === m.module.toLowerCase();
                return (
                  <button
                    key={m.module}
                    className={`scn-mod ${m.state}${on ? ' on' : ''}`}
                    aria-pressed={on}
                    aria-label={[`${m.module}: ${t.moduleCount(m.scenarios, m.scripted)}`, m.criticalOpen > 0 ? t.criticalOpen(m.criticalOpen) : ''].filter(Boolean).join(', ')}
                    onClick={() => setModule(on ? '' : m.module)}
                  >
                    <b>{m.module}</b>
                    <span>{t.moduleCount(m.scenarios, m.scripted)}</span>
                    {m.criticalOpen > 0 && <span className="scn-mod-crit">{t.criticalOpen(m.criticalOpen)}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="scn-toolbar">
        <label className="search small">
          <Icon name="search" />
          <input placeholder={t.search} aria-label={t.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label={t.module} value={module} onChange={(e) => setModule(e.target.value)}>
          <option value="">{t.allModules}</option>
          {moduleNames.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select aria-label={t.priority} value={priority} onChange={(e) => setPriority(e.target.value as ScenarioPriority | '')}>
          <option value="">{t.allPriorities}</option>
          {SCENARIO_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[lang][p]}</option>)}
        </select>
        {filtered && <button className="link" onClick={() => { setQuery(''); setPriority(''); setModule(''); setResult(''); }}>{t.clear}</button>}
        <div className="spacer" />
        <span className="hint" role="status">{t.count(list.length, items.length)}</span>
      </div>
      {untranslated > 0 && translating > 0 && (
        <p className="rep-translating hint">
          <span className="spinner" /> {t.translating(untranslated)}
        </p>
      )}

      {items.length === 0 ? (
        <div className="card empty-state"><p>{t.empty}</p></div>
      ) : list.length === 0 ? (
        <div className="empty-msg">{t.noMatch}</div>
      ) : (
        SCENARIO_PRIORITIES.map((p) => {
          const group = list.filter((s) => s.priority === p);
          if (group.length === 0) return null;
          return (
            <section key={p} className="scn-group">
              <h3>{t.group[p]} <span>{group.length}</span></h3>
              <div className="card scn-list">
                {group.map((s) => (
                  <ScenarioRow
                    key={s.id}
                    scenario={s}
                    perf={perf}
                    open={open.has(s.id)}
                    armed={armed === s.id}
                    onToggle={() => toggle(s.id)}
                    onCheck={() => void check([s.id], perfWrites(s))}
                    onStop={() => stopCheck(s.id)}
                    site={site}
                    jira={jira}
                    onTicket={(issue) => ticket(s.id, issue)}
                    onEdit={() => setForm({ id: s.id, input: toInput(s) })}
                    onRemove={() => void remove(s)}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}

      {form && (
        <ScenarioForm
          heading={form.id ? t.editScenario : t.newScenario}
          initial={form.input}
          modules={moduleNames}
          onSubmit={save}
          onClose={() => setForm(null)}
        />
      )}
    </section>
  );
}
