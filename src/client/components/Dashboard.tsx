import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { RESULT_META, resultLabel } from '../../shared/defaults';
import { formatDmy, greeting, longDate, parseYmd, relativeDay, relativeTime, toYmd } from '../../shared/dates';
import {
  bugKeysByRun, countedRuns, buildBuckets, countByTicket, countByType, filterByPeriod, lastRunByType, summarize,
  type Bucket, type Period, type ResultCounts,
} from '../../shared/stats';
import { approvalsConfirmed, canOrchestrate, orchestratorCommand, isPerformanceType, isRegressionType, isSmokeType, siteForStatus } from '../../shared/orchestrator';
import { claimFor, claimText, ownLastValidation } from '../../shared/claims';
import { RESULTS, type AppState, type Automation, type JiraTicket, type QueueItem, type TicketClaim } from '../../shared/types';
import type { PerfStatus } from '../../shared/perf';
import { queuePosition, queuedOf, ticketsToValidate } from '../../shared/queue';
import { QueuePanel } from './Queue';
import { SetupBanner } from './SetupCard';
import { Automations, elapsedMin, runningOf } from './Automations';
import { LatestRuns } from './LatestRuns';
import { hasPerf, PerfCard, PerfMajor } from './PerfCard';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';
import { findType, JiraStatus, MOD, ResultPill, ticketTone } from './ui';
import { TodayPanel } from './TodayPanel';
import { KpiDetailDialog, type KpiDetail } from './KpiDetailDialog';
import { SmokeCoverageDialog } from './SmokeCoverageDialog';
import { SuiteCoverageDialog } from './SuiteCoverageDialog';
import { SUITE_COVERAGE, suiteKind, type SuiteKind } from '../../shared/suiteCoverage';
import { SMOKE_AREAS } from '../../shared/smokeCoverage';
import { bestWeek, bucketSummaries, change, dayStreak, nextStep, previousPeriod, type Change } from '../../shared/momentum';
import { DEFAULT_DAILY_GOAL } from '../../shared/defaults';

const PERIODS: readonly Period[] = [7, 30, 90, 0];

