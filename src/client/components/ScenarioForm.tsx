import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { COVERAGE_LABEL, KIND_LABEL, PRIORITY_LABEL } from '../../shared/scenarios';
import { HTTP_METHODS, SCENARIO_COVERAGE, SCENARIO_PRIORITIES, type HttpMethod, type ScenarioInput, type ScenarioRequest } from '../../shared/types';
import { useLang, useText } from '../i18n';
import { Icon } from './icons';
import { Kbd, MOD, useModalDialog } from './ui';

const TEXT = {
  es: {
    close: 'Cerrar', module: 'Módulo', title: 'Escenario', titlePh: 'p. ej. Abrir el detalle de una orden de trabajo',
    priority: 'Prioridad', kind: 'Tipo', coverage: 'Script de performance', script: 'Script (ruta o link)', scriptPh: 'jmeter/work-orders.jmx',
    goal: 'Por qué importa', goalPh: 'Qué pasa en el negocio si este flujo va lento o falla',
    preconditions: 'Precondiciones', preconditionsPh: 'Usuario, rol, tienda, datos que deben existir…',
    steps: 'Pasos del usuario', stepsHint: 'Uno por línea, en el lenguaje de quien usa la app.',
    requests: 'Llamadas a la API', addRequest: 'Agregar llamada', removeRequest: 'Quitar esta llamada',
    path: 'Ruta', pathPh: '/api/work-order-details/{workOrderId}', ms: 'ms', kb: 'KB', captured: 'Capturada',
    capturedHint: 'Desmárcala si la ruta es la esperada pero aún no se vio en el tráfico (flujos de escritura).',
    reqNotes: 'Parámetros, body…',
    testData: 'Datos de prueba', load: 'Carga esperada', loadPh: 'p. ej. 25 usuarios, 10 min, 5 s entre pasos',
    sla: 'SLA', slaPh: 'p. ej. p95 < 2 s', notes: 'Notas',
    save: 'guardar', cancelKey: 'cancelar', cancel: 'Cancelar', saving: 'Guardando…', saveScenario: 'Guardar escenario',
  },
  en: {
    close: 'Close', module: 'Module', title: 'Scenario', titlePh: 'e.g. Open a work order detail',
    priority: 'Priority', kind: 'Kind', coverage: 'Performance script', script: 'Script (path or link)', scriptPh: 'jmeter/work-orders.jmx',
    goal: 'Why it matters', goalPh: 'What happens to the business if this flow is slow or fails',
    preconditions: 'Preconditions', preconditionsPh: 'User, role, shop, data that must exist…',
    steps: 'User steps', stepsHint: 'One per line, in the words of whoever uses the app.',
    requests: 'API calls', addRequest: 'Add call', removeRequest: 'Remove this call',
    path: 'Path', pathPh: '/api/work-order-details/{workOrderId}', ms: 'ms', kb: 'KB', captured: 'Captured',
    capturedHint: 'Uncheck it when the path is the expected one but was not seen in the traffic yet (write flows).',
    reqNotes: 'Parameters, body…',
    testData: 'Test data', load: 'Expected load', loadPh: 'e.g. 25 users, 10 min, 5 s between steps',
    sla: 'SLA', slaPh: 'e.g. p95 < 2 s', notes: 'Notes',
    save: 'save', cancelKey: 'cancel', cancel: 'Cancel', saving: 'Saving…', saveScenario: 'Save scenario',
  },
};

export const emptyScenario = (module = ''): ScenarioInput => ({
  module, title: '', priority: 'high', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
  testData: '', load: '', sla: '', coverage: 'none', script: '', notes: '',
});

const emptyRequest = (): ScenarioRequest => ({ method: 'GET', path: '', notes: '', baselineMs: null, sizeKb: null, captured: true });
const toNumber = (value: string): number | null => (value.trim() === '' || !Number.isFinite(Number(value)) ? null : Math.max(0, Number(value)));

interface ScenarioFormProps {
  heading: string;
  initial: ScenarioInput;
  /** Modules to suggest. */
  modules: string[];
  onSubmit: (input: ScenarioInput) => Promise<boolean>;
  onClose: () => void;
}

