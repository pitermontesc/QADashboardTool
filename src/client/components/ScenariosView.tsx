import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { formatDmy } from '../../shared/dates';
import {
  COVERAGE_LABEL, KIND_LABEL, PRIORITY_LABEL, SCENARIO_REVIEW_DAYS, coverageByModule, reviewStatus, scenarioIn, scenariosCsvRows, scenariosMarkdown, sortScenarios,
} from '../../shared/scenarios';
import { SCENARIO_COVERAGE, SCENARIO_PRIORITIES, type PerfState, type Scenario, type ScenarioCoverage, type ScenarioInput, type ScenarioPriority, type ScenariosState } from '../../shared/types';
import { api } from '../api';
import { csvCell, download } from '../exporters';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';
import { PerfCheckPanel } from './PerfCheckPanel';
import { ScenarioForm, emptyScenario } from './ScenarioForm';

const TEXT = {
  es: {
    title: 'Escenarios críticos',
    intro: 'Los flujos principales de la app bajo prueba, escritos para que cualquier QA los entienda y para escribir sus scripts de performance.',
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
    coverage: 'Cobertura por módulo',
    coverageHint: 'En rojo, los módulos sin escenarios; en ámbar, con escenarios sin script; en verde, todos con script. Pulsa uno para filtrar.',
    moduleCount: (n: number, scripted: number) => (n === 0 ? 'Sin escenarios' : `${n} ${n === 1 ? 'escenario' : 'escenarios'} · ${scripted} con script`),
    criticalOpen: (n: number) => `${n} crítico${n === 1 ? '' : 's'} sin script`,
    editModules: 'Editar módulos',
    modulesHint: 'Un módulo por línea: todos los que la app tiene, para ver cuáles faltan.',
    saveModules: 'Guardar módulos',
    search: 'Buscar escenarios…',
    allPriorities: 'Todas', allCoverage: 'Todos los scripts', allModules: 'Todos los módulos',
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
    goal: 'Por qué importa', preconditions: 'Precondiciones', steps: 'Pasos', requests: 'Llamadas a la API', testData: 'Datos de prueba',
    load: 'Carga', script: 'Script', notes: 'Notas', toCapture: 'por capturar',
    method: 'Método', path: 'Ruta', baseline: 'Referencia',
    edit: 'Editar', remove: 'Borrar', confirm: '¿Confirmar?', removed: 'Escenario borrado', saved: 'Escenario guardado',
    showDetails: 'Ver detalle', hideDetails: 'Ocultar detalle',
    translating: (n: number) => `Traduciendo ${n} ${n === 1 ? 'escenario' : 'escenarios'} al español con Claude… Mientras tanto se muestra el original.`,
  },
  en: {
    title: 'Critical scenarios',
    intro: 'The main flows of the app under test, written so any QA understands them, and to write their performance scripts.',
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
    coverage: 'Coverage by module',
    coverageHint: 'Red: modules without scenarios; amber: scenarios without a script; green: all scripted. Click one to filter.',
    moduleCount: (n: number, scripted: number) => (n === 0 ? 'No scenarios' : `${n} ${n === 1 ? 'scenario' : 'scenarios'} · ${scripted} scripted`),
    criticalOpen: (n: number) => `${n} critical without a script`,
    editModules: 'Edit modules',
    modulesHint: 'One module per line: every module the app has, to see which ones are missing.',
    saveModules: 'Save modules',
    search: 'Search scenarios…',
    allPriorities: 'All', allCoverage: 'All scripts', allModules: 'All modules',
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
    goal: 'Why it matters', preconditions: 'Preconditions', steps: 'Steps', requests: 'API calls', testData: 'Test data',
    load: 'Load', script: 'Script', notes: 'Notes', toCapture: 'to capture',
    method: 'Method', path: 'Path', baseline: 'Baseline',
    edit: 'Edit', remove: 'Delete', confirm: 'Confirm?', removed: 'Scenario deleted', saved: 'Scenario saved',
    showDetails: 'Show details', hideDetails: 'Hide details',
    translating: (n: number) => `Translating ${n} ${n === 1 ? 'scenario' : 'scenarios'} into English with Claude… The original is shown meanwhile.`,
  },
};

const PRIORITY_TONE: Record<ScenarioPriority, string> = { critical: 'bad', high: 'warn', medium: 'muted' };
const COVERAGE_TONE: Record<ScenarioCoverage, string> = { none: 'muted', 'in-progress': 'prog', scripted: 'ok' };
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
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

