import { addDays, relativeTime, startOfDay } from '../../shared/dates';
import type { Automation, AutomationKind, Lang, TestRun, Verdict } from '../../shared/types';
import { Icon } from './icons';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';

interface AutomationsProps {
  automations: Automation[];
  runs: TestRun[];
  onDismiss: (automation: Automation) => void;
  onOpen: (automation: Automation) => void;
}

/** In-progress automation of that kind (and target, if given): used to show "Running" on the dashboard. */
export function runningOf(automations: Automation[], kind: AutomationKind, target?: string): Automation | undefined {
  return automations.find((a) => a.finishedAt === null && a.kind === kind && (target === undefined || a.target === target));
}

/**
 * Summary and report of an automation in the app's language: the original if Claude
 * wrote it in that language, otherwise its translation. `pending` means it is not translated yet.
 */
export function reportIn(a: Automation, lang: Lang): { summary: string; details: Automation['details']; pending: boolean } {
  if (a.lang === lang || a.finishedAt === null) return { summary: a.summary, details: a.details, pending: false };
  const translation = a.translations[lang];
  if (!translation) return { summary: a.summary, details: a.details, pending: a.summary !== '' || a.details !== null };
  // The Jira comment is never translated: always the original.
  // Nor are the prepared bugs, which change as the tester creates them.
  const details = translation.details && a.details ? { ...translation.details, jiraComment: a.details.jiraComment, preparedBugs: a.details.preparedBugs ?? [] } : a.details;
  return { summary: translation.summary || a.summary, details, pending: false };
}

/** Minutes since it started, for "Running · 5 min". */
export const elapsedMin = (a: Automation, now = Date.now()): number => Math.max(0, Math.floor((now - a.startedAt) / 60_000));

/** After this long without a report, assume Claude never reported. */
const STALE_MS = 12 * 60 * 60_000;
/** The latest ones always shown, also from earlier days, so the section is not empty in the morning. */
const SHOWN = 6;

/** Days listed in full: today and the 9 before. */
const DAYS_SHOWN = 10;

const isStale = (a: Automation, now: number): boolean => a.finishedAt === null && now - a.startedAt > STALE_MS;
/** Worked on since `from`: in progress, or started or finished since then (one launched the night before may end after). */
const workedOnSince = (a: Automation, now: number, from: number): boolean => Math.max(a.startedAt, a.finishedAt ?? (isStale(a, now) ? 0 : now)) >= from;
const isOfToday = (a: Automation, now: number): boolean => workedOnSince(a, now, startOfDay(new Date(now)).getTime());
const isOfLastDays = (a: Automation, now: number): boolean => workedOnSince(a, now, addDays(startOfDay(new Date(now)), 1 - DAYS_SHOWN).getTime());

export const KIND_LABEL: Record<Lang, Record<AutomationKind, string>> = {
  es: { smoke: 'Smoke', regression: 'Regression', orchestrator: 'Orquestador' },
  en: { smoke: 'Smoke', regression: 'Regression', orchestrator: 'Orchestrator' },
};

const TEXT = {
  es: {
    title: 'Ejecuciones de QA automatizadas',
    sub: 'Smoke, regresión y validación de tickets que corren solas con Claude. Cada una aparece en Registros al lanzarla y se completa con su veredicto. Pulsa una para ver su reporte QA.',
    today: (n: number) => `${n} hoy`,
    stale: 'Sin resultado', running: 'En curso', launched: (min: number) => `Corriendo en segundo plano · ${min} min`,
    viewReport: 'Ver el reporte QA', viewReportOf: (what: string) => `Ver el reporte QA de ${what}`,
    openLink: 'Abrir el reporte', dismiss: 'Detener y descartar esta ejecución',
  },
  en: {
    title: 'Automated QA runs',
    sub: 'Smoke tests, regressions and ticket validations that Claude runs on its own. Each one shows up in Runs when launched and is completed with its verdict. Click one to see its QA report.',
    today: (n: number) => `${n} today`,
    stale: 'No result', running: 'Running', launched: (min: number) => `Running in the background · ${min} min`,
    viewReport: 'View QA report', viewReportOf: (what: string) => `View QA report for ${what}`,
    openLink: 'Open the report', dismiss: 'Stop and dismiss this run',
  },
};