const TEXT = {
  es: {
    period: (p: Period) => (p === 0 ? 'Todo' : `${p} días`),
    periodLabel: 'Período',
    executionsAt: (label: string, n: number) => `${label}: ${n} ejecuciones`,
    connectJiraHint: 'Conecta Jira para ver aquí los tickets que tienes que probar y registrarlos con un clic.',
    connectJira: 'Conectar Jira',
    jiraFailed: 'No se pudo conectar con Jira:',
    retry: 'Reintentar',
    checkConnection: 'Revisar conexión',
    allClear: 'Todo al día: no hay tickets pendientes de probar con tu filtro. 🎉',
    configured: 'La conexión está configurada. Carga los tickets para empezar.',
    loadTickets: 'Cargar tickets',
    ticketsTitle: 'Tickets por probar',
    ticketsMeta: (n: number, ago: string, every: number) =>
      `${n} ${n === 1 ? 'ticket' : 'tickets'} · actualizado ${ago} · se actualiza solo cada ${every} min`,
    filterTickets: 'Filtrar tickets…',
    filterTicketsLabel: 'Filtrar tickets',
    refreshJira: 'Actualizar desde Jira',
    refreshing: 'Actualizando…',
    noMatch: (q: string) => `Ningún ticket coincide con “${q}”.`,
    logTestFor: (key: string) => `Registrar un test para ${key}`,
    logged: (n: number) => `${n} reg.`,
    noRuns: 'Sin registros',
    logTest: 'Registrar test',
    openInJira: (key: string) => `Abrir ${key} en Jira`,
    orchestratorTitle: (cmd: string) => `Corre Claude Code en segundo plano con tus aprobaciones guardadas (cámbialas con ⚙): ${cmd}`,
    orchestratorFirstTitle: (cmd: string) => `La primera vez pide tus aprobaciones; después lanza directo con ellas. Corre Claude Code en segundo plano: ${cmd}`,
    optionsLabel: (key: string) => `Opciones de lanzamiento de ${key}`,
    optionsTitle: 'Cambiar las aprobaciones, el developer o la cobertura antes de lanzar',
    openingTerminal: 'Iniciando…',
    running: 'En curso',
    runningFor: (what: string, min: number) => `En curso · ${what} · ${min} min`,
    validating: 'validando',
    seeProgress: 'Ver el progreso de la ejecución',
    runOrchestrator: 'Ejecutar orquestador QA',
    fullCoverage: 'Completa',
    fullCoverageLabel: (key: string) => `Ejecutar el orquestador QA en ${key} con cobertura completa`,
    fullCoverageTitle: (cmd: string) =>
      `Cobertura completa: corre todos los agentes del orquestador (análisis, impacto, estrategia, ejecución, regresión, TCs de automatización y bugs) aunque el ticket sea chico. Tarda más y usa más tokens. Corre: ${cmd}`,
    startTitle: 'Empieza en dos pasos',
    stepJira: 'Conecta Jira',
    stepJiraHint: 'Tus tickets aparecerán como tarjetas listas para registrar.',
    connect: 'Conectar',
    stepRun: 'Registra tu primer test',
    stepRunHint: 'Pulsa un ticket o crea un registro libre (Smoke, Regression…).',
    newRun: 'Nuevo registro',
    kpiExecutions: 'Ejecuciones',
    today: (n: number) => `${n} hoy`,
    kpiCases: 'Casos ejecutados',
    noData: 'sin datos',
    passBasis: (num: number, den: number, cases: boolean) => `${num} de ${den} ${cases ? 'casos' : 'ejecuciones'}`,
    kpiBugs: 'Bugs encontrados',
    inPeriod: 'en el período',
    noneInPeriod: 'ninguno en el período',
    kpiTime: 'Tiempo',
    openKpi: (label: string, n: number | string) => `${label}: ${n}. Ver de qué se compone`,
    rehearsals: (n: number) =>
      n === 1
        ? 'Una ejecución en modo prueba no cuenta en estos números: sigue en Registros con su reporte.'
        : `${n} ejecuciones en modo prueba no cuentan en estos números: siguen en Registros con sus reportes.`,
    summary: 'Resumen',
    noRunsOf: (name: string) => `Aún no hay ejecuciones de ${name}.`,
    countInPeriod: (n: number) => `${n} en el período`,
    regressionTitle: 'Corre Claude Code en segundo plano con el skill de regresión',
    runRegression: 'Ejecutar regresión',
    smokeTitle: (url: string) => `Corre Claude Code en segundo plano con el smoke en ${url}`,
    smokeOn: (site: string) => `Smoke en ${site}`,
    smokeAbout: (n: number) => `${n} áreas · solo camino feliz · no crea datos`,
    smokeCovers: 'Qué cubre',
    smokeCoversLabel: 'Qué cubre el smoke',
    queuedAt: (n: number) => `En cola · #${n}`,
    queuedTitle: 'Espera en la cola de su sitio: empieza cuando el sitio se libere',
    runAnyway: '¿Lanzar igual?',
    claimTitle: 'Según la carpeta del equipo (se lee cada minuto)',
    validateAll: (n: number) => `Validar todos (${n})`,
    validateAllTitle: 'Encola los tickets listos y los corre uno a la vez por sitio',
    activity: (daily: boolean, weeks: number) => `Actividad ${daily ? 'por día' : `por semana (últimas ${weeks})`}`,
    byType: 'Por tipo de test',
    noneInPeriodRuns: 'Sin ejecuciones en el período.',
    versus: (p: Period) => `vs ${p} días antes`,
    records: 'Récords',
    bestWeek: (n: number, from: string) => `mejor semana: ${n} ${n === 1 ? 'registro' : 'registros'} (semana del ${from})`,
    bestStreak: (n: number) => `racha más larga: ${n} ${n === 1 ? 'día' : 'días'}`,
  },
  en: {
    period: (p: Period) => (p === 0 ? 'All' : `${p} days`),
    periodLabel: 'Period',
    executionsAt: (label: string, n: number) => `${label}: ${n} runs`,
    connectJiraHint: 'Connect Jira to see the tickets you need to test here and log them in one click.',
    connectJira: 'Connect Jira',
    jiraFailed: 'Could not connect to Jira:',
    retry: 'Retry',
    checkConnection: 'Check connection',
    allClear: 'All caught up: no tickets waiting to be tested with your filter. 🎉',
    configured: 'The connection is set up. Load the tickets to get started.',
    loadTickets: 'Load tickets',
    ticketsTitle: 'Tickets to test',
    ticketsMeta: (n: number, ago: string, every: number) =>
      `${n} ${n === 1 ? 'ticket' : 'tickets'} · updated ${ago} · refreshes every ${every} min`,
    filterTickets: 'Filter tickets…',
    filterTicketsLabel: 'Filter tickets',
    refreshJira: 'Refresh from Jira',
    refreshing: 'Refreshing…',
    noMatch: (q: string) => `No ticket matches “${q}”.`,
    logTestFor: (key: string) => `Log a test for ${key}`,
    logged: (n: number) => `${n} ${n === 1 ? 'run' : 'runs'}`,
    noRuns: 'No runs',
    logTest: 'Log test',
    openInJira: (key: string) => `Open ${key} in Jira`,
    orchestratorTitle: (cmd: string) => `Runs Claude Code in the background with your saved approvals (change them with ⚙): ${cmd}`,
    orchestratorFirstTitle: (cmd: string) => `The first time it asks for your approvals; after that it launches with them directly. Runs Claude Code in the background: ${cmd}`,
    optionsLabel: (key: string) => `Launch options for ${key}`,
    optionsTitle: 'Change the approvals, the developer or the coverage before launching',
    openingTerminal: 'Starting…',
    running: 'Running',
    runningFor: (what: string, min: number) => `Running · ${what} · ${min} min`,
    validating: 'validating',
    seeProgress: 'See the run progress',
    runOrchestrator: 'Run QA orchestrator',
    fullCoverage: 'Full',
    fullCoverageLabel: (key: string) => `Run the QA orchestrator on ${key} with full coverage`,
    fullCoverageTitle: (cmd: string) =>
      `Full coverage: runs every orchestrator agent (analysis, impact, strategy, execution, regression, automation TCs and bugs) even on a small ticket. It takes longer and uses more tokens. Runs: ${cmd}`,
    startTitle: 'Get started in two steps',
    stepJira: 'Connect Jira',
    stepJiraHint: 'Your tickets will show up as cards ready to log.',
    connect: 'Connect',
    stepRun: 'Log your first test',
    stepRunHint: 'Click a ticket or create a free-form run (Smoke, Regression…).',
    newRun: 'New run',
    kpiExecutions: 'Runs',
    today: (n: number) => `${n} today`,
    kpiCases: 'Cases executed',
    noData: 'no data',
    passBasis: (num: number, den: number, cases: boolean) => `${num} of ${den} ${cases ? 'cases' : 'runs'}`,
    kpiBugs: 'Bugs found',
    inPeriod: 'in the period',
    noneInPeriod: 'none in the period',
    kpiTime: 'Time',
    openKpi: (label: string, n: number | string) => `${label}: ${n}. See what makes it up`,
    rehearsals: (n: number) =>
      n === 1
        ? 'One run in test mode does not count in these numbers: it stays in Runs with its report.'
        : `${n} runs in test mode do not count in these numbers: they stay in Runs with their reports.`,
    summary: 'Summary',
    noRunsOf: (name: string) => `No ${name} runs yet.`,
    countInPeriod: (n: number) => `${n} in the period`,
    regressionTitle: 'Runs Claude Code in the background with the regression skill',
    runRegression: 'Run regression',
    smokeTitle: (url: string) => `Runs Claude Code in the background with the smoke on ${url}`,
    smokeOn: (site: string) => `Smoke on ${site}`,
    smokeAbout: (n: number) => `${n} areas · happy path only · creates no data`,
    smokeCovers: 'What it covers',
    smokeCoversLabel: 'What the smoke covers',
    queuedAt: (n: number) => `Queued · #${n}`,
    queuedTitle: 'Waiting in its site queue: it starts when the site is free',
    runAnyway: 'Run anyway?',
    claimTitle: 'From the team folder (read every minute)',
    validateAll: (n: number) => `Validate all (${n})`,
    validateAllTitle: 'Queues the ready tickets and runs them one at a time per site',
    activity: (daily: boolean, weeks: number) => `Activity ${daily ? 'per day' : `per week (last ${weeks})`}`,
    byType: 'By test type',
    noneInPeriodRuns: 'No runs in the period.',
    versus: (p: Period) => `vs the previous ${p} days`,
    records: 'Records',
    bestWeek: (n: number, from: string) => `best week: ${n} ${n === 1 ? 'run' : 'runs'} (week of ${from})`,
    bestStreak: (n: number) => `longest streak: ${n} ${n === 1 ? 'day' : 'days'}`,
  },
};
type Text = typeof TEXT.es;

