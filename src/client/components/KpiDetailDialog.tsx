import { useMemo } from 'react';
import { formatDmy } from '../../shared/dates';
import { bugBreakdown, caseBreakdown, sortRuns, type Period } from '../../shared/stats';
import type { Automation, Settings, TestRun } from '../../shared/types';
import { reportIn } from './Automations';
import { useLang, useText } from '../i18n';
import { Icon, RunsTable, TicketLink, useModalDialog } from './ui';

export type KpiDetail = 'bugs' | 'cases';

const TEXT = {
  es: {
    close: 'Cerrar',
    period: (p: Period) => (p === 0 ? 'Todo el historial' : `Últimos ${p} días`),
    bugsTitle: 'Bugs encontrados',
    casesTitle: 'Casos ejecutados',
    bugsSummary: (n: number, runs: number) => `${n} ${n === 1 ? 'bug' : 'bugs'} en ${runs} ${runs === 1 ? 'ejecución' : 'ejecuciones'}`,
    bugsRule: 'Un bug con la misma clave de Jira encontrado en varias ejecuciones cuenta una vez. Los ensayos en modo prueba no cuentan.',
    casesSummary: (n: number, runs: number) => `${n} ${n === 1 ? 'caso' : 'casos'} en ${runs} ${runs === 1 ? 'ejecución' : 'ejecuciones'}`,
    casesRule: 'Suma de los passed, failed y blocked que registró cada ejecución. Los ensayos en modo prueba no cuentan.',
    withoutCases: (n: number) => `${n} ${n === 1 ? 'ejecución del período no registró casos' : 'ejecuciones del período no registraron casos'}.`,
    noBugs: 'No se encontraron bugs en el período.',
    noCases: 'Ninguna ejecución del período registró casos.',
    foundIn: 'Encontrado en',
    alsoIn: 'También en',
    report: 'Reporte',
    openReport: (what: string) => `Abrir el reporte de ${what}`,
    openBug: (key: string) => `Abrir ${key} en Jira`,
    uncounted: (n: number) => `No cuenta: el registro de esta ejecución dice ${n} ${n === 1 ? 'bug' : 'bugs'}.`,
    unlistedTitle: 'Contados sin detalle',
    unlistedHint: 'Ejecuciones que registraron más bugs de los que lista su reporte (por ejemplo, registradas a mano).',
    unlisted: (n: number) => `${n} ${n === 1 ? 'bug' : 'bugs'}`,
  },
  en: {
    close: 'Close',
    period: (p: Period) => (p === 0 ? 'All time' : `Last ${p} days`),
    bugsTitle: 'Bugs found',
    casesTitle: 'Cases executed',
    bugsSummary: (n: number, runs: number) => `${n} ${n === 1 ? 'bug' : 'bugs'} in ${runs} ${runs === 1 ? 'run' : 'runs'}`,
    bugsRule: 'A bug with the same Jira key found by several runs counts once. Runs in test mode do not count.',
    casesSummary: (n: number, runs: number) => `${n} ${n === 1 ? 'case' : 'cases'} in ${runs} ${runs === 1 ? 'run' : 'runs'}`,
    casesRule: 'The sum of the passed, failed and blocked each run recorded. Runs in test mode do not count.',
    withoutCases: (n: number) => `${n} ${n === 1 ? 'run in the period recorded no cases' : 'runs in the period recorded no cases'}.`,
    noBugs: 'No bugs were found in the period.',
    noCases: 'No run in the period recorded cases.',
    foundIn: 'Found in',
    alsoIn: 'Also in',
    report: 'Report',
    openReport: (what: string) => `Open the report of ${what}`,
    openBug: (key: string) => `Open ${key} in Jira`,
    uncounted: (n: number) => `Not counted: this run's record says ${n} ${n === 1 ? 'bug' : 'bugs'}.`,
    unlistedTitle: 'Counted without detail',
    unlistedHint: 'Runs that recorded more bugs than their report lists (logged by hand, for example).',
    unlisted: (n: number) => `${n} ${n === 1 ? 'bug' : 'bugs'}`,
  },
};

interface KpiDetailDialogProps {
  detail: KpiDetail;
  period: Period;
  /** The runs the card counts: the period's, without rehearsals. */
  runs: readonly TestRun[];
  automations: readonly Automation[];
  settings: Settings;
  onOpenReport: (automation: Automation) => void;
  onClose: () => void;
}

