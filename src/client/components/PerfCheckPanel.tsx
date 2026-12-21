import { useState, type CSSProperties } from 'react';
import { dateTime, relativeTime } from '../../shared/dates';
import { formatMs, isSlow, perfChange, perfSummary } from '../../shared/perf';
import type { PerfCall, PerfProblem, PerfState, Scenario } from '../../shared/types';
import { copyText } from '../clipboard';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';

/** Calls shown before "Show all": the failing ones and the slowest. */
const SHOWN_CALLS = 6;

const TEXT = {
  es: {
    title: 'Comprobación con 1 usuario',
    hint: 'Corre el script de este escenario con 1 usuario durante 1 minuto, después de comprobar el inicio de sesión. Dice si cada llamada responde y cuánto tarda. Solo lee y no es una prueba de carga.',
    hintWrites: 'Corre el script de este escenario una vez con 1 usuario, después de comprobar el inicio de sesión, y dice si cada llamada responde y cuánto tarda. Escribe en el ambiente de prueba: lo confirmas cada vez, y la comprobación de todos nunca lo incluye.',
    runOnce: 'Comprobar una vez con 1 usuario',
    confirmTitle: 'Esta comprobación escribe en el ambiente de prueba',
    confirmText: 'El script hace una vez, con 1 usuario, lo que hace este escenario, y lo que crea o cambia se queda ahí: la app no lo deshace.',
    confirmData: 'Datos de prueba', confirmRun: 'Correrlo una vez', confirmCancel: 'Cancelar',
    run: 'Comprobar con 1 usuario', again: 'Comprobar otra vez', stop: 'Detener', stopping: 'Deteniendo…', cancel: 'Quitar de la espera',
    running: 'Comprobando… Puedes seguir usando la app.',
    waiting: 'Esperando su turno: se comprueba un escenario a la vez.',
    ok: (n: number) => (n === 1 ? 'La llamada responde' : `Las ${n} llamadas responden`),
    bad: (bad: number, n: number) => `${bad} de ${n} ${n === 1 ? 'llamada' : 'llamadas'} ${bad === 1 ? 'falla' : 'fallan'}`,
    inTime: (limit: string) => `todo en menos de ${limit}`,
    slow: (n: number, limit: string) => `${n} ${n === 1 ? 'pasó' : 'pasaron'} de ${limit}`,
    at: (ago: string) => `Comprobado ${ago}`,
    call: 'Llamada', median: 'Mediana', max: 'Máximo', change: 'Frente a la referencia', size: 'Tamaño', fails: 'Falla', over: 'Lenta',
    scale: (limit: string) => `límite ${limit}`,
    bar: (median: number, max: number, limit: number) => `Mediana ${median} ms · máximo ${max} ms · límite ${limit} ms`,
    reference: (ms: number) => `Referencia: ${ms} ms`,
    same: 'Parecido', faster: (p: number) => `${p} % más rápida`, slower: (p: number) => `${p} % más lenta`,
    failed: (bad: number, n: number) => `Falló ${bad} de ${n} ${n === 1 ? 'vez' : 'veces'}`,
    legend: 'Barra: mediana. Marca: la respuesta más lenta.',
    all: (n: number) => `Ver las ${n} llamadas`, less: 'Ver menos',
    notRun: 'No se pudo comprobar.', old: 'Este es el resultado anterior.', copy: 'Copiar', copied: 'Copiado',
    problem: {
      'no-folder': { text: 'No se encontró la carpeta performance/ con los scripts. Son de un repositorio privado: pide acceso y descárgala en la carpeta de este proyecto.' },
      'no-python': { text: 'Falta Python 3. Instálalo desde Terminal y vuelve a intentarlo:', command: 'xcode-select --install' },
      'no-jmeter': { text: 'Falta JMeter. Instálalo desde Terminal y vuelve a intentarlo:', command: 'brew install jmeter' },
      'no-users': { text: 'Falta el usuario de prueba. Crea performance/work-orders/users.csv como users.csv.example, que está al lado, y escribe en él un usuario de prueba.' },
      'bad-users': { text: 'El archivo performance/work-orders/users.csv no tiene el formato correcto: la primera línea es username,password y cada usuario va en su línea, con una sola coma.' },
      'no-data': { text: 'El archivo de datos de este script está vacío: agrega al menos una línea.' },
      'unknown-plan': { text: 'Este script no está en la lista de los que se pueden comprobar, o tu copia de performance/ es antigua: actualízala.' },
      'sign-in': { text: 'El inicio de sesión falla, así que el script no se corrió: insistir podría bloquear al usuario de prueba. Revisa el usuario y la contraseña en performance/work-orders/users.csv.' },
      timeout: { text: 'Tardó demasiado y se detuvo. Comprueba que el ambiente de prueba responde e inténtalo otra vez.' },
      failed: { text: 'El script terminó con un error. Comprueba que tu copia de performance/ está actualizada e inténtalo otra vez.' },
      blocked: { text: 'Los scripts todavía no corren este desde la app: lo que hace no se puede deshacer y el equipo no lo ha aprobado. Si ya lo aprobó, actualiza tu copia de performance/.' },
      writes: { text: 'Este script escribe en el ambiente de prueba, pero su escenario es de lectura, así que no se corrió. Cambia el tipo del escenario a Escritura: así confirmas cada comprobación.' },
    } satisfies Record<PerfProblem, { text: string; command?: string }> as Record<PerfProblem, { text: string; command?: string }>,
  },
  en: {
    title: '1-user check',
    hint: 'Runs this scenario\'s script with 1 user for 1 minute, after checking sign-in. It tells whether every call answers and how long it takes. It only reads, and it is not a load test.',
    hintWrites: 'Runs this scenario\'s script once with 1 user, after checking sign-in, and tells whether every call answers and how long it takes. It writes on the test environment: you confirm each time, and Check all never includes it.',
    runOnce: 'Check once with 1 user',
    confirmTitle: 'This check writes on the test environment',
    confirmText: 'The script does what this scenario does once, with 1 user, and what it creates or changes stays there: the app does not undo it.',
    confirmData: 'Test data', confirmRun: 'Run it once', confirmCancel: 'Cancel',
    run: 'Check with 1 user', again: 'Check again', stop: 'Stop', stopping: 'Stopping…', cancel: 'Take out of the line',
    running: 'Checking… You can keep using the app.',
    waiting: 'Waiting for its turn: scenarios are checked one at a time.',
    ok: (n: number) => (n === 1 ? 'The call answers' : `All ${n} calls answer`),
    bad: (bad: number, n: number) => `${bad} of ${n} ${n === 1 ? 'call' : 'calls'} ${bad === 1 ? 'fails' : 'fail'}`,
    inTime: (limit: string) => `all in under ${limit}`,
    slow: (n: number, limit: string) => `${n} went over ${limit}`,
    at: (ago: string) => `Checked ${ago}`,
    call: 'Call', median: 'Median', max: 'Max', change: 'Against baseline', size: 'Size', fails: 'Fails', over: 'Slow',
    scale: (limit: string) => `limit ${limit}`,
    bar: (median: number, max: number, limit: number) => `Median ${median} ms · max ${max} ms · limit ${limit} ms`,
    reference: (ms: number) => `Baseline: ${ms} ms`,
    same: 'Similar', faster: (p: number) => `${p}% faster`, slower: (p: number) => `${p}% slower`,
    failed: (bad: number, n: number) => `Failed ${bad} of ${n} ${n === 1 ? 'time' : 'times'}`,
    legend: 'Bar: median. Mark: the slowest answer.',
    all: (n: number) => `Show all ${n} calls`, less: 'Show less',
    notRun: 'It could not be checked.', old: 'This is the previous result.', copy: 'Copy', copied: 'Copied',
    problem: {
      'no-folder': { text: 'The performance/ folder with the scripts was not found. They are in a private repository: ask for access and download it into this project\'s folder.' },
      'no-python': { text: 'Python 3 is missing. Install it from Terminal and try again:', command: 'xcode-select --install' },
      'no-jmeter': { text: 'JMeter is missing. Install it from Terminal and try again:', command: 'brew install jmeter' },
      'no-users': { text: 'The test user is missing. Create performance/work-orders/users.csv like users.csv.example, next to it, and write a test user in it.' },
      'bad-users': { text: 'The file performance/work-orders/users.csv is not in the right format: the first line is username,password and each user goes on its own line, with a single comma.' },
      'no-data': { text: 'This script\'s data file is empty: add at least one line.' },
      'unknown-plan': { text: 'This script is not in the list of those that can be checked, or your copy of performance/ is old: update it.' },
      'sign-in': { text: 'Sign-in fails, so the script was not run: insisting could lock the test user. Check the username and the password in performance/work-orders/users.csv.' },
      timeout: { text: 'It took too long and was stopped. Check that the test environment answers and try again.' },
      failed: { text: 'The script ended with an error. Check that your copy of performance/ is up to date and try again.' },
      blocked: { text: 'The scripts do not run this one from the app yet: what it does cannot be undone, and the team has not agreed to it. If they have since, update your copy of performance/.' },
      writes: { text: 'This script writes on the test environment, but its scenario is a read one, so it was not run. Change the scenario\'s type to Write: then you confirm each check.' },
    } satisfies Record<PerfProblem, { text: string; command?: string }> as Record<PerfProblem, { text: string; command?: string }>,
  },
};