/** Ticket count from which the section's search box appears. */
const TICKET_SEARCH_FROM = 7;
/** How many minutes between automatic Jira ticket refreshes. */
export const JIRA_AUTO_REFRESH_MIN = 5;

interface DashboardProps {
  state: AppState;
  jiraLoading: boolean;
  onRefreshJira: () => void;
  onTicket: (ticket: JiraTicket) => void;
  /** `options` opens the approvals dialog even when they were already confirmed. */
  onOrchestrate: (ticket: JiraTicket, fullCoverage?: boolean, options?: boolean) => void;
  /** Ticket whose orchestrator is being launched. */
  launching: string | null;
  onRegression: () => void;
  /** Opens "Validate all" (queue every ready ticket). */
  onValidateAll: () => void;
  onQueueMove: (item: QueueItem, direction: 'up' | 'down') => void;
  onQueueRemove: (item: QueueItem) => void;
  onQueueResume: (site: string) => void;
  /** Launches the smoke on one of the configured sites (by its id). */
  onSmoke: (siteId: string) => void;
  onDismissAutomation: (automation: Automation) => void;
  onOpenReport: (automation: Automation) => void;
  onNewRun: () => void;
  onOpenSettings: () => void;
  /** Checks these scenarios with 1 user. */
  onCheckScenarios: (ids: string[]) => void;
  onOpenScenarios: (focus: { id?: string; result?: PerfStatus }) => void;
}

/** Segments stacked by result; used in both charts. */
function Segments({ counts }: { counts: ResultCounts }) {
  const lang = useLang();
  return (
    <>
      {RESULTS.filter((r) => counts[r] > 0).map((r) => (
        <i key={r} style={{ flex: counts[r], background: RESULT_META[r].color }} title={`${resultLabel(r, lang)}: ${counts[r]}`} />
      ))}
    </>
  );
}

/** Tiny chart of a KPI over the period's buckets: bars for counts, a line for the pass rate. */
function Sparkline({ values, line }: { values: ReadonlyArray<number | null>; line?: boolean }) {
  const nums = values.map((v) => v ?? 0);
  const max = Math.max(1, ...nums);
  const n = values.length;
  if (n === 0) return null;
  if (line) {
    const points = values
      .map((v, i) => (v === null ? null : `${((i + 0.5) / n) * 100},${26 - (v / 100) * 24}`))
      .filter((p): p is string => p !== null);
    return (
      <svg className="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={points.join(' ')} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  const w = 100 / n;
  return (
    <svg className="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      {nums.map((v, i) => (
        <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={28 - Math.max(v ? 2 : 0.6, (v / max) * 26)} height={Math.max(v ? 2 : 0.6, (v / max) * 26)} className={i === n - 1 ? 'last' : undefined} />
      ))}
    </svg>
  );
}

