import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listSavedReports, saveFinishedReports } from '../src/server/workReports';
import type { Automation, TestRun, TestType } from '../src/shared/types';
import { buildWorkReport, reportPeriod, workReportHtml, workReportText, type WorkReportInput } from '../src/shared/workReport';
import { startServer } from './helpers';

/**
 * Contract (v1.26.0, USER-GUIDE "Work report"):
 * - A report covers a calendar week (Monday to Sunday) or month, this one or one before it.
 * - It counts the runs dated in the period, leaving out runs in test mode and regressions in test mode.
 * - Validated tickets appear once each, with their final verdict and, after a retest, every verdict in order.
 * - Bugs come from the QA reports; a Jira key in several reports appears once.
 * - Runs logged by hand (not launched with Claude) are grouped by test type.
 * - The HTML file is standalone: everything Claude or Jira wrote is escaped, and only http(s) links become links.
 * - The channel text has the headline numbers and the tickets with their final verdict.
 * - When a week or a month ends, the app keeps its report once in `reports/`, only if something
 *   was tested, and never rewrites a file already there.
 */

const TYPES: TestType[] = [
  { id: 't-ticket', name: 'Ticket', major: false, color: '#000' },
  { id: 't-smoke', name: 'Smoke', major: true, color: '#000' },
  { id: 't-explor', name: 'Exploratory', major: false, color: '#000' },
];

let seq = 0;
const run = (date: string, extra: Partial<TestRun> = {}): TestRun => ({
  id: `r${++seq}`, createdAt: seq, date, typeId: 't-ticket', title: 'Run', ticket: '', env: 'QA', result: 'passed',
  passed: null, failed: null, blocked: null, bugs: null, minutes: null, notes: '', testMode: false, ...extra,
});
const automation = (kind: Automation['kind'], target: string, runId: string | null, extra: Partial<Automation> = {}): Automation => ({
  id: `a${++seq}`, kind, target, title: kind === 'orchestrator' ? 'QA orchestrator: Old title' : `Smoke ${target}`, env: 'QA',
  startedAt: 1, finishedAt: 2, verdict: kind === 'orchestrator' ? 'PASSED' : 'GO', summary: '', link: '', details: null, runId, pid: null,
  logFile: '', lang: 'en', translations: {}, dryRun: false, fullCoverage: false, site: 'qa', ticketType: '', queued: null, ...extra,
});
const bug = (key: string, title: string) => ({ title, severity: 'Major', key, link: key ? `https://jira.example/browse/${key}` : '', module: '' });
const details = (bugs: ReturnType<typeof bug>[], build = '') => ({ build, modules: [], bugs, notes: '', jiraComment: null });

/** November 2026: a ticket failed then passed, a smoke, a rehearsal, a dry-run regression, a hand-logged run; plus October noise. */
function november(): WorkReportInput {
  const first = run('2026-11-03', { passed: 4, failed: 1, minutes: 60, bugs: 1 });
  const retest = run('2026-11-10', { passed: 5, minutes: 30 });
  const smokeRun = run('2026-11-12', { typeId: 't-smoke', env: 'STG', passed: 20, failed: 0, blocked: 2, minutes: 45, bugs: 2 });
  const rehearsal = run('2026-11-13', { passed: 99, testMode: true });
  // A regression in test mode keeps its record in test mode.
  const dryRun = run('2026-11-14', { passed: 50, testMode: true });
  const byHand = run('2026-11-20', { typeId: 't-explor', result: 'failed', minutes: 15 });
  const october = run('2026-10-31', { passed: 7 });
  return {
    runs: [first, retest, smokeRun, rehearsal, dryRun, byHand, october],
    automations: [
      automation('orchestrator', 'AVM-7012', first.id, { verdict: 'FAILED', details: details([bug('AVM-8001', 'Totals wrong')]) }),
      automation('orchestrator', 'AVM-7012', retest.id, { verdict: 'PASSED', fullCoverage: true }),
      // The smoke found the same bug again: it counts once.
      automation('smoke', 'STG', smokeRun.id, { verdict: 'NO-GO', env: 'STG', site: 'stg', details: details([bug('avm-8001', 'Totals wrong'), bug('', 'Slow login')], 'main-B.js') }),
      automation('orchestrator', 'AVM-9999', rehearsal.id, { verdict: 'PASSED' }),
      automation('regression', '#b333fb92', dryRun.id, { verdict: 'GO', dryRun: true }),
      automation('orchestrator', 'AVM-6000', october.id, { verdict: 'PASSED' }),
    ],
    types: TYPES,
    ticketTitles: new Map([['AVM-7012', 'Invoice totals']]),
    who: 'Ana QA',
    appVersion: '1.26.0',
  };
}

const NOVEMBER = { span: 'month', from: '2026-11-01', to: '2026-11-30' } as const;