/** Failing calls first, then the slowest. */
const byInterest = (a: PerfCall, b: PerfCall): number => Number(b.failed > 0) - Number(a.failed > 0) || b.medianMs - a.medianMs;

interface PerfCheckPanelProps {
  scenario: Scenario;
  perf: PerfState;
  onCheck: () => void;
  onStop: () => Promise<void>;
}

/**
 * Runs the scenario's script with 1 user and shows the last result. Nothing for a scenario that cannot be checked.
 * One that writes on the test environment runs only once the QA confirms it, each time.
 */
export function PerfCheckPanel({ scenario, perf, onCheck, onStop }: PerfCheckPanelProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const [all, setAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { plan, writes, limitMs, check, problem, failing, slow, worstMs } = perfSummary(scenario, perf);
  if (!plan) return null;
  const running = perf.running?.scenarioId === scenario.id;
  const waiting = perf.waiting.includes(scenario.id);
  const calls = check ? [...check.calls].sort(byInterest) : [];
  const shown = calls.slice(0, all ? undefined : Math.max(SHOWN_CALLS, failing));
  const limit = formatMs(limitMs, lang);
  // Every bar has the same scale, so the limit is at the same place in all of them.
  const scale = Math.max(limitMs, worstMs ?? 0);
  const tone = failing ? 'bad' : slow ? 'warn' : 'ok';

  return (
    <section className="perf" aria-label={t.title}>
      <div className="perf-top">
        {check ? (
          <div className="perf-verdict">
            <span className={`perf-badge tone-${tone}`}><Icon name={failing ? 'close' : slow ? 'clock' : 'check'} size={16} /></span>
            <div>
              <p>
                <b>{failing ? t.bad(failing, calls.length) : t.ok(calls.length)}</b>
                {(slow > 0 || failing === 0) && <span>{slow > 0 ? t.slow(slow, limit) : t.inTime(limit)}</span>}
              </p>
              <p className="hint" title={dateTime(check.finishedAt, lang)}>{t.title} · {t.at(relativeTime(check.finishedAt, now, lang))}</p>
            </div>
          </div>
        ) : (
          <div className="perf-intro">
            <b>{t.title}</b>
            <p className="hint">{writes ? t.hintWrites : t.hint}</p>
          </div>
        )}
        {running || waiting ? (
          <StopButton label={running ? t.stop : t.cancel} onStop={onStop} />
        ) : (
          !confirming && (
            <button className={`btn small${check ? '' : ' primary'}`} onClick={writes ? () => setConfirming(true) : onCheck}>
              <Icon name="gauge" size={13} /> {check ? t.again : writes ? t.runOnce : t.run}
            </button>
          )
        )}
      </div>
      {confirming && !running && !waiting && (
        <div className="perf-confirm" role="alertdialog" aria-label={t.confirmTitle}>
          <p><Icon name="alert" size={15} /> <b>{t.confirmTitle}</b></p>
          <p>{t.confirmText}</p>
          {scenario.testData && <p className="hint"><b>{t.confirmData}:</b> {scenario.testData}</p>}
          <div className="btn-row">
            <button className="btn small primary" onClick={() => { setConfirming(false); onCheck(); }}>{t.confirmRun}</button>
            <button className="btn small" onClick={() => setConfirming(false)}>{t.confirmCancel}</button>
          </div>
        </div>
      )}
      {/* The banner on top has the progress bar. */}
      {running && <p className="perf-waiting hint" role="status"><span className="spinner" /> {t.running}</p>}
      {waiting && <p className="perf-waiting hint" role="status"><Icon name="clock" size={14} /> {t.waiting}</p>}
      {!running && !waiting && problem && <PerfProblemNote code={problem} after={check ? t.old : undefined} />}
      {check && (
        <>
          <div className="tablewrap">
            <table className="scn-req perf-calls">
              <thead>
                <tr>
                  <th>{t.call}</th>
                  <th className="perf-bar-head" aria-hidden><span style={{ left: `${(limitMs / scale) * 100}%` }} className={limitMs / scale > 0.5 ? 'end' : ''}>{t.scale(limit)}</span></th>
                  <th>{t.median}</th><th>{t.max}</th><th>{t.change}</th><th>{t.size}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.name}>
                    <td>
                      <CallName name={c.name} />
                      {c.failed > 0 ? <span className="chip tone-bad">{t.fails}</span> : isSlow(c, limitMs) && <span className="chip tone-warn">{t.over}</span>}
                      {c.failed > 0 && <span className="perf-why">{t.failed(c.failed, c.times)}. <code>{c.why}</code></span>}
                    </td>
                    <td className="perf-bar-cell" aria-hidden title={t.bar(c.medianMs, c.maxMs, limitMs)}>
                      <PerfBar value={c.medianMs} max={c.maxMs} limit={limitMs} scale={scale} tone={c.failed > 0 ? 'bad' : isSlow(c, limitMs) ? 'warn' : 'ok'} />
                    </td>
                    <td>{c.medianMs} ms</td>
                    <td>{c.maxMs} ms</td>
                    <td title={c.referenceMs === null ? undefined : t.reference(c.referenceMs)}><Change call={c} /></td>
                    <td>{c.kb} KB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="perf-foot">
            {calls.length > Math.max(SHOWN_CALLS, failing) && <button className="link" onClick={() => setAll((v) => !v)}>{all ? t.less : t.all(calls.length)}</button>}
            <span className="hint">{t.legend}</span>
          </div>
        </>
      )}
    </section>
  );
}