/** "▲ +12 % vs 30 days before", colored by whether that direction is good for this KPI. */
function Delta({ value, good, label }: { value: Change | null; good: 'up' | 'down' | null; label: string }) {
  if (!value) return null;
  const tone = value.direction === 'same' || good === null ? 'flat' : value.direction === good ? 'good' : 'bad';
  return (
    <div className={`delta ${tone}`}>
      <span aria-hidden="true">{value.direction === 'up' ? '▲' : value.direction === 'down' ? '▼' : '●'}</span> {value.amount} <span className="delta-vs">{label}</span>
    </div>
  );
}

function ActivityChart({ buckets, t }: { buckets: Bucket[]; t: Text }) {
  const lang = useLang();
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const labelEvery = Math.ceil(buckets.length / 10);
  return (
    <>
      <div className="chart">
        {buckets.map((b) => (
          <div key={b.from} className={b.total ? 'col' : 'col empty'} title={t.executionsAt(b.label, b.total)}>
            <div className="stack" style={b.total ? { height: `${Math.max(4, (b.total / max) * 100)}%` } : undefined}>
              <Segments counts={b.counts} />
            </div>
          </div>
        ))}
      </div>
      <div className="xlab">
        {buckets.map((b, i) => (
          <span key={b.from}>{(buckets.length - 1 - i) % labelEvery === 0 ? b.label : ''}</span>
        ))}
      </div>
      <div className="legend">
        {RESULTS.map((r) => (
          <span key={r}>
            <span className="dot" style={{ background: RESULT_META[r].color }} />
            {resultLabel(r, lang)}
          </span>
        ))}
      </div>
    </>
  );
}

interface TicketsProps {
  jira: AppState['jira'];
  loading: boolean;
  ticketBase: string;
  perTicket: Map<string, number>;
  onRefresh: () => void;
  onTicket: (ticket: JiraTicket) => void;
  onOrchestrate: (ticket: JiraTicket, fullCoverage?: boolean, options?: boolean) => void;
  launching: string | null;
  onOpenSettings: () => void;
  automations: Automation[];
  onOpenReport: (automation: Automation) => void;
  qa: AppState['settings']['qa'];
  /** The approvals the dialog starts from, for the buttons' tooltips. */
  launchApprovals: AppState['settings']['launchApprovals'] | undefined;
  /** ▷ Run launches with the saved approvals (the tester confirmed them once). */
  approvalsKnown: boolean;
  queue: QueueItem[];
  /** What teammates are doing on tickets (team folder). */
  claims: TicketClaim[];
  /** Tickets "Validate all" would offer (0 hides the button). */
  validateCount: number;
  onValidateAll: () => void;
  t: Text;
}

