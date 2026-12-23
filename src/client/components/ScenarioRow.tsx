import { useState } from 'react';
import { dateTime, relativeTime } from '../../shared/dates';
import { formatMs, perfSummary, type PerfStatus } from '../../shared/perf';
import { COVERAGE_LABEL, KIND_LABEL } from '../../shared/scenarios';
import type { PerfSite, PerfState, Scenario } from '../../shared/types';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon, type IconName } from './icons';
import { PerfBar, PerfCheckPanel, StopButton, type PerfIssue, type PerfJira } from './PerfCheckPanel';

const TEXT = {
  es: {
    calls: (n: number) => `${n} ${n === 1 ? 'llamada' : 'llamadas'}`,
    status: { fail: (n: number) => `${n} ${n === 1 ? 'falla' : 'fallan'}`, slow: () => 'Lento', ok: () => 'Responde bien', problem: () => 'No se pudo', unchecked: () => 'Sin comprobar', none: () => '' } satisfies Record<PerfStatus, (n: number) => string>,
    checking: 'Comprobando…', waiting: 'En espera',
    slowest: 'Lo más lento', of: (limit: string) => `de ${limit}`,
    check: 'Comprobar', checkWrites: 'Comprobar…', checkOne: (title: string) => `Comprobar: ${title}`, stop: 'Detener', stopOne: (title: string) => `Detener: ${title}`, cancel: 'Quitar', cancelOne: (title: string) => `Quitar de la espera: ${title}`,
    whyWrites: 'Este flujo crea o cambia datos. Cuando su script esté terminado y el equipo apruebe correrlo, márcalo «Con script»: podrás comprobarlo desde aquí, confirmando cada vez.',
    whyNoScript: 'Todavía no tiene script. Cuando su script de JMeter esté en performance/ y lo marques «Con script», podrás comprobarlo desde aquí.',
    whyElsewhere: 'Su script no está en performance/, así que la app no puede correrlo.',
    flow: 'Qué hace el usuario', plan: 'Para la prueba de performance',
    goal: 'Por qué importa', preconditions: 'Precondiciones', steps: 'Pasos', requests: 'Llamadas a la API', testData: 'Datos de prueba',
    load: 'Carga', script: 'Script', notes: 'Notas', toCapture: 'por capturar',
    method: 'Método', path: 'Ruta', baseline: 'Referencia',
    edit: 'Editar', remove: 'Borrar', confirm: '¿Confirmar?',
  },
  en: {
    calls: (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`,
    status: { fail: (n: number) => `${n} failing`, slow: () => 'Slow', ok: () => 'Answers well', problem: () => 'Could not run', unchecked: () => 'Not checked', none: () => '' } satisfies Record<PerfStatus, (n: number) => string>,
    checking: 'Checking…', waiting: 'Waiting',
    slowest: 'Slowest', of: (limit: string) => `of ${limit}`,
    check: 'Check', checkWrites: 'Check…', checkOne: (title: string) => `Check: ${title}`, stop: 'Stop', stopOne: (title: string) => `Stop: ${title}`, cancel: 'Remove', cancelOne: (title: string) => `Take out of the line: ${title}`,
    whyWrites: 'This flow creates or changes data. When its script is finished and the team agrees to run it, mark it “Scripted”: then you can check it from here, confirming each time.',
    whyNoScript: 'It has no script yet. When its JMeter script is in performance/ and you mark it “Scripted”, you can check it from here.',
    whyElsewhere: 'Its script is not in performance/, so the app cannot run it.',
    flow: 'What the user does', plan: 'For the performance test',
    goal: 'Why it matters', preconditions: 'Preconditions', steps: 'Steps', requests: 'API calls', testData: 'Test data',
    load: 'Load', script: 'Script', notes: 'Notes', toCapture: 'to capture',
    method: 'Method', path: 'Path', baseline: 'Baseline',
    edit: 'Edit', remove: 'Delete', confirm: 'Confirm?',
  },
};

/** Icon and tone of each state: never the color alone. */
export const STATUS_LOOK: Record<PerfStatus, { icon: IconName; tone: string }> = {
  fail: { icon: 'close', tone: 'bad' }, slow: { icon: 'clock', tone: 'warn' }, problem: { icon: 'alert', tone: 'warn' },
  ok: { icon: 'check', tone: 'ok' }, unchecked: { icon: 'gauge', tone: 'prog' }, none: { icon: 'edit', tone: 'muted' },
};

interface ScenarioRowProps {
  scenario: Scenario;
  perf: PerfState | undefined;
  open: boolean;
  armed: boolean;
  onToggle: () => void;
  onCheck: () => void;
  onStop: () => Promise<void>;
  /** Where the next check runs. */
  site?: PerfSite;
  jira?: PerfJira;
  onTicket?: (issue: PerfIssue) => Promise<string>;
  onEdit: () => void;
  onRemove: () => void;
}

/** One scenario: how it answers at a glance, its check button, and the whole description when it is opened. */
export function ScenarioRow({ scenario: s, perf, open, armed, onToggle, onCheck, onStop, site = 'test', jira, onTicket, onEdit, onRemove }: ScenarioRowProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const { status, plan, limitMs, check, failing, worstMs } = perfSummary(s, perf);
  const running = perf?.running?.scenarioId === s.id;
  const waiting = perf?.waiting.includes(s.id) ?? false;
  const look = STATUS_LOOK[status];

  return (
    <article className={`scn${open ? ' open' : ''}${plan ? '' : ' quiet'}`} id={`scenario-${s.id}`}>
      <div className="scn-row">
        <button className="scn-head" aria-expanded={open} onClick={onToggle}>
          <Icon name="chevron" size={15} />
          <span className="scn-title">
            <b>{s.title}</b>
            <span className="hint">{s.module} · {KIND_LABEL[lang][s.kind]} · {t.calls(s.requests.length)}</span>
          </span>
          {worstMs !== null && (
            <span className="scn-worst">
              <span><span className="hint">{t.slowest}</span> <b>{formatMs(worstMs, lang)}</b> <span className="hint">{t.of(formatMs(limitMs, lang))}</span></span>
              <PerfBar value={worstMs} limit={limitMs} scale={Math.max(limitMs, worstMs)} tone={worstMs > limitMs ? 'warn' : 'ok'} />
            </span>
          )}
          <span className="scn-state">
            {running ? (
              <span className="chip tone-prog"><span className="spinner" /> {t.checking}</span>
            ) : waiting ? (
              <span className="chip tone-muted"><Icon name="clock" size={12} /> {t.waiting}</span>
            ) : plan && perf ? (
              <span className={`chip tone-${look.tone}`}><Icon name={look.icon} size={12} /> {t.status[status](failing)}</span>
            ) : (
              <span className="scn-coverage">{COVERAGE_LABEL[lang][s.coverage]}</span>
            )}
            {check && !running && !waiting && <span className="hint" title={dateTime(check.finishedAt, lang)}>{relativeTime(check.finishedAt, now, lang)}</span>}
          </span>
        </button>
        <span className="scn-act">
          {/* Open, the panel below has its own button. One that writes is checked from there, where it is confirmed. */}
          {plan && perf && !open && (running ? (
            <StopButton label={t.stop} name={t.stopOne(s.title)} onStop={onStop} />
          ) : waiting ? (
            <button className="btn small" aria-label={t.cancelOne(s.title)} onClick={() => void onStop().catch(() => undefined)}><Icon name="close" size={13} /> {t.cancel}</button>
          ) : (
            <button className="btn small" aria-label={t.checkOne(s.title)} onClick={s.kind === 'write' ? onToggle : onCheck}><Icon name="gauge" size={13} /> {s.kind === 'write' ? t.checkWrites : t.check}</button>
          ))}
        </span>
      </div>
      {open && (
        <div className="scn-body">
          {perf && (plan ? (
            <PerfCheckPanel scenario={s} perf={perf} site={site} jira={jira} onCheck={onCheck} onStop={onStop} onTicket={onTicket} />
          ) : (
            <p className="scn-why hint"><Icon name="gauge" size={14} /> {s.kind === 'write' && s.coverage !== 'scripted' ? t.whyWrites : s.coverage === 'scripted' ? t.whyElsewhere : t.whyNoScript}</p>
          ))}
          <Details scenario={s} callsOpen={check === null} />
          <div className="btn-row">
            <button className="btn small" onClick={onEdit}><Icon name="edit" size={13} /> {t.edit}</button>
            <button className={`btn small${armed ? ' danger' : ''}`} onClick={onRemove}><Icon name="trash" size={13} /> {armed ? t.confirm : t.remove}</button>
          </div>
        </div>
      )}
    </article>
  );
}

/** What the scenario says. Its calls start closed when a check already lists them above. */
function Details({ scenario: s, callsOpen }: { scenario: Scenario; callsOpen: boolean }) {
  const t = useText(TEXT);
  const [calls, setCalls] = useState(callsOpen);
  const plan = [[t.testData, s.testData], [t.load, s.load], ['SLA', s.sla], [t.script, s.script], [t.notes, s.notes]].filter(([, text]) => text);
  const flow = s.goal || s.preconditions || s.steps.length > 0;
  return (
    <>
      {(flow || plan.length > 0) && (
        <div className="scn-cols">
          {flow && (
            <div>
              <h4>{t.flow}</h4>
              {s.goal && <p><b>{t.goal}:</b> {s.goal}</p>}
              {s.preconditions && <p><b>{t.preconditions}:</b> {s.preconditions}</p>}
              {s.steps.length > 0 && <ol aria-label={t.steps}>{s.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
            </div>
          )}
          {plan.length > 0 && (
            <div>
              <h4>{t.plan}</h4>
              <dl className="scn-meta">{plan.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
            </div>
          )}
        </div>
      )}
      {s.requests.length > 0 && (
        <div className="scn-calls">
          <button className="scn-more" aria-expanded={calls} onClick={() => setCalls((v) => !v)}><Icon name="chevron" size={14} /> {t.requests} <span className="hint">{s.requests.length}</span></button>
          {calls && (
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
          )}
        </div>
      )}
    </>
  );
}