/** "GET /api/parts/ (first page)": the method as a badge, the rest as written. */
export function CallName({ name }: { name: string }) {
  const space = name.indexOf(' ');
  const method = name.slice(0, space);
  return <code className="perf-name"><span className={`http ${method.toLowerCase()}`}>{method}</span>{name.slice(space)}</code>;
}

/** A time against its limit: the bar is the median (or the only value), the mark is the slowest answer. */
export function PerfBar({ value, max, limit, scale, tone }: { value: number; max?: number; limit: number; scale: number; tone: 'ok' | 'warn' | 'bad' }) {
  const at = (ms: number): string => `${Math.min(100, (ms / scale) * 100)}%`;
  return (
    <span className={`perf-bar ${tone}`} style={{ '--v': at(value), '--m': at(max ?? value), '--l': at(limit) } as CSSProperties}>
      <i />{max !== undefined && <b />}{limit < scale && <u />}
    </span>
  );
}

function Change({ call }: { call: PerfCall }) {
  const t = useText(TEXT);
  const change = perfChange(call);
  // The time of an answer that failed says nothing.
  if (change === null || call.failed > 0) return <span className="hint">—</span>;
  if (change === 0) return <span className="hint">{t.same}</span>;
  return <span className={change > 0 ? 'perf-slower' : ''}>{change > 0 ? '↑ ' : '↓ '}{change > 0 ? t.slower(change) : t.faster(-change)}</span>;
}