export function ScenariosView({ scenarios, translating, perf, onChange, onPerf, onNotice, onError }: ScenariosViewProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<ScenarioPriority | ''>('');
  const [coverage, setCoverage] = useState<ScenarioCoverage | ''>('');
  const [module, setModule] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<{ id: string | null; input: ScenarioInput } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const [editingModules, setEditingModules] = useState(false);
  const [modulesText, setModulesText] = useState('');
  const [armed, setArmed] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (armed === null) return;
    const timer = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(timer);
  }, [armed]);

  const status = reviewStatus(scenarios.reviews, now);
  // Each scenario in the app's language: as written, or its translation once Claude made it.
  const shown = useMemo(() => scenarios.items.map((s) => scenarioIn(s, lang)), [scenarios.items, lang]);
  const items = useMemo(() => shown.map((x) => x.scenario), [shown]);
  const untranslated = shown.filter((x) => x.pending).length;
  const map = useMemo(() => coverageByModule(items, scenarios.modules), [items, scenarios.modules]);
  const moduleNames = map.map((m) => m.module);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortScenarios(items).filter(
      (s) =>
        (!priority || s.priority === priority) &&
        (!coverage || s.coverage === coverage) &&
        (!module || s.module.trim().toLowerCase() === module.toLowerCase()) &&
        (!q || [s.title, s.module, s.goal, s.notes, ...s.steps, ...s.requests.map((r) => r.path)].join(' ').toLowerCase().includes(q)),
    );
  }, [items, query, priority, coverage, module]);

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
  const check = async (id: string): Promise<void> => {
    try {
      onPerf?.(await api.checkScenario(id));
    } catch (error) {
      fail(error);
    }
  };
  const stopCheck = async (): Promise<void> => {
    try {
      onPerf?.(await api.stopScenarioCheck());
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
      <div className="row section-head" style={{ marginTop: 0 }}>
        <div>
          <h2>{t.title}</h2>
          <p className="hint">{t.intro}</p>
        </div>
      </div>

      <div className={`card scn-review${status.due ? ' due' : ''}`}>
        <div className="scn-review-text">
          <h3>{t.review}</h3>
          <p className="hint">{t.reviewHint}</p>
          {status.last ? (
            <p>
              {t.lastReview(Math.max(0, Math.floor((now - status.last.at) / DAY_MS)), status.last.by)}{' '}
              {status.dueAt !== null && status.daysLeft !== null && t.nextReview(formatDmy(new Date(status.dueAt).toISOString().slice(0, 10), lang), status.daysLeft)}
            </p>
          ) : (
            <p>{t.never}</p>
          )}
          {status.due && <p className="scn-due"><Icon name="alert" size={14} /> {t.dueNow}</p>}
          {status.last?.notes && <p className="hint">“{status.last.notes}”</p>}
        </div>
        {reviewing ? (
          <div className="scn-review-form">
            <textarea rows={2} aria-label={t.reviewNotes} placeholder={t.reviewNotes} value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} />
            <div className="btn-row">
              <button className="btn" onClick={() => setReviewing(false)}>{t.cancel}</button>
              <button className="btn primary" onClick={() => void saveReview()}><Icon name="check" size={14} /> {t.confirmReview}</button>
            </div>
          </div>
        ) : (
          <button className={`btn${status.due ? ' primary' : ''}`} onClick={() => setReviewing(true)}>
            <Icon name="check" size={14} /> {t.markReviewed}
          </button>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3 className="title">{t.coverage}</h3>
            <p className="hint" style={{ margin: '2px 0 0' }}>{t.coverageHint}</p>
          </div>
          <div className="spacer" />
          <button className="btn small" onClick={() => { setModulesText(moduleNames.join('\n')); setEditingModules((v) => !v); }}>
            <Icon name="edit" size={13} /> {t.editModules}
          </button>
        </div>
        {editingModules && (
          <div className="scn-modules-edit">
            <p className="hint">{t.modulesHint}</p>
            <textarea rows={8} aria-label={t.editModules} value={modulesText} onChange={(e) => setModulesText(e.target.value)} />
            <div className="btn-row">
              <button className="btn" onClick={() => setEditingModules(false)}>{t.cancel}</button>
              <button className="btn primary" onClick={() => void saveModules()}>{t.saveModules}</button>
            </div>
          </div>
        )}
        <div className="scn-map">
          {map.map((m) => (
            <button
              key={m.module}
              className={`scn-mod ${m.state}${module.toLowerCase() === m.module.toLowerCase() ? ' on' : ''}`}
              aria-pressed={module.toLowerCase() === m.module.toLowerCase()}
              aria-label={[`${m.module}: ${t.moduleCount(m.scenarios, m.scripted)}`, m.criticalOpen > 0 ? t.criticalOpen(m.criticalOpen) : ''].filter(Boolean).join(', ')}
              onClick={() => setModule((current) => (current.toLowerCase() === m.module.toLowerCase() ? '' : m.module))}
            >
              <b>{m.module}</b>
              <span>{t.moduleCount(m.scenarios, m.scripted)}</span>
              {m.criticalOpen > 0 && <span className="scn-mod-crit">{t.criticalOpen(m.criticalOpen)}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="scn-toolbar">
        <label className="search small">
          <Icon name="search" />
          <input placeholder={t.search} aria-label={t.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as ScenarioPriority | '')}>
          <option value="">{t.allPriorities}</option>
          {SCENARIO_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[lang][p]}</option>)}
        </select>
        <select aria-label="Script" value={coverage} onChange={(e) => setCoverage(e.target.value as ScenarioCoverage | '')}>
          <option value="">{t.allCoverage}</option>
          {SCENARIO_COVERAGE.map((c) => <option key={c} value={c}>{COVERAGE_LABEL[lang][c]}</option>)}
        </select>
        <select aria-label="Module" value={module} onChange={(e) => setModule(e.target.value)}>
          <option value="">{t.allModules}</option>
          {moduleNames.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <div className="spacer" />
        <button className="btn small" onClick={exportMd} title={t.exportMdTitle} disabled={!scenarios.items.length}><Icon name="download" size={13} /> {t.exportMd}</button>
        <button className="btn small" onClick={exportCsv} title={t.exportCsvTitle} disabled={!scenarios.items.length}><Icon name="download" size={13} /> {t.exportCsv}</button>
        <button className="btn small" onClick={exportJson} title={t.exportJsonTitle} disabled={!scenarios.items.length}><Icon name="download" size={13} /> {t.exportJson}</button>
        <button className="btn small" onClick={() => fileInput.current?.click()} title={t.importTitle}><Icon name="up" size={13} /> {t.importJson}</button>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => void importFile(e)} />
        <button className="btn primary small" onClick={() => setForm({ id: null, input: emptyScenario(module) })}>
          <Icon name="plus" size={13} /> {t.newScenario}
        </button>
      </div>
      <p className="hint scn-count">{t.count(list.length, scenarios.items.length)}</p>
      {untranslated > 0 && translating > 0 && (
        <p className="rep-translating hint">
          <span className="spinner" /> {t.translating(untranslated)}
        </p>
      )}

      {scenarios.items.length === 0 ? (
        <div className="card empty-state"><p>{t.empty}</p></div>
      ) : list.length === 0 ? (
        <div className="empty-msg">{t.noMatch}</div>
      ) : (
        <div className="scn-list">
          {list.map((s) => {
            const expanded = open.has(s.id);
            return (
              <article key={s.id} className={`card scn${expanded ? ' open' : ''}`}>
                <button className="scn-head" aria-expanded={expanded} onClick={() => toggle(s.id)} title={expanded ? t.hideDetails : t.showDetails}>
                  <span className={`chip tone-${PRIORITY_TONE[s.priority]}`}>{PRIORITY_LABEL[lang][s.priority]}</span>
                  <span className="scn-title">
                    <b>{s.title}</b>
                    <span className="hint">{s.module} · {KIND_LABEL[lang][s.kind]} · {s.requests.length} API{s.sla ? ` · ${s.sla}` : ''}</span>
                  </span>
                  <span className={`chip tone-${COVERAGE_TONE[s.coverage]}`}>{COVERAGE_LABEL[lang][s.coverage]}</span>
                  <Icon name={expanded ? 'up' : 'down'} size={16} />
                </button>
                {expanded && (
                  <div className="scn-body">
                    {s.goal && <p><b>{t.goal}:</b> {s.goal}</p>}
                    {s.preconditions && <p><b>{t.preconditions}:</b> {s.preconditions}</p>}
                    {s.steps.length > 0 && (
                      <>
                        <h4>{t.steps}</h4>
                        <ol>{s.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
                      </>
                    )}
                    {s.requests.length > 0 && (
                      <>
                        <h4>{t.requests}</h4>
                        <div className="tablewrap">
                          <table className="scn-req">
                            <thead><tr><th>{t.method}</th><th>{t.path}</th><th>{t.baseline}</th><th>{t.notes}</th></tr></thead>
                            <tbody>
                              {s.requests.map((r, i) => (
                                <tr key={i} className={r.captured ? '' : 'pending'}>
                                  <td><code className={`http ${r.method.toLowerCase()}`}>{r.method}</code></td>
                                  <td><code>{r.path}</code>{!r.captured && <span className="chip tone-warn">{t.toCapture}</span>}</td>
                                  <td>{[r.baselineMs !== null ? `${r.baselineMs} ms` : '', r.sizeKb !== null ? `${r.sizeKb} KB` : ''].filter(Boolean).join(' · ') || '—'}</td>
                                  <td>{r.notes || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                    <dl className="scn-meta">
                      {s.testData && <><dt>{t.testData}</dt><dd>{s.testData}</dd></>}
                      {s.load && <><dt>{t.load}</dt><dd>{s.load}</dd></>}
                      {s.sla && <><dt>SLA</dt><dd>{s.sla}</dd></>}
                      {s.script && <><dt>{t.script}</dt><dd>{s.script}</dd></>}
                      {s.notes && <><dt>{t.notes}</dt><dd>{s.notes}</dd></>}
                    </dl>
                    {perf && <PerfCheckPanel scenario={s} perf={perf} onCheck={() => void check(s.id)} onStop={stopCheck} />}
                    <div className="btn-row">
                      <button className="btn small" onClick={() => setForm({ id: s.id, input: toInput(s) })}><Icon name="edit" size={13} /> {t.edit}</button>
                      <button className={`btn small${armed === s.id ? ' danger' : ''}`} onClick={() => void remove(s)}>
                        <Icon name="trash" size={13} /> {armed === s.id ? t.confirm : t.remove}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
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