/** What makes up a dashboard number: the bugs behind "Bugs found", or the runs behind "Cases executed". */
export function KpiDetailDialog({ detail, period, runs, automations, settings, onOpenReport, onClose }: KpiDetailDialogProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const dialog = useModalDialog();
  const automationById = useMemo(() => new Map(automations.map((a) => [a.id, a])), [automations]);
  const automationByRun = useMemo(() => new Map(automations.filter((a) => a.runId).map((a) => [a.runId!, a])), [automations]);
  // Titles and modules in the language of the app, as the reports show them.
  const bugs = useMemo(() => {
    if (detail !== 'bugs') return null;
    const localized = automations.map((a) => ({ id: a.id, runId: a.runId, details: reportIn(a, lang).details }));
    const order = new Map(sortRuns(runs).map((r, i) => [r.id, i]));
    const b = bugBreakdown(runs, localized);
    const newest = (r: TestRun): number => order.get(r.id) ?? 0;
    return {
      ...b,
      bugs: [...b.bugs].sort((x, y) => newest(x.run) - newest(y.run)),
      unlisted: [...b.unlisted].sort((x, y) => newest(x.run) - newest(y.run)),
      runCount: new Set([...b.bugs.filter((x) => !x.uncounted).map((x) => x.run.id), ...b.unlisted.map((u) => u.run.id)]).size,
    };
  }, [detail, automations, runs, lang]);
  const cases = useMemo(() => (detail === 'cases' ? caseBreakdown(runs) : null), [detail, runs]);

  const runLabel = (r: TestRun): string => `${formatDmy(r.date, lang)} · ${r.env} · ${r.title}`;
  const reportButton = (automation: Automation | undefined, r: TestRun) =>
    automation ? (
      <button type="button" className="btn small" onClick={() => onOpenReport(automation)} aria-label={t.openReport(runLabel(r))}>
        {t.report}
      </button>
    ) : null;

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="kpi-detail-title" className="report-dialog kpi-detail">
      <div className="report">
        <div className="dialog-head">
          <div>
            <h2 id="kpi-detail-title">{detail === 'bugs' ? t.bugsTitle : t.casesTitle}</h2>
            <p className="hint">
              {t.period(period)}
              {bugs && ` · ${t.bugsSummary(bugs.total, bugs.runCount)}`}
              {cases && ` · ${t.casesSummary(cases.total, cases.runs.length)}`}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        {bugs && (
          <>
            <p className="hint kpi-rule">{t.bugsRule}</p>
            {bugs.bugs.length === 0 && bugs.unlisted.length === 0 ? (
              <p className="rep-empty">{t.noBugs}</p>
            ) : (
              <ul className="rep-bugs kpi-bugs">
                {bugs.bugs.map((b, i) => (
                  <li key={i} className={b.uncounted ? 'uncounted' : undefined}>
                    {b.bug.severity && <span className="rep-sev">{b.bug.severity}</span>}
                    <div>
                      <span>
                        {b.bug.key && <b>{b.bug.key} · </b>}
                        {b.bug.title}
                      </span>
                      {b.bug.module && <span className="hint">{b.bug.module}</span>}
                      <span className="hint">
                        {t.foundIn} {runLabel(b.run)}
                        {b.run.ticket && <> · <TicketLink ticket={b.run.ticket} base={settings.ticketBase} /></>}
                      </span>
                      {b.alsoIn.length > 0 && (
                        <span className="hint rep-also">{t.alsoIn} {b.alsoIn.map((r) => `${formatDmy(r.date, lang)} · ${r.env}`).join(', ')}</span>
                      )}
                      {b.uncounted && <span className="hint text-warn">{t.uncounted(b.run.bugs ?? 0)}</span>}
                    </div>
                    {reportButton(automationById.get(b.automationId), b.run)}
                    {b.bug.link && (
                      <a className="icon-btn" href={b.bug.link} target="_blank" rel="noopener noreferrer" aria-label={t.openBug(b.bug.key || b.bug.title)} title={t.openBug(b.bug.key || b.bug.title)}>
                        <Icon name="external" size={14} />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {bugs.unlisted.length > 0 && (
              <div className="kpi-unlisted">
                <h3>{t.unlistedTitle}</h3>
                <p className="hint">{t.unlistedHint}</p>
                <ul className="rep-bugs">
                  {bugs.unlisted.map((u) => (
                    <li key={u.run.id}>
                      <span className="rep-sev">{t.unlisted(u.count)}</span>
                      <div>
                        <span>{runLabel(u.run)}</span>
                        {u.run.ticket && <span className="hint"><TicketLink ticket={u.run.ticket} base={settings.ticketBase} /></span>}
                      </div>
                      {reportButton(automationByRun.get(u.run.id), u.run)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {cases && (
          <>
            <p className="hint kpi-rule">{t.casesRule}</p>
            <div className="tablewrap">
              <RunsTable
                runs={cases.runs}
                settings={settings}
                empty={t.noCases}
                actions={(r) => reportButton(automationByRun.get(r.id), r)}
              />
            </div>
            {cases.withoutCases > 0 && <p className="hint kpi-rule">{t.withoutCases(cases.withoutCases)}</p>}
          </>
        )}
      </div>
    </dialog>
  );
}
