import { useMemo } from 'react';
import { dateTime, formatDmy, relativeDay, relativeTime } from '../../shared/dates';
import { formatMs, perfMinutes, perfOverview, perfProgress, perfSeconds, type PerfOverview, type PerfStatus } from '../../shared/perf';
import { perfPlan, scenarioIn } from '../../shared/scenarios';
import type { PerfState, Scenario, TestRun, TestType } from '../../shared/types';
import { SUITE_COVERAGE } from '../../shared/suiteCoverage';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';
import { PerfBar } from './PerfCheckPanel';
import { STATUS_LOOK } from './ScenarioRow';
import { ResultPill } from './ui';

/** Scenarios listed here; the rest are one click away, in Scenarios. */
const SHOWN = 4;
/** In the bar and its legend; scenarios that cannot be checked are only counted. */
const PARTS = ['fail', 'problem', 'slow', 'ok', 'unchecked'] as const satisfies readonly PerfStatus[];

type Parts = Record<(typeof PARTS)[number], (n: number) => string>;

const TEXT = {
  es: {
    title: 'Performance',
    covers: 'Qué cubre',
    checked: (n: number, total: number) => `${n} de ${total} escenarios se pueden comprobar con 1 usuario`,
    last: (ago: string) => `última comprobación ${ago}`,
    part: { fail: () => 'con fallos', problem: () => 'sin resultado', slow: (n) => (n === 1 ? 'lento' : 'lentos'), ok: (n) => (n === 1 ? 'responde bien' : 'responden bien'), unchecked: () => 'sin comprobar' } satisfies Parts as Parts,
    show: (what: string) => `Ver en Escenarios: ${what}`,
    attention: 'Para revisar',
    failing: (n: number) => `${n} ${n === 1 ? 'llamada falla' : 'llamadas fallan'}`, notRun: 'No se pudo comprobar',
    slowest: 'Lo más lento', of: (limit: string) => `de ${limit}`,
    more: (n: number) => `y ${n} más`,
    never: 'Todavía no se ha comprobado ningún escenario.',
    allOk: 'Todos los escenarios comprobados responden a tiempo.',
    checkAll: (n: number, writing: number) => (writing > 0 ? `Comprobar ${n}` : n === 1 ? 'Comprobar 1 escenario' : `Comprobar los ${n}`),
    writing: (n: number) => (n === 1 ? '1 escribe datos: se comprueba aparte, en Escenarios' : `${n} escriben datos: se comprueban uno por uno, en Escenarios`),
    about: (min: number) => `~${min} min`,
    checkAllTitle: 'Uno tras otro, con 1 usuario. Solo lee: deja fuera los que escriben. Se puede detener.',
    running: (n: number, total: number) => (total > 1 ? `Comprobando ${n} de ${total}` : 'Comprobando'),
    seeProgress: 'Ver el progreso en Escenarios',
    open: 'Ver escenarios',
    state: { fail: 'Con fallos', problem: 'Sin resultado', slow: 'Lento', ok: 'Responde bien' },
    done: (n: number, total: number) => `${n} de ${total} escenarios comprobados`, withOneUser: 'con 1 usuario',
    inProgress: 'En curso', logged: 'Último registro',
  },
  en: {
    title: 'Performance',
    covers: 'What it covers',
    checked: (n: number, total: number) => `${n} of ${total} scenarios can be checked with 1 user`,
    last: (ago: string) => `last check ${ago}`,
    part: { fail: () => 'failing', problem: () => 'without a result', slow: () => 'slow', ok: (n) => (n === 1 ? 'answers well' : 'answer well'), unchecked: () => 'not checked' } satisfies Parts as Parts,
    show: (what: string) => `See in Scenarios: ${what}`,
    attention: 'To review',
    failing: (n: number) => `${n} ${n === 1 ? 'call fails' : 'calls fail'}`, notRun: 'Could not be checked',
    slowest: 'Slowest', of: (limit: string) => `of ${limit}`,
    more: (n: number) => `and ${n} more`,
    never: 'No scenario has been checked yet.',
    allOk: 'Every scenario checked answers in time.',
    checkAll: (n: number, writing: number) => (writing > 0 ? `Check ${n}` : n === 1 ? 'Check 1 scenario' : `Check all ${n}`),
    writing: (n: number) => (n === 1 ? '1 writes data: check it by itself, in Scenarios' : `${n} write data: check them one by one, in Scenarios`),
    about: (min: number) => `~${min} min`,
    checkAllTitle: 'One after another, with 1 user. It only reads: the ones that write are left out. You can stop it.',
    running: (n: number, total: number) => (total > 1 ? `Checking ${n} of ${total}` : 'Checking'),
    seeProgress: 'See the progress in Scenarios',
    open: 'See scenarios',
    state: { fail: 'Failing', problem: 'Without a result', slow: 'Slow', ok: 'Answers well' },
    done: (n: number, total: number) => `${n} of ${total} scenarios checked`, withOneUser: 'with 1 user',
    inProgress: 'In progress', logged: 'Last logged run',
  },
};

