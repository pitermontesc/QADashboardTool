import { useState } from 'react';
import { dateTime } from '../../shared/dates';
import { PERF_SLA_MS, perfPlan } from '../../shared/scenarios';
import type { PerfCall, PerfProblem, PerfState, Scenario } from '../../shared/types';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';

/** Calls shown before "Show all": the failing ones and the slowest. */
const SHOWN_CALLS = 6;

const TEXT = {
  es: {
    title: 'Comprobación con 1 usuario',
    hint: 'Corre el script de JMeter de este escenario con 1 usuario durante 1 minuto, después de comprobar el inicio de sesión: dice si cada llamada responde y cuánto tarda. Solo lee y no es una prueba de carga.',
    run: 'Comprobar con 1 usuario', again: 'Comprobar otra vez', stop: 'Detener', stopping: 'Deteniendo…',
    running: (time: string, about: string) => `Comprobando… ${time} de unos ${about}. Puedes seguir usando la app.`,
    busy: 'Se está comprobando otro escenario: espera a que termine',
    ok: (n: number) => (n === 1 ? 'La llamada responde' : `Las ${n} llamadas responden`),
    bad: (bad: number, n: number) => `${bad} de ${n} ${bad === 1 ? 'llamada falla' : 'llamadas fallan'}`,
    slow: (n: number) => `${n} ${n === 1 ? 'pasó' : 'pasaron'} de ${PERF_SLA_MS / 1000} s`,
    at: (when: string) => `Última comprobación: ${when}`,
    call: 'Llamada', median: 'Mediana', max: 'Máximo', reference: 'Referencia', size: 'Tamaño', fails: 'Falla', over: 'Lenta',
    failed: (bad: number, n: number) => `Falló ${bad} de ${n} ${n === 1 ? 'vez' : 'veces'}`,
    all: (n: number) => `Ver las ${n} llamadas`, less: 'Ver menos',
    notRun: 'No se pudo comprobar.',
    problem: {
      'no-folder': 'No se encontró la carpeta performance/ con los scripts. Son de un repositorio privado: pide acceso y descárgala en la carpeta de este proyecto.',
      'no-python': 'Falta Python 3. En Terminal: xcode-select --install',
      'no-jmeter': 'Falta JMeter. En Terminal: brew install jmeter',
      'no-users': 'Falta el usuario de prueba. Crea performance/work-orders/users.csv como users.csv.example, que está al lado, y escribe en él un usuario de prueba.',
      'bad-users': 'El archivo performance/work-orders/users.csv no tiene el formato correcto: la primera línea es username,password y cada usuario va en su línea, con una sola coma.',
      'no-data': 'El archivo de datos de este script está vacío: agrega al menos una línea.',
      'unknown-plan': 'Este script no está en la lista de los que se pueden comprobar, o tu copia de performance/ es antigua: actualízala.',
      'sign-in': 'El inicio de sesión falla, así que el script no se corrió: insistir podría bloquear al usuario de prueba. Revisa el usuario y la contraseña en performance/work-orders/users.csv.',
      timeout: 'Tardó demasiado y se detuvo. Comprueba que el ambiente de prueba responde e inténtalo otra vez.',
      failed: 'El script terminó con un error. Comprueba que tu copia de performance/ está actualizada e inténtalo otra vez.',
    } satisfies Record<PerfProblem, string>,
  },
  en: {
    title: '1-user check',
    hint: 'Runs this scenario\'s JMeter script with 1 user for 1 minute, after checking sign-in: it tells whether every call answers and how long it takes. It only reads, and it is not a load test.',
    run: 'Check with 1 user', again: 'Check again', stop: 'Stop', stopping: 'Stopping…',
    running: (time: string, about: string) => `Checking… ${time} of about ${about}. You can keep using the app.`,
    busy: 'Another scenario is being checked: wait for it to finish',
    ok: (n: number) => (n === 1 ? 'The call answers' : `All ${n} calls answer`),
    bad: (bad: number, n: number) => `${bad} of ${n} ${n === 1 ? 'call' : 'calls'} ${bad === 1 ? 'fails' : 'fail'}`,
    slow: (n: number) => `${n} went over ${PERF_SLA_MS / 1000} s`,
    at: (when: string) => `Last check: ${when}`,
    call: 'Call', median: 'Median', max: 'Max', reference: 'Baseline', size: 'Size', fails: 'Fails', over: 'Slow',
    failed: (bad: number, n: number) => `Failed ${bad} of ${n} ${n === 1 ? 'time' : 'times'}`,
    all: (n: number) => `Show all ${n} calls`, less: 'Show less',
    notRun: 'It could not be checked.',
    problem: {
      'no-folder': 'The performance/ folder with the scripts was not found. They are in a private repository: ask for access and download it into this project\'s folder.',
      'no-python': 'Python 3 is missing. In Terminal: xcode-select --install',
      'no-jmeter': 'JMeter is missing. In Terminal: brew install jmeter',
      'no-users': 'The test user is missing. Create performance/work-orders/users.csv like users.csv.example, next to it, and write a test user in it.',
      'bad-users': 'The file performance/work-orders/users.csv is not in the right format: the first line is username,password and each user goes on its own line, with a single comma.',
      'no-data': 'This script\'s data file is empty: add at least one line.',
      'unknown-plan': 'This script is not in the list of those that can be checked, or your copy of performance/ is old: update it.',
      'sign-in': 'Sign-in fails, so the script was not run: insisting could lock the test user. Check the username and the password in performance/work-orders/users.csv.',
      timeout: 'It took too long and was stopped. Check that the test environment answers and try again.',
      failed: 'The script ended with an error. Check that your copy of performance/ is up to date and try again.',
    } satisfies Record<PerfProblem, string>,
  },
};