/** Create or edit a scenario. */
export function ScenarioForm({ heading, initial, modules, onSubmit, onClose }: ScenarioFormProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const dialog = useModalDialog();
  const [draft, setDraft] = useState(initial);
  const [steps, setSteps] = useState(initial.steps.join('\n'));
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ScenarioInput>(key: K, value: ScenarioInput[K]): void => setDraft((d) => ({ ...d, [key]: value }));
  const setRequest = (i: number, patch: Partial<ScenarioRequest>): void =>
    set('requests', draft.requests.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    if (saving) return;
    setSaving(true);
    const input: ScenarioInput = {
      ...draft,
      steps: steps.split('\n').map((s) => s.trim()).filter(Boolean),
      requests: draft.requests.filter((r) => r.path.trim()),
    };
    const ok = await onSubmit(input);
    setSaving(false);
    if (ok) onClose();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      if (form.reportValidity()) void submit();
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="scenario-form-title" className="wide">
      <form onSubmit={submit} onKeyDown={onKeyDown}>
        <div className="dialog-head">
          <div>
            <h2 id="scenario-form-title">{heading}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="fgrid">
          <label className="f full">
            {t.title}
            <input required autoFocus placeholder={t.titlePh} value={draft.title} onChange={(e) => set('title', e.target.value)} />
          </label>
          <label className="f">
            {t.module}
            <input required list="scenario-modules" value={draft.module} onChange={(e) => set('module', e.target.value)} />
            <datalist id="scenario-modules">
              {modules.map((m) => <option key={m} value={m} />)}
            </datalist>
          </label>
          <label className="f">
            {t.priority}
            <select value={draft.priority} onChange={(e) => set('priority', e.target.value as ScenarioInput['priority'])}>
              {SCENARIO_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[lang][p]}</option>)}
            </select>
          </label>
          <label className="f">
            {t.kind}
            <select value={draft.kind} onChange={(e) => set('kind', e.target.value as ScenarioInput['kind'])}>
              {(['read', 'write'] as const).map((k) => <option key={k} value={k}>{KIND_LABEL[lang][k]}</option>)}
            </select>
          </label>
          <label className="f">
            {t.coverage}
            <select value={draft.coverage} onChange={(e) => set('coverage', e.target.value as ScenarioInput['coverage'])}>
              {SCENARIO_COVERAGE.map((c) => <option key={c} value={c}>{COVERAGE_LABEL[lang][c]}</option>)}
            </select>
          </label>
          <label className="f full">
            {t.goal}
            <textarea rows={2} placeholder={t.goalPh} value={draft.goal} onChange={(e) => set('goal', e.target.value)} />
          </label>
          <label className="f full">
            {t.preconditions}
            <textarea rows={2} placeholder={t.preconditionsPh} value={draft.preconditions} onChange={(e) => set('preconditions', e.target.value)} />
          </label>
          <label className="f full">
            {t.steps}
            <textarea rows={5} value={steps} onChange={(e) => setSteps(e.target.value)} />
            <span className="hint">{t.stepsHint}</span>
          </label>
        </div>

        <fieldset className="counts scn-requests">
          <legend>{t.requests}</legend>
          {draft.requests.map((r, i) => (
            <div key={i} className="scn-req-row">
              <select aria-label="HTTP" value={r.method} onChange={(e) => setRequest(i, { method: e.target.value as HttpMethod })}>
                {HTTP_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <input aria-label={t.path} placeholder={t.pathPh} value={r.path} onChange={(e) => setRequest(i, { path: e.target.value })} />
              <input aria-label={t.ms} placeholder={t.ms} inputMode="numeric" value={r.baselineMs ?? ''} onChange={(e) => setRequest(i, { baselineMs: toNumber(e.target.value) })} />
              <input aria-label={t.kb} placeholder={t.kb} inputMode="numeric" value={r.sizeKb ?? ''} onChange={(e) => setRequest(i, { sizeKb: toNumber(e.target.value) })} />
              <label className="scn-req-captured" title={t.capturedHint}>
                <input type="checkbox" checked={r.captured} onChange={(e) => setRequest(i, { captured: e.target.checked })} /> {t.captured}
              </label>
              <button type="button" className="icon-btn" aria-label={t.removeRequest} title={t.removeRequest} onClick={() => set('requests', draft.requests.filter((_, j) => j !== i))}>
                <Icon name="trash" size={15} />
              </button>
              <input className="scn-req-notes" aria-label={t.reqNotes} placeholder={t.reqNotes} value={r.notes} onChange={(e) => setRequest(i, { notes: e.target.value })} />
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => set('requests', [...draft.requests, emptyRequest()])}>
            <Icon name="plus" size={13} /> {t.addRequest}
          </button>
        </fieldset>

        <div className="fgrid" style={{ marginTop: 14 }}>
          <label className="f full">
            {t.testData}
            <textarea rows={2} value={draft.testData} onChange={(e) => set('testData', e.target.value)} />
          </label>
          <label className="f">
            {t.load}
            <input placeholder={t.loadPh} value={draft.load} onChange={(e) => set('load', e.target.value)} />
          </label>
          <label className="f">
            {t.sla}
            <input placeholder={t.slaPh} value={draft.sla} onChange={(e) => set('sla', e.target.value)} />
          </label>
          <label className="f full">
            {t.script}
            <input placeholder={t.scriptPh} value={draft.script} onChange={(e) => set('script', e.target.value)} />
          </label>
          <label className="f full">
            {t.notes}
            <textarea rows={2} value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
        </div>

        <div className="actions">
          <span className="hint shortcut-hint"><Kbd>{MOD}↵</Kbd> {t.save} · <Kbd>Esc</Kbd> {t.cancelKey}</span>
          <div className="spacer" />
          <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="btn primary" disabled={saving}>{saving ? t.saving : t.saveScenario}</button>
        </div>
      </form>
    </dialog>
  );
}