/** Jira tickets as cards: the usual starting point for logging a test. */
function JiraTickets({
  jira, loading, ticketBase, perTicket, onRefresh, onTicket, onOrchestrate, launching, onOpenSettings, automations, onOpenReport, qa, launchApprovals, approvalsKnown, queue, claims, validateCount, onValidateAll, t,
}: TicketsProps) {
  const lang = useLang();
  const now = useNow();
  const [query, setQuery] = useState('');
  // A ticket a teammate is validating or has queued needs a second click ("key" or "full:key").
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (armed === null) return;
    const timer = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const q = query.trim().toLowerCase();
  const tickets = q
    ? jira.tickets.filter((t) => `${t.key} ${t.summary} ${t.status}`.toLowerCase().includes(q))
    : jira.tickets;
  const base = /^https?:\/\//i.test(ticketBase) ? ticketBase : jira.site ? `${jira.site}/browse/` : '';

  let empty: ReactNode = null;
  if (jira.tickets.length === 0) {
    empty =
      jira.connection === 'none' ? (
        <>
          <p>{t.connectJiraHint}</p>
          <button className="btn primary" onClick={onOpenSettings}>{t.connectJira}</button>
        </>
      ) : jira.connection === 'error' ? (
        <>
          <p className="text-bad">{t.jiraFailed} {jira.error}</p>
          <div className="btn-row">
            <button className="btn" onClick={onRefresh} disabled={loading}>{t.retry}</button>
            <button className="btn" onClick={onOpenSettings}>{t.checkConnection}</button>
          </div>
        </>
      ) : jira.connection === 'connected' ? (
        <p>{t.allClear}</p>
      ) : (
        <>
          <p>{t.configured}</p>
          <button className="btn primary" onClick={onRefresh} disabled={loading}>{t.loadTickets}</button>
        </>
      );
  }

  return (
    <div className="card section-tickets">
      <div className="card-head">
        <div>
          <h3 className="title">{t.ticketsTitle}</h3>
          <div className="card-sub">
            <JiraStatus jira={jira} loading={loading} />
            {jira.connection === 'connected' && jira.fetchedAt !== null && (
              <span className="hint">
                {t.ticketsMeta(jira.tickets.length, relativeTime(jira.fetchedAt, now, lang), JIRA_AUTO_REFRESH_MIN)}
              </span>
            )}
          </div>
        </div>
        <div className="spacer" />
        {jira.tickets.length >= TICKET_SEARCH_FROM && (
          <label className="search small">
            <Icon name="search" />
            <input placeholder={t.filterTickets} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t.filterTicketsLabel} />
          </label>
        )}
        {validateCount > 0 && (
          <button className="btn" onClick={onValidateAll} title={t.validateAllTitle}>
            <Icon name="play" /> {t.validateAll(validateCount)}
          </button>
        )}
        {jira.connection !== 'none' && (
          <button className="btn" onClick={onRefresh} disabled={loading} title={`${t.refreshJira} (${MOD}R)`}>
            <span className={loading ? 'spin' : ''}><Icon name="refresh" /></span>
            {loading ? t.refreshing : t.refreshJira}
          </button>
        )}
      </div>

      {empty ? (
        <div className="empty-state">{empty}</div>
      ) : tickets.length === 0 ? (
        <div className="empty-msg">{t.noMatch(query)}</div>
      ) : (
        <div className="tickets">
          {tickets.map((ticket) => {
            const logged = perTicket.get(ticket.key) ?? 0;
            const ready = canOrchestrate(ticket.status, qa);
            const active = runningOf(automations, 'orchestrator', ticket.key);
            const waiting = queuedOf(queue, 'orchestrator', ticket.key);
            const site = ready && !active && !waiting ? siteForStatus(ticket.status, qa) : undefined;
            const claim = site ? claimFor(claims, ticket.key, site, ownLastValidation(automations, ticket.key, site)) : null;
            const launch = (full: boolean, options = false): void => {
              const id = `${options ? 'opts:' : full ? 'full:' : ''}${ticket.key}`;
              if (claim && claim.state !== 'validated' && armed !== id) return setArmed(id);
              setArmed(null);
              onOrchestrate(ticket, full || undefined, options || undefined);
            };
            // The buttons only show for a ready ticket that is neither running nor queued, so the site is known.
            const command = (full: boolean): string =>
              site ? orchestratorCommand(ticket.key, site, qa, full, launchApprovals ? { ...launchApprovals, dev: null } : null) : `${qa.skills.orchestrator} ${ticket.key}`;
            return (
              <div key={ticket.key} className={`tk${ready || active ? ' has-run' : ''}${active ? ' is-running' : ''}`}>
                <button
                  className="tk-main"
                  title={t.logTestFor(ticket.key)}
                  onClick={() => onTicket(ticket)}
                >
                  <span className="tk-top">
                    <b className="tk-key">{ticket.key}</b>
                    <span className={`chip tone-${ticketTone(ticket.status, qa)}`}>{ticket.status}</span>
                  </span>
                  <span className="tk-sum">{ticket.summary}</span>
                  <span className="tk-foot">
                    {logged > 0 ? (
                      <span className="tk-logged"><Icon name="check" size={13} /> {t.logged(logged)}</span>
                    ) : (
                      <span className="hint">{t.noRuns}</span>
                    )}
                    <span className="tk-cta">{t.logTest} <Icon name="arrow" size={13} /></span>
                  </span>
                </button>
                {base && (
                  <a
                    className="tk-open"
                    href={base + encodeURIComponent(ticket.key)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t.openInJira(ticket.key)}
                    aria-label={t.openInJira(ticket.key)}
                  >
                    <Icon name="external" size={14} />
                  </a>
                )}
                {active ? (
                  <button className="tk-run running" onClick={() => onOpenReport(active)} title={t.seeProgress}>
                    <i className="run-dot" />
                    {t.runningFor(t.validating, elapsedMin(active, now))}
                  </button>
                ) : waiting ? (
                  <span className="tk-run queued" title={t.queuedTitle}>
                    <Icon name="clock" size={13} />
                    {t.queuedAt(queuePosition(queue, waiting))}
                  </span>
                ) : ready && (
                  <>
                  {claim && (
                    <span className={`tk-claim claim-${claim.state}`} title={t.claimTitle}>
                      <Icon name="team" size={13} />
                      <span className="tk-run-label">{claimText(claim, lang, now)}</span>
                    </span>
                  )}
                  <div className="tk-runs">
                    <button
                      className={`tk-run${armed === ticket.key ? ' armed' : ''}`}
                      onClick={() => launch(false)}
                      disabled={launching !== null}
                      title={(approvalsKnown ? t.orchestratorTitle : t.orchestratorFirstTitle)(command(false))}
                    >
                      <Icon name="play" size={13} />
                      <span className="tk-run-label">{launching === ticket.key ? t.openingTerminal : armed === ticket.key ? t.runAnyway : t.runOrchestrator}</span>
                    </button>
                    <button
                      className={`tk-run tk-full${armed === `full:${ticket.key}` ? ' armed' : ''}`}
                      onClick={() => launch(true)}
                      disabled={launching !== null}
                      aria-label={t.fullCoverageLabel(ticket.key)}
                      title={t.fullCoverageTitle(command(true))}
                    >
                      {launching === `full:${ticket.key}` ? t.openingTerminal : armed === `full:${ticket.key}` ? t.runAnyway : t.fullCoverage}
                    </button>
                    <button
                      className={`tk-run tk-opts${armed === `opts:${ticket.key}` ? ' armed' : ''}`}
                      onClick={() => launch(false, true)}
                      disabled={launching !== null}
                      aria-label={t.optionsLabel(ticket.key)}
                      title={armed === `opts:${ticket.key}` ? t.runAnyway : t.optionsTitle}
                    >
                      <Icon name="settings" size={13} />
                    </button>
                  </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Getting started: shown only while there are no runs. */
function Onboarding({ jiraConnected, onOpenSettings, onNewRun, t }: { jiraConnected: boolean; onOpenSettings: () => void; onNewRun: () => void; t: Text }) {
  return (
    <div className="card onboarding">
      <h3 className="title">{t.startTitle}</h3>
      <ol className="steps">
        <li className={jiraConnected ? 'done' : ''}>
          <span className="step-n">{jiraConnected ? <Icon name="check" size={14} /> : 1}</span>
          <div>
            <b>{t.stepJira}</b>
            <p className="hint">{t.stepJiraHint}</p>
          </div>
          {!jiraConnected && <button className="btn" onClick={onOpenSettings}>{t.connect}</button>}
        </li>
        <li>
          <span className="step-n">2</span>
          <div>
            <b>{t.stepRun}</b>
            <p className="hint">{t.stepRunHint}</p>
          </div>
          <button className="btn primary" onClick={onNewRun}>{t.newRun}</button>
        </li>
      </ol>
    </div>
  );
}

export function Dashboard({
  state, jiraLoading, onRefreshJira, onTicket, onOrchestrate, launching, onRegression, onValidateAll, onQueueMove, onQueueRemove, onQueueResume, onSmoke,
  onDismissAutomation, onOpenReport, onNewRun, onOpenSettings, onCheckScenarios, onOpenScenarios,
}: DashboardProps) {
  const [period, setPeriod] = useState<Period>(30);
  /** The number whose breakdown is open, if any. */
  const [detail, setDetail] = useState<KpiDetail | null>(null);
  const [coverage, setCoverage] = useState(false);
  /** The Regression, Functional or Performance card whose "What it covers" is open. */
  const [suiteCoverage, setSuiteCoverage] = useState<SuiteKind | null>(null);
  const scenarioKinds = { read: state.scenarios.items.filter((s) => s.kind === 'read').length, write: state.scenarios.items.filter((s) => s.kind === 'write').length };
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  const { settings, runs, jira, automations } = state;
  // Memoized by value so stats are only recomputed when the day changes.
  const todayYmd = toYmd(new Date(now));
  const today = useMemo(() => parseYmd(todayYmd), [todayYmd]);

  // The same Jira bug found by several runs (for example, on QA and on STG) counts once.
  const bugKeys = useMemo(() => bugKeysByRun(automations), [automations]);
  const view = useMemo(() => {
    // Runs in test mode are rehearsals: listed in Recent runs and Runs, but not in the numbers or charts.
    const counted = countedRuns(runs);
    const inPeriod = filterByPeriod(counted, period, today);
    const todayRuns = counted.filter((r) => r.date === todayYmd);
    return {
      inPeriod,
      rehearsals: filterByPeriod(runs, period, today).length - inPeriod.length,
      summary: summarize(inPeriod, bugKeys),
      today: summarize(todayRuns, bugKeys),
      buckets: buildBuckets(counted, period, today, lang),
      byType: countByType(inPeriod),
      lastByType: lastRunByType(counted),
      perTicket: countByTicket(runs),
      todayCount: todayRuns.length,
      previous: previousPeriod(runs, period, today, bugKeys),
      streak: dayStreak(runs, today),
      bestWeek: bestWeek(runs),
    };
  }, [runs, period, today, todayYmd, lang, bugKeys]);
  const series = useMemo(() => bucketSummaries(runs, view.buckets, bugKeys), [runs, view.buckets, bugKeys]);
  const step = useMemo(() => nextStep(state, now), [state, now]);

  const { summary, previous } = view;
  interface Kpi {
    label: string;
    value: string | number;
    sub: string;
    tone?: string;
    series: Array<number | null>;
    line?: boolean;
    change: Change | null;
    /** Which direction is good news; null when neither is (more bugs found, more time). */
    good: 'up' | 'down' | null;
    /** The breakdown a click on the card opens. */
    opens?: KpiDetail;
  }
  const kpis: Kpi[] = [
    {
      label: t.kpiExecutions, value: summary.executions, sub: t.today(view.todayCount),
      series: series.map((s) => s.executions), change: change(summary.executions, previous?.executions ?? null, 'percent'), good: 'up',
    },
    {
      label: t.kpiCases, value: summary.cases, sub: `${summary.failed} failed · ${summary.blocked} blocked`,
      series: series.map((s) => s.cases), change: change(summary.cases, previous?.cases ?? null, 'percent'), good: 'up', opens: 'cases',
    },
    {
      label: 'Pass rate',
      value: summary.passRate === null ? '—' : `${summary.passRate}%`,
      sub: summary.passRateBasis === 'none'
        ? t.noData
        : t.passBasis(summary.passNumerator, summary.passDenominator, summary.passRateBasis === 'cases'),
      tone: summary.passRate === null ? undefined : summary.passRate >= 90 ? 'ok' : summary.passRate >= 70 ? 'warn' : 'bad',
      series: series.map((s) => s.passRate), line: true,
      change: change(summary.passRate, previous?.passRate ?? null, 'points'), good: 'up',
    },
    {
      label: t.kpiBugs, value: summary.bugs, sub: summary.bugs ? t.inPeriod : t.noneInPeriod, tone: summary.bugs ? 'bad' : undefined,
      series: series.map((s) => s.bugs), change: change(summary.bugs, previous?.bugs ?? null, 'percent'), good: null, opens: 'bugs',
    },
    {
      label: t.kpiTime, value: `${(summary.minutes / 60).toFixed(1)} h`, sub: `${summary.minutes} min`,
      series: series.map((s) => s.minutes), change: change(summary.minutes, previous?.minutes ?? null, 'percent'), good: null,
    },
  ];
  const maxByType = view.byType[0]?.total ?? 1;
  const daily = period === 7 || period === 30;
  const majors = settings.types.filter((t) => t.major);
  /** The highlighted suite that shows the checks of the scenarios, once some scenario can be checked. */
  const perfMajor = hasPerf(state.scenarios.items, state.perf) ? majors.find((m) => isPerformanceType(m.name)) : undefined;

  return (
    <section className="dashboard">
      <div className="hero">
        <div>
          <h2>{greeting(new Date(now), lang)}</h2>
          <p className="hint cap">{longDate(new Date(now), lang)}</p>
        </div>
      </div>

      <TodayPanel
        runsToday={view.todayCount}
        casesToday={view.today.cases}
        bugsToday={view.today.bugs}
        goal={settings.dailyGoal ?? DEFAULT_DAILY_GOAL}
        streak={view.streak}
        step={step}
        launching={launching}
        now={now}
        onOrchestrate={(ticket) => onOrchestrate(ticket)}
        onTicket={onTicket}
      />

      <SetupBanner setup={state.setup} onOpenSettings={onOpenSettings} />

      {runs.length === 0 && (
        <Onboarding jiraConnected={jira.connection === 'connected'} onOpenSettings={onOpenSettings} onNewRun={onNewRun} t={t} />
      )}

      <JiraTickets
        jira={jira}
        loading={jiraLoading}
        ticketBase={settings.ticketBase}
        perTicket={view.perTicket}
        onRefresh={onRefreshJira}
        onTicket={onTicket}
        onOrchestrate={onOrchestrate}
        launching={launching}
        onOpenSettings={onOpenSettings}
        automations={state.automations}
        onOpenReport={onOpenReport}
        qa={settings.qa}
        launchApprovals={settings.launchApprovals}
        approvalsKnown={approvalsConfirmed(state)}
        queue={state.queue.items}
        claims={state.team.claims}
        validateCount={ticketsToValidate(state).length}
        onValidateAll={onValidateAll}
        t={t}
      />

      <QueuePanel state={state} onMove={onQueueMove} onRemove={onQueueRemove} onResume={onQueueResume} />

      <div className="row section-head">
        <h2>{t.summary}</h2>
        <div className="spacer" />
        <div className="seg" role="group" aria-label={t.periodLabel}>
          {PERIODS.map((p) => (
            <button key={p} className={p === period ? 'on' : ''} aria-pressed={p === period} onClick={() => setPeriod(p)}>
              {t.period(p)}
            </button>
          ))}
        </div>
      </div>

      <div className="kpis">
        {kpis.map((kpi) => (
          <div key={kpi.label} className={`card kpi${kpi.opens ? ' opens' : ''}`}>
            <div className="lbl">
              {kpi.label}
              {kpi.opens && <> <Icon name="chevron" size={12} /></>}
            </div>
            <div className="kpi-row">
              <div className={`val${kpi.tone ? ` text-${kpi.tone}` : ''}`}>{kpi.value}</div>
              <Sparkline values={kpi.series} line={kpi.line} />
            </div>
            {period !== 0 && <Delta value={kpi.change} good={kpi.good} label={t.versus(period)} />}
            <div className="sub">{kpi.sub || ' '}</div>
            {kpi.opens && (
              <button type="button" className="kpi-open" aria-label={t.openKpi(kpi.label, kpi.value)} onClick={() => setDetail(kpi.opens!)} />
            )}
          </div>
        ))}
      </div>
      {coverage && <SmokeCoverageDialog sites={settings.qa.sites} onClose={() => setCoverage(false)} />}
      {suiteCoverage && <SuiteCoverageDialog kind={suiteCoverage} scenarios={scenarioKinds} onClose={() => setSuiteCoverage(null)} />}
      {detail && (
        <KpiDetailDialog
          detail={detail}
          period={period}
          runs={view.inPeriod}
          automations={automations}
          typeOf={(r) => findType(settings, r.typeId)}
          ticketBase={settings.ticketBase}
          onOpenReport={(a) => onOpenReport(a)}
          onClose={() => setDetail(null)}
        />
      )}
      {(view.bestWeek || view.streak.best > 0) && (
        <p className="hint records">
          <span className="records-label">{t.records}</span>
          {[
            view.bestWeek ? t.bestWeek(view.bestWeek.runs, formatDmy(view.bestWeek.from, lang)) : '',
            view.streak.best > 0 ? t.bestStreak(view.streak.best) : '',
          ].filter(Boolean).join(' · ')}
        </p>
      )}
      {view.rehearsals > 0 && <p className="hint rehearsals">{t.rehearsals(view.rehearsals)}</p>}

      {majors.length > 0 && (
        <div className="majors">
          {majors.map((type) => {
            const last = view.lastByType.get(type.id);
            if (type === perfMajor && state.perf) return <PerfMajor key={type.id} type={type} last={last} items={state.scenarios.items} perf={state.perf} onCheck={onCheckScenarios} onOpen={onOpenScenarios} onCoverage={() => setSuiteCoverage('performance')} />;
            const covers = suiteKind(type.name);
            const kind = isSmokeType(type.name) ? 'smoke' : isRegressionType(type.name) ? 'regression' : null;
            const busy = kind ? runningOf(state.automations, kind) : undefined;
            return (
              <div key={type.id} className="card major" style={{ borderLeftColor: type.color }}>
                <div className="major-head">
                  <div className="name"><span className="star">★</span> {type.name}</div>
                  {busy ? (
                    <button className="status-pill tone-prog pulsing pill-btn" onClick={() => onOpenReport(busy)} title={t.seeProgress}>
                      <i />{t.running}
                    </button>
                  ) : last && <ResultPill result={last.result} />}
                </div>
                {last ? (
                  <div className="meta">
                    <b>{last.title}</b>
                    <br />
                    {formatDmy(last.date, lang)} · {relativeDay(last.date, today, lang)}{last.env ? ` · ${last.env}` : ''}
                  </div>
                ) : (
                  <div className="meta">{t.noRunsOf(type.name)}</div>
                )}
                <div className="meta">{t.countInPeriod(view.inPeriod.filter((r) => r.typeId === type.id).length)}</div>
                {isSmokeType(type.name) && (
                  <div className="meta smoke-about">
                    <span>{t.smokeAbout(SMOKE_AREAS.length)}</span>
                    <button type="button" className="link-btn" aria-label={t.smokeCoversLabel} onClick={() => setCoverage(true)}>{t.smokeCovers}</button>
                  </div>
                )}
                {covers && (
                  <div className="meta smoke-about">
                    <span>{covers === 'performance' ? `${scenarioKinds.read + scenarioKinds.write} ` : ''}{SUITE_COVERAGE[covers].about[lang]}</span>
                    <button type="button" className="link-btn" aria-label={SUITE_COVERAGE[covers].title[lang]} onClick={() => setSuiteCoverage(covers)}>{t.smokeCovers}</button>
                  </div>
                )}
                {isRegressionType(type.name) && (() => {
                  const active = runningOf(state.automations, 'regression');
                  const waiting = queuedOf(state.queue.items, 'regression');
                  return active ? (
                    <button className="btn small major-run running" onClick={() => onOpenReport(active)} title={t.seeProgress}>
                      <i className="run-dot" /> {t.runningFor(active.target || 'testomat.io', elapsedMin(active, now))}
                    </button>
                  ) : waiting ? (
                    <span className="btn small major-run queued" title={t.queuedTitle}>
                      <Icon name="clock" size={13} /> {t.queuedAt(queuePosition(state.queue.items, waiting))}
                    </span>
                  ) : (
                    <button className="btn small major-run" onClick={onRegression} title={t.regressionTitle}>
                      <Icon name="play" size={13} /> {t.runRegression}
                    </button>
                  );
                })()}
                {isSmokeType(type.name) && (
                  <div className="major-run btn-row">
                    {settings.qa.sites.map((site) => {
                      const active = runningOf(state.automations, 'smoke', site.name);
                      const waiting = queuedOf(state.queue.items, 'smoke', site.name);
                      return active ? (
                        <button key={site.id} className="btn small running" onClick={() => onOpenReport(active)} title={t.seeProgress}>
                          <i className="run-dot" /> {t.runningFor(site.name, elapsedMin(active, now))}
                        </button>
                      ) : waiting ? (
                        <span key={site.id} className="btn small queued" title={t.queuedTitle}>
                          <Icon name="clock" size={13} /> {`${site.name} · ${t.queuedAt(queuePosition(state.queue.items, waiting))}`}
                        </span>
                      ) : (
                      <button
                        key={site.id}
                        className="btn small"
                        onClick={() => onSmoke(site.id)}
                        disabled={launching !== null}
                        title={t.smokeTitle(site.url)}
                      >
                        <Icon name="play" size={13} />
                        {launching === `smoke:${site.id}` ? t.openingTerminal : t.smokeOn(site.name)}
                      </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <PerfCard items={state.scenarios.items} perf={state.perf} onCheck={onCheckScenarios} onOpen={onOpenScenarios} canCheck={!perfMajor} onCoverage={perfMajor ? undefined : () => setSuiteCoverage('performance')} />

      <Automations automations={state.automations} runs={state.runs} onDismiss={onDismissAutomation} onOpen={onOpenReport} />

      <div className="grid2 even">
        <div className="card">
          <h3>{t.activity(daily, view.buckets.length)}</h3>
          <ActivityChart buckets={view.buckets} t={t} />
        </div>
        <div className="card">
          <h3>{t.byType}</h3>
          {view.byType.length === 0 ? (
            <div className="empty-msg">{t.noneInPeriodRuns}</div>
          ) : (
            view.byType.map((entry) => {
              const type = findType(settings, entry.typeId);
              return (
                <div key={entry.typeId} className="hbar">
                  <div className="nm" title={type.name}>
                    {type.major && <span className="star">★ </span>}
                    {type.name}
                  </div>
                  <div className="track">
                    <div style={{ display: 'flex', width: `${(entry.total / maxByType) * 100}%` }}>
                      <Segments counts={entry.counts} />
                    </div>
                  </div>
                  <div className="n">{entry.total}</div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <LatestRuns runs={runs} settings={settings} />
    </section>
  );
}