const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
/** Failing calls first, then the slowest. */
const byInterest = (a: PerfCall, b: PerfCall): number => Number(b.failed > 0) - Number(a.failed > 0) || b.medianMs - a.medianMs;

interface PerfCheckPanelProps {
  scenario: Scenario;
  perf: PerfState;
  onCheck: () => void;
  onStop: () => Promise<void>;
}

/** Runs the scenario's script with 1 user and shows the last result. Nothing for a scenario that cannot be checked. */
export function PerfCheckPanel({ scenario, perf, onCheck, onStop }: PerfCheckPanelProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const [all, setAll] = useState(false);
  const plan = perfPlan(scenario);
  if (!plan) return null;
  const running = perf.running?.scenarioId === scenario.id ? perf.running : null;
  const problem = perf.problem?.scenarioId === scenario.id ? perf.problem.code : null;
  const saved = perf.checks[scenario.id];
  const last = saved?.plan === plan ? saved : null;
  const calls = last ? [...last.calls].sort(byInterest) : [];
  const failing = calls.filter((c) => c.failed > 0).length;
  const slow = calls.filter((c) => c.failed === 0 && c.maxMs > PERF_SLA_MS).length;

  return (
    <section className="perf" aria-label={t.title}>
      <h4>{t.title}</h4>
      <p className="hint">{t.hint}</p>
      {running ? (
        <Running startedAt={running.startedAt} about={plan === 'login' ? '1:10' : '2:20'} onStop={onStop} />
      ) : (
        <button className="btn small" disabled={perf.running !== null} title={perf.running ? t.busy : undefined} onClick={onCheck}>
          <Icon name="gauge" size={13} /> {last ? t.again : t.run}
        </button>
      )}
      {!running && problem && (
        <p className="perf-problem" role="alert"><Icon name="alert" size={14} /> <span><b>{t.notRun}</b> {t.problem[problem]}</span></p>
      )}
      {last && (
        <>
          <p className="perf-result">
            <span className={`chip tone-${failing ? 'bad' : 'ok'}`}>{failing ? t.bad(failing, calls.length) : t.ok(calls.length)}</span>
            {slow > 0 && <span className="chip tone-warn">{t.slow(slow)}</span>}
            <span className="hint">{t.at(dateTime(last.finishedAt, lang))}</span>
          </p>
          <div className="tablewrap">
            <table className="scn-req perf-calls">
              <thead><tr><th>{t.call}</th><th>{t.median}</th><th>{t.max}</th><th>{t.reference}</th><th>{t.size}</th></tr></thead>
              <tbody>
                {calls.slice(0, all ? undefined : Math.max(SHOWN_CALLS, failing)).map((c) => (
                  <tr key={c.name}>
                    <td>
                      <code>{c.name}</code>
                      {c.failed > 0 ? <span className="chip tone-bad">{t.fails}</span> : c.maxMs > PERF_SLA_MS && <span className="chip tone-warn">{t.over}</span>}
                      {c.failed > 0 && <span className="perf-why">{t.failed(c.failed, c.times)}. <code>{c.why}</code></span>}
                    </td>
                    <td>{c.medianMs} ms</td>
                    <td>{c.maxMs} ms</td>
                    <td>{c.referenceMs === null ? '—' : `${c.referenceMs} ms`}</td>
                    <td>{c.kb} KB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {calls.length > Math.max(SHOWN_CALLS, failing) && (
            <button className="btn small" onClick={() => setAll((v) => !v)}>{all ? t.less : t.all(calls.length)}</button>
          )}
        </>
      )}
    </section>
  );
}

/** The time goes on by itself each second while the check runs. */
function Running({ startedAt, about, onStop }: { startedAt: number; about: string; onStop: () => Promise<void> }) {
  const t = useText(TEXT);
  const now = useNow(1000);
  const [stopping, setStopping] = useState(false);
  return (
    <p className="perf-running" role="status">
      <span className="spinner" /> <span>{stopping ? t.stopping : t.running(clock(Math.max(0, now - startedAt)), about)}</span>
      <button className="btn small" disabled={stopping} onClick={() => { setStopping(true); void onStop().catch(() => setStopping(false)); }}>
        <Icon name="close" size={13} /> {t.stop}
      </button>
    </p>
  );
}
