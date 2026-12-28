import { useEffect, useRef, useState } from 'react';
import { perfSummary } from '../../shared/perf';
import { PERF_SITE_LABEL } from '../../shared/perfReport';
import { scenarioIn } from '../../shared/scenarios';
import type { PerfLive, PerfLiveScenario, PerfState, Scenario } from '../../shared/types';
import { api } from '../api';
import { useLang, useText } from '../i18n';
import { Icon, useModalDialog } from './ui';

const TEXT = {
  es: {
    title: 'Comprobaciones en vivo',
    sub: (site: string) => `Lo que hace cada escenario en ${site}, línea por línea: cada llamada con su código HTTP y su tiempo.`,
    close: 'Cerrar',
    running: 'Comprobando', waiting: 'Esperando su turno', ok: 'Responde bien', slow: 'Lento', fail: 'Con fallos', problem: 'No se pudo comprobar', stopped: 'Detenido',
    lines: (n: number) => `${n} ${n === 1 ? 'línea' : 'líneas'}`,
    dropped: (n: number) => `${n} líneas anteriores no se muestran.`,
    empty: 'Todavía no dijo nada: JMeter tarda unos segundos en arrancar.',
    none: 'No hay comprobaciones en esta ronda.',
    unknown: 'Escenario borrado',
  },
  en: {
    title: 'Live checks',
    sub: (site: string) => `What each scenario does on ${site}, line by line: every call with its HTTP code and its time.`,
    close: 'Close',
    running: 'Checking', waiting: 'Waiting its turn', ok: 'Answers well', slow: 'Slow', fail: 'Failing', problem: 'Could not check', stopped: 'Stopped',
    lines: (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`,
    dropped: (n: number) => `${n} earlier lines are not shown.`,
    empty: 'Nothing said yet: JMeter takes a few seconds to start.',
    none: 'There are no checks in this round.',
    unknown: 'Deleted scenario',
  },
};

export type LiveStatus = 'running' | 'waiting' | 'ok' | 'slow' | 'fail' | 'problem' | 'stopped';

export interface LiveGroup {
  scenarioId: string;
  scenario: Scenario | undefined;
  status: LiveStatus;
  entry: PerfLiveScenario | undefined;
}

/**
 * The round's scenarios, one group each, in the order they run: what each one said and where it stands.
 * One stopped (out of the round) but with lines comes after them, in the order it started.
 */
export function liveGroups(items: readonly Scenario[], perf: PerfState, live: PerfLive | null): LiveGroup[] {
  const byId = new Map(items.map((s) => [s.id, s]));
  const entries = new Map((live?.scenarios ?? []).map((e) => [e.scenarioId, e]));
  const ids = [...(perf.round?.ids ?? [])];
  for (const e of live?.scenarios ?? []) if (!ids.includes(e.scenarioId)) ids.push(e.scenarioId);
  return ids.map((id) => {
    const scenario = byId.get(id);
    const entry = entries.get(id);
    const summary = scenario ? perfSummary(scenario, perf) : null;
    const fresh = !!entry && !!summary?.check && summary.check.startedAt >= entry.startedAt;
    const status: LiveStatus =
      perf.running?.scenarioId === id ? 'running'
      : perf.waiting.includes(id) ? 'waiting'
      : perf.problems[id] ? 'problem'
      : fresh && summary ? (summary.status === 'fail' ? 'fail' : summary.status === 'slow' ? 'slow' : 'ok')
      : entry ? 'stopped' : 'waiting';
    return { scenarioId: id, scenario, status, entry };
  });
}

const TONE: Record<LiveStatus, string> = { running: 'prog pulsing', waiting: 'muted', ok: 'ok', slow: 'warn', fail: 'bad', problem: 'warn', stopped: 'muted' };

const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** A line of check.py: a call that ended ("  ok   200   312 ms  GET …", or FAIL) or one of its steps. */
function lineKind(text: string): 'call-ok' | 'call-fail' | 'step' {
  if (/^\s+ok\s/.test(text)) return 'call-ok';
  if (/^\s+FAIL\s/.test(text) || /^\s{4}/.test(text)) return 'call-fail';
  return 'step';
}

/** While checks run, what each one is doing, grouped by scenario. It asks the server every second. */
export function PerfLiveDialog({ items, perf, onClose }: { items: readonly Scenario[]; perf: PerfState; onClose: () => void }) {
  const lang = useLang();
  const t = useText(TEXT);
  const dialog = useModalDialog();
  const [live, setLive] = useState<PerfLive | null>(null);
  const active = perf.running !== null || perf.waiting.length > 0;

  useEffect(() => {
    let gone = false;
    const read = (): void => {
      api.perfLive().then((next) => !gone && setLive(next), () => undefined);
    };
    read();
    // Once the round ends, one last read gets its last lines; then nothing changes.
    if (!active) return () => void (gone = true);
    const timer = setInterval(read, 1000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [active]);

  const groups = liveGroups(items, perf, live);
  const runningId = perf.running?.scenarioId;
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="perf-live-title" className="report-dialog perf-live">
      <div className="report">
        <div className="dialog-head">
          <div>
            <h2 id="perf-live-title">{t.title}</h2>
            <p className="hint wrap">{t.sub(PERF_SITE_LABEL[perf.round?.site ?? 'test'])}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {groups.length === 0 ? (
          <p className="rep-empty">{t.none}</p>
        ) : (
          <ol className="live-groups">
            {groups.map((g) => (
              <LiveGroupView
                key={`${g.scenarioId}-${g.entry?.startedAt ?? 0}`}
                title={g.scenario ? scenarioIn(g.scenario, lang).scenario.title : t.unknown}
                group={g}
                // The one running is open; once nothing runs, the last that ran stays open.
                startOpen={runningId ? g.scenarioId === runningId : g.entry !== undefined && g.entry === live?.scenarios.at(-1)}
                t={t}
              />
            ))}
          </ol>
        )}
      </div>
    </dialog>
  );
}

function LiveGroupView({ title, group, startOpen, t }: { title: string; group: LiveGroup; startOpen: boolean; t: (typeof TEXT)['en'] }) {
  const { entry, status } = group;
  // Open while it runs (and the last one, once the round ends), unless the QA opened or closed it.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? (startOpen || status === 'running');
  const box = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  // New lines scroll into view, unless the QA scrolled up to read.
  const count = entry?.lines.length ?? 0;
  useEffect(() => {
    const el = box.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [count, open]);
  const label = { running: t.running, waiting: t.waiting, ok: t.ok, slow: t.slow, fail: t.fail, problem: t.problem, stopped: t.stopped }[status];
  const head = (
    <>
      <b className="live-title">{title}</b>
      <span className={`status-pill tone-${TONE[status]}`}>
        <i />
        {label}
      </span>
      {entry && <span className="hint">{clock(entry.startedAt)} · {t.lines(entry.lines.length + entry.dropped)}</span>}
    </>
  );
  if (!entry) return <li className="live-group waiting"><div className="live-head">{head}</div></li>;
  return (
    <li className={`live-group ${status}`}>
      <details open={open} onToggle={(e) => e.currentTarget.open !== open && setToggled(e.currentTarget.open)}>
        <summary className="live-head">{head}</summary>
        {entry.dropped > 0 && <p className="hint live-dropped">{t.dropped(entry.dropped)}</p>}
        {entry.lines.length === 0 ? (
          <p className="hint live-empty">{t.empty}</p>
        ) : (
          <ol
            className="live-lines"
            ref={box}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
          >
            {entry.lines.map((l, i) => (
              <li key={i} className={lineKind(l.text)}>
                <time>{clock(l.at)}</time>
                <span>{l.text.replace(/^\s+/, '')}</span>
              </li>
            ))}
          </ol>
        )}
      </details>
    </li>
  );
}