describe('Report periods', () => {
  it('a week runs Monday to Sunday, also from a Sunday', () => {
    // Wednesday 9 December 2026.
    expect(reportPeriod('week', new Date(2026, 11, 9))).toEqual({ span: 'week', from: '2026-12-07', to: '2026-12-13' });
    expect(reportPeriod('week', new Date(2026, 11, 13, 23, 59))).toEqual({ span: 'week', from: '2026-12-07', to: '2026-12-13' });
    expect(reportPeriod('week', new Date(2026, 11, 9), 1)).toEqual({ span: 'week', from: '2026-11-30', to: '2026-12-06' });
  });

  it('a month runs from its first to its last day, across a year and in a leap February', () => {
    expect(reportPeriod('month', new Date(2026, 11, 9))).toEqual({ span: 'month', from: '2026-12-01', to: '2026-12-31' });
    expect(reportPeriod('month', new Date(2027, 0, 31), 1)).toEqual({ span: 'month', from: '2026-12-01', to: '2026-12-31' });
    expect(reportPeriod('month', new Date(2028, 2, 31), 1)).toEqual({ span: 'month', from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('Work report contents', () => {
  const report = buildWorkReport(november(), NOVEMBER, new Date(2026, 11, 1).getTime());

  it('counts only the period, leaving out rehearsals and dry runs', () => {
    // The first run, the retest, the smoke and the run logged by hand; not the rehearsal, the dry run or October.
    expect(report.summary.executions).toBe(4);
    expect(report.summary.cases).toBe(4 + 1 + 5 + 20 + 2);
    expect(report.summary.minutes).toBe(60 + 30 + 45 + 15);
    expect(report.regressions).toEqual([]);
    expect(report.tickets.map((t) => t.key)).toEqual(['AVM-7012']);
  });

  it('lists a retested ticket once, with its final verdict and its history', () => {
    expect(report.tickets).toEqual([
      { key: 'AVM-7012', title: 'Invoice totals', verdicts: ['FAILED', 'PASSED'], date: '2026-11-10', sites: ['QA'], fullCoverage: true },
    ]);
  });

  it('lists each Jira bug once, and keeps bugs without a key', () => {
    expect(report.bugs.map((b) => [b.key, b.title])).toEqual([['', 'Slow login'], ['AVM-8001', 'Totals wrong']]);
    // The dashboard rule: the same key in two reports is one bug (AVM-8001, plus the smoke's bug without a key).
    expect(report.summary.bugs).toBe(2);
  });

  it('keeps the smoke with its verdict, build and case counts', () => {
    expect(report.smokes).toEqual([{ date: '2026-11-12', target: 'STG', verdict: 'NO-GO', build: 'main-B.js', passed: 20, failed: 0, blocked: 2 }]);
  });

  it('groups the runs logged by hand by type', () => {
    expect(report.otherRuns).toEqual([
      { type: 'Exploratory', runs: 1, results: { passed: 0, failed: 1, blocked: 0, progress: 0 } },
    ]);
  });

  it('gives the channel text the numbers and the tickets with their verdicts', () => {
    const text = workReportText(report, 'en');
    expect(text.split('\n')[0]).toBe('*QA work report · November 2026* (Ana QA)');
    expect(text).toContain('• 1 ticket validated (1 PASSED)');
    expect(text).toContain('• 1 smoke test (1 NO-GO)');
    expect(text).toContain('• AVM-7012 Invoice totals: ✅ PASSED (FAILED → PASSED)');
    expect(text).toContain('• AVM-8001 Totals wrong (Major)');
    expect(text).not.toContain('AVM-9999');
    expect(workReportText(report, 'es').split('\n')[0]).toBe('*Informe de trabajo QA · Noviembre de 2026* (Ana QA)');
  });

  it('says so when nothing was tested', () => {
    const empty = buildWorkReport(november(), { span: 'week', from: '2026-12-07', to: '2026-12-13' });
    expect(workReportText(empty, 'en')).toBe('*QA work report · Week of 12/07/2026 to 12/13/2026* (Ana QA)\nNo runs in this period.');
  });
});

describe('Work report HTML', () => {
  it('escapes what Claude and Jira wrote, and links only http(s) addresses', () => {
    const input = november();
    input.ticketTitles = new Map([['AVM-7012', '<script>alert(1)</script> & "quotes"']]);
    input.automations[0]!.details = details([{ ...bug('AVM-8001', '<img src=x onerror=alert(1)>'), link: 'javascript:alert(1)' }]);
    const html = workReportHtml(buildWorkReport(input, NOVEMBER), 'en', 'https://jira.example/browse/');
    expect(html).not.toMatch(/<script|<img/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
    expect(html).not.toContain('javascript:');
    // The bug's bad link falls back to the ticket link; the ticket is linked to Jira.
    expect(html).toContain('<a href="https://jira.example/browse/AVM-8001">AVM-8001</a>');
    expect(html).toContain('<a href="https://jira.example/browse/AVM-7012">AVM-7012</a>');
  });

  it('is a standalone page: no scripts and nothing from the network', () => {
    const html = workReportHtml(buildWorkReport(november(), NOVEMBER), 'es');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).not.toMatch(/<script|<link|@import|src=/i);
    expect(html).toContain('<html lang="es">');
  });
});

describe('Automatic copies of finished periods', () => {
  const dir = () => path.join(mkdtempSync(path.join(tmpdir(), 'qa-rep-')), 'reports');
  // Wednesday 18 November 2026: last week is 9–15 November (the retest and the smoke), last month is October.
  const today = new Date(2026, 10, 18);

  it('keeps last week and last month once, and never rewrites them', () => {
    const folder = dir();
    const build = (period: Parameters<typeof buildWorkReport>[1]) => buildWorkReport(november(), period);
    expect(saveFinishedReports(folder, build, (r) => `${r.period.from}`, today)).toEqual(['qa-report-week-2026-11-09.html', 'qa-report-2026-10.html']);
    writeFileSync(path.join(folder, 'qa-report-2026-10.html'), 'edited by hand');
    expect(saveFinishedReports(folder, build, () => 'new', today)).toEqual([]);
    expect(readFileSync(path.join(folder, 'qa-report-2026-10.html'), 'utf8')).toBe('edited by hand');
    expect(readFileSync(path.join(folder, 'qa-report-week-2026-11-09.html'), 'utf8')).toBe('2026-11-09');
    expect(listSavedReports(folder).map((r) => r.name).sort()).toEqual(['qa-report-2026-10.html', 'qa-report-week-2026-11-09.html']);
  });

  it('keeps nothing for a period with nothing tested', () => {
    const folder = dir();
    const quiet = { ...november(), runs: [], automations: [] };
    expect(saveFinishedReports(folder, (p) => buildWorkReport(quiet, p), () => 'x', today)).toEqual([]);
    expect(existsSync(folder)).toBe(false);
    expect(listSavedReports(folder)).toEqual([]);
  });
});

describe('GET /api/work-report and /api/work-reports', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer();
    const { body: state } = await srv.call('GET', '/api/state');
    const data = november();
    // Dated this month, so the endpoint's "this month" finds them.
    const month = reportPeriod('month', new Date());
    const runs = data.runs.map((r) => ({ ...r, date: r.date.startsWith('2026-11') ? month.from : '2000-01-01' }));
    const imported = await srv.call('POST', '/api/import', { ...state.settings, types: [...state.settings.types, ...TYPES], runs, automations: data.automations });
    if (imported.status !== 200) throw new Error(`import failed: ${JSON.stringify(imported.body)}`);
  });
  afterAll(async () => {
    await srv.close();
  });

  it('builds the report of the period asked for, in the language asked for', async () => {
    const { status, body } = await srv.call('GET', '/api/work-report?span=month&back=0&lang=en');
    expect(status).toBe(200);
    expect(body.name).toBe(`qa-report-${reportPeriod('month', new Date()).from.slice(0, 7)}.html`);
    expect(body.empty).toBe(false);
    expect(body.counts).toEqual({ tickets: 1, smokes: 1, regressions: 0, bugs: 2, runs: 4 });
    expect(body.text).toContain('AVM-7012');
    expect(body.html).toContain('<html lang="en">');
    const older = await srv.call('GET', '/api/work-report?span=month&back=3&lang=es');
    expect(older.body.empty).toBe(true);
    expect(older.body.text).toContain('No hay ejecuciones en este período.');
  });

  it('refuses a period it does not know', async () => {
    expect((await srv.call('GET', '/api/work-report?span=year')).status).toBe(400);
    expect((await srv.call('GET', '/api/work-report?span=week&back=-1')).status).toBe(400);
  });

  it('lists the saved reports and their folder, next to the data file', async () => {
    const reports = path.join(path.dirname(srv.file), 'reports');
    const { body } = await srv.call('GET', '/api/work-reports');
    expect(body.items).toEqual([]);
    saveFinishedReports(reports, () => buildWorkReport(november(), NOVEMBER), () => 'x', new Date(2026, 11, 2));
    // A file the app did not write there is not listed.
    writeFileSync(path.join(reports, 'notes.txt'), 'mine');
    const after = await srv.call('GET', '/api/work-reports');
    expect(after.body.items.map((i: { name: string }) => i.name).sort()).toEqual(['qa-report-2026-11.html', 'qa-report-week-2026-11-23.html']);
    expect(after.body.dir.endsWith('/reports')).toBe(true);
  });
});