/** Why a check could not run and how to fix it, with the command to copy when there is one. */
export function PerfProblemNote({ code, after }: { code: PerfProblem; after?: string }) {
  const t = useText(TEXT);
  const [copied, setCopied] = useState(false);
  const { text, command } = t.problem[code];
  return (
    <div className="perf-problem" role="alert">
      <Icon name="alert" size={16} />
      <div>
        <p><b>{t.notRun}</b> {text}</p>
        {command && (
          <p className="perf-command">
            <code>{command}</code>
            <button className="btn small" onClick={() => void copyText(command).then(setCopied)}><Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? t.copied : t.copy}</button>
          </p>
        )}
        {after && <p className="hint">{after}</p>}
      </div>
    </div>
  );
}

/** Stopping takes a moment: JMeter has to end and delete what it was writing. */
export function StopButton({ label, name, onStop }: { label: string; name?: string; onStop: () => Promise<void> }) {
  const t = useText(TEXT);
  const [stopping, setStopping] = useState(false);
  return (
    <button className="btn small" aria-label={stopping ? undefined : name} disabled={stopping} onClick={() => { setStopping(true); void onStop().catch(() => setStopping(false)); }}>
      <Icon name="close" size={13} /> {stopping ? t.stopping : label}
    </button>
  );
}