export const VERDICT_TONE: Record<Verdict, string> = {
  GO: 'ok', 'GO W/C': 'warn', PASSED: 'ok', 'PASSED W/F': 'warn', BLOCKED: 'warn', 'NO-GO': 'bad', FAILED: 'bad',
};

function counts(run: TestRun | undefined): string {
  if (!run) return '';
  const parts = [
    run.passed !== null && `${run.passed} passed`,
    run.failed ? `${run.failed} failed` : false,
    run.blocked ? `${run.blocked} blocked` : false,
    run.bugs ? `${run.bugs} ${run.bugs === 1 ? 'bug' : 'bugs'}` : false,
  ].filter(Boolean);
  return parts.join(' · ');
}

/** Automations launched with Claude (smoke, regression, orchestrator): in progress and with their verdict. */
export function Automations({ automations, runs, onDismiss, onOpen }: AutomationsProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const now = useNow();
  if (automations.length === 0) return null;
  const byId = new Map(runs.map((r) => [r.id, r]));
  const today = automations.filter((a) => isOfToday(a, now)).length;

  return (
    <div className="card automations">
      <div className="card-head">
        <div>
          <h3 className="title">{t.title}</h3>
          <div className="card-sub">
            <span className="hint">{t.sub}</span>
          </div>
        </div>
        {today > 0 && <span className="hint auto-today">{t.today(today)}</span>}
      </div>
      <ul className="auto-list">
        {automations.filter((a, i) => i < SHOWN || a.finishedAt === null || isOfLastDays(a, now)).map((a) => {
          const running = a.finishedAt === null;
          const stale = isStale(a, now);
          const run = a.runId ? byId.get(a.runId) : undefined;
          return (
            <li key={a.id} className="auto-row" onClick={() => onOpen(a)} title={t.viewReport}>
              <span className={`auto-kind kind-${a.kind}`}>{KIND_LABEL[lang][a.kind]}</span>
              <span className="auto-target">
                <b title={a.title}>{a.target || 'testomat.io'}</b>
                <span className="hint">{a.env}</span>
              </span>
              {running ? (
                <span className={`status-pill ${stale ? 'tone-muted' : 'tone-prog pulsing'}`}>
                  <i />
                  {stale ? t.stale : t.running}
                </span>
              ) : (
                <span className={`status-pill tone-${a.verdict ? VERDICT_TONE[a.verdict] : 'muted'}`}>
                  <i />
                  {a.verdict}
                </span>
              )}
              <span className="auto-detail">
                {running ? (
                  <span className="hint">{t.launched(elapsedMin(a, now))}</span>
                ) : (
                  <>
                    {counts(run) && <span>{counts(run)}</span>}
                    {(() => {
                      const { summary } = reportIn(a, lang);
                      return summary && <span className="hint auto-summary" title={summary}>{summary}</span>;
                    })()}
                    <span className="hint">{relativeTime(a.finishedAt!, now, lang)}</span>
                  </>
                )}
              </span>
              <span className="auto-actions" onClick={(e) => e.stopPropagation()}>
                <button className="icon-btn" onClick={() => onOpen(a)} title={t.viewReport} aria-label={t.viewReportOf(`${KIND_LABEL[lang][a.kind]} ${a.target}`)}>
                  <Icon name="eye" size={14} />
                </button>
                {a.link && (
                  <a className="icon-btn" href={a.link} target="_blank" rel="noopener noreferrer" title={t.openLink} aria-label={t.openLink}>
                    <Icon name="external" size={14} />
                  </a>
                )}
                {running && (
                  <button className="icon-btn" onClick={() => onDismiss(a)} title={t.dismiss} aria-label={t.dismiss}>
                    <Icon name="close" size={14} />
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