interface PerfProps {
  items: readonly Scenario[];
  perf: PerfState | undefined;
  onCheck: (ids: string[]) => void;
  /** Opens Scenarios: on one scenario, filtered by a result, or as it is. */
  onOpen: (focus: { id?: string; result?: PerfStatus }) => void;
}

/** Whether some scenario can be checked: until then there is no performance to show. */
export const hasPerf = (items: readonly Scenario[], perf: PerfState | undefined): boolean => !!perf && items.some((s) => perfPlan(s) !== null);

/** Checks every scenario that can be; while they run, how far it is. */
function CheckAll({ items, perf, ready, writing, onCheck, onOpen, className = '' }: Omit<PerfProps, 'perf'> & { perf: PerfState; ready: PerfOverview['ready']; writing: number; className?: string }) {
  const t = useText(TEXT);
  const now = useNow(perf.running ? 1000 : undefined);
  const plans = new Map(items.map((s) => [s.id, perfPlan(s)]));
  const progress = perfProgress(perf, (id) => perfSeconds(plans.get(id) ?? null), now);
  return progress ? (
    <button className={`btn running ${className}`} title={t.seeProgress} onClick={() => onOpen({})}>
      <span className="spinner" /> {t.running(progress.position, progress.total)} <span className="scn-about">{t.about(Math.max(1, Math.round(progress.secondsLeft / 60)))}</span>
    </button>
  ) : (
    <button className={`btn ${className}`} title={t.checkAllTitle} onClick={() => onCheck(ready.map((r) => r.id))}>
      <Icon name="gauge" size={14} /> {t.checkAll(ready.length, writing)} <span className="scn-about">{t.about(perfMinutes(ready.map((r) => r.plan)))}</span>
    </button>
  );
}

/**
 * The Performance suite among the highlighted ones: how the last 1-user checks went and the button to repeat
 * them. A run logged with this type (a load test, say) goes apart: a check is not one.
 */
export function PerfMajor({ type, last, items, perf, onCheck, onOpen, onCoverage }: Omit<PerfProps, 'perf'> & { perf: PerfState; type: TestType; last: TestRun | undefined; /** Opens "What it covers". */ onCoverage?: () => void }) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const { counts, ready, writing, lastAt } = useMemo(() => perfOverview(items, perf), [items, perf]);
  const worst = (['fail', 'problem', 'slow', 'ok'] as const).find((s) => counts[s] > 0);
  return (
    <div className="card major" style={{ borderLeftColor: type.color }}>
      <div className="major-head">
        <div className="name"><span className="star">★</span> {type.name}</div>
        {perf.running ? (
          <button className="status-pill tone-prog pulsing pill-btn" onClick={() => onOpen({})} title={t.seeProgress}><i />{t.inProgress}</button>
        ) : worst && (
          <button className={`status-pill tone-${STATUS_LOOK[worst].tone} pill-btn`} onClick={() => onOpen({ result: worst })} title={t.show(t.part[worst](counts[worst]))}>
            <i />{t.state[worst]}
          </button>
        )}
      </div>
      <div className="meta">
        <b>{t.done(counts.fail + counts.slow + counts.ok, items.length - counts.none)}</b>
        <br />
        {t.withOneUser}{lastAt !== null && <span title={dateTime(lastAt, lang)}> · {t.last(relativeTime(lastAt, now, lang))}</span>}
        {writing > 0 && <><br />{t.writing(writing)}</>}
      </div>
      {last && (
        <div className="meta">
          {t.logged}: <b>{last.title}</b> <ResultPill result={last.result} />
          <br />
          {formatDmy(last.date, lang)} · {relativeDay(last.date, new Date(now), lang)}{last.env ? ` · ${last.env}` : ''}
        </div>
      )}
      {onCoverage && (
        <div className="meta smoke-about">
          <span>{items.length} {SUITE_COVERAGE.performance.about[lang]}</span>
          <button type="button" className="link-btn" aria-label={SUITE_COVERAGE.performance.title[lang]} onClick={onCoverage}>{t.covers}</button>
        </div>
      )}
      <CheckAll items={items} perf={perf} ready={ready} writing={writing} onCheck={onCheck} onOpen={onOpen} className="small major-run" />
    </div>
  );
}

/** How the app under test answers, on the dashboard. Nothing until some scenario can be checked. */
export function PerfCard({ items, perf, onCheck, onOpen, canCheck = true, onCoverage }: PerfProps & { /** False when the Performance suite already has the button. */ canCheck?: boolean; /** "What it covers", when no highlighted Performance card has it. */ onCoverage?: () => void }) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const { counts, attention, ready, writing, lastAt } = useMemo(() => perfOverview(items.map((s) => scenarioIn(s, lang).scenario), perf), [items, perf, lang]);
  if (!perf || !hasPerf(items, perf)) return null;

  return (
    <div className="card perf-card">
      <div className="card-head">
        <div>
          <h3 className="title">{t.title}</h3>
          <p className="hint" title={lastAt === null ? undefined : dateTime(lastAt, lang)}>
            {t.checked(items.length - counts.none, items.length)}{lastAt !== null && ` · ${t.last(relativeTime(lastAt, now, lang))}`}
          </p>
          {writing > 0 && <p className="hint">{t.writing(writing)}</p>}
          {onCoverage && <button type="button" className="link-btn" aria-label={SUITE_COVERAGE.performance.title[lang]} onClick={onCoverage}>{t.covers}</button>}
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => onOpen({})}>{t.open}</button>
        {canCheck && <CheckAll items={items} perf={perf} ready={ready} writing={writing} onCheck={onCheck} onOpen={onOpen} />}
      </div>

      <div className="perf-share" aria-hidden>
        {PARTS.filter((p) => counts[p] > 0).map((p) => <i key={p} className={`tone-${STATUS_LOOK[p].tone}`} style={{ flex: counts[p] }} />)}
      </div>
      <div className="perf-legend">
        {PARTS.filter((p) => counts[p] > 0).map((p) => (
          <button key={p} className={`tone-${STATUS_LOOK[p].tone}`} title={t.show(t.part[p](counts[p]))} onClick={() => onOpen({ result: p })}>
            <span className="perf-legend-icon"><Icon name={STATUS_LOOK[p].icon} size={12} /></span><b>{counts[p]}</b> {t.part[p](counts[p])}
          </button>
        ))}
      </div>

      {attention.length === 0 ? (
        <p className="hint perf-calm">{lastAt === null ? t.never : t.allOk}</p>
      ) : (
        <div className="perf-attention">
          <h4>{t.attention}</h4>
          {attention.slice(0, SHOWN).map(({ scenario: s, summary }) => (
            <button key={s.id} className={`perf-item tone-${STATUS_LOOK[summary.status].tone}`} onClick={() => onOpen({ id: s.id })}>
              <span className="perf-legend-icon"><Icon name={STATUS_LOOK[summary.status].icon} size={12} /></span>
              <span className="perf-item-title"><b>{s.title}</b><span className="hint">{s.module}</span></span>
              {summary.status === 'slow' && summary.worstMs !== null ? (
                <span className="perf-item-what">
                  <span><span className="hint">{t.slowest}</span> <b>{formatMs(summary.worstMs, lang)}</b> <span className="hint">{t.of(formatMs(summary.limitMs, lang))}</span></span>
                  <PerfBar value={summary.worstMs} limit={summary.limitMs} scale={summary.worstMs} tone="warn" />
                </span>
              ) : (
                <span className="perf-item-what">{summary.status === 'fail' ? t.failing(summary.failing) : t.notRun}</span>
              )}
              <Icon name="chevron" size={14} />
            </button>
          ))}
          {attention.length > SHOWN && <button className="link" onClick={() => onOpen({})}>{t.more(attention.length - SHOWN)}</button>}
        </div>
      )}
    </div>
  );
}
