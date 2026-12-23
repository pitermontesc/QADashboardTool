import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listSavedReports, saveFinishedReports } from '../src/server/workReports';
import type { Automation, TestRun, TestType } from '../src/shared/types';
import { buildWorkReport, periodFileName, periodName, reportPeriod, sprintPeriod, workReportHtml, workReportText, type WorkReportInput } from '../src/shared/workReport';
import { addDays, toYmd } from '../src/shared/dates';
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
 *
 * Contract added by sprint (v1.33.0, asked by the QA for the PM: "TCs created, TCs executed, by sprint"):
 * - A report can cover a sprint of the connected Jira board, this one or one before it: whole local days,
 *   and no day belongs to two sprints.
 * - It says how many test cases were created in the period: the [TC] `Tests` items the connected user created
 *   in it, so one carried over to the next sprint counts once. The cases of the runs are the TCs executed.
 * - Without Jira, or when it fails, the week and the month still come out, without that number and saying why.
 * - A finished sprint's report is kept like the others. While Jira fails, a copy waits up to 3 days for the number.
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
    // 4+1, 5 and 20+2 cases; Jira is not connected, so the created ones are unknown.
    expect(body.counts).toEqual({ tcsCreated: null, tcsExecuted: 32, tickets: 1, smokes: 1, regressions: 0, bugs: 2, runs: 4 });
    expect(body.jiraError).toBeNull();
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

describe('Sprint periods', () => {
  const sprint = (name: string, start: Date, end: Date) => ({ name, start: start.getTime(), end: end.getTime() });
  // As Jira gives them: each ends at midnight, or the morning the next one starts.
  const sprints = [
    sprint('2026 Q4-5 (11/25-12/8)', new Date(2026, 10, 25, 11, 45), new Date(2026, 11, 9, 0, 0)),
    sprint('2026 Q4-6 (12/9-12/22)', new Date(2026, 11, 9, 11, 24), new Date(2026, 11, 23, 9, 0)),
    sprint('2026 Q4-4 (11/11-11/24)', new Date(2026, 10, 11, 11, 19), new Date(2026, 10, 25, 14, 0)),
  ];

  it('takes the running sprint and the ones before it, in whole days that do not overlap', () => {
    const today = new Date(2026, 11, 15);
    expect(sprintPeriod(sprints, today)).toEqual({ span: 'sprint', name: '2026 Q4-6 (12/9-12/22)', from: '2026-12-09', to: '2026-12-22' });
    expect(sprintPeriod(sprints, today, 1)).toMatchObject({ from: '2026-11-25', to: '2026-12-08' });
    // It ended in the afternoon of the day the next one started: that day is the next one's.
    expect(sprintPeriod(sprints, today, 2)).toMatchObject({ from: '2026-11-11', to: '2026-11-24' });
    expect(sprintPeriod(sprints, today, 3)).toBeNull();
    expect(sprintPeriod([], today)).toBeNull();
  });

  it('the new sprint is the current one from its first day, before its hour', () => {
    expect(sprintPeriod(sprints, new Date(2026, 11, 9, 8, 0))).toMatchObject({ from: '2026-12-09' });
    expect(sprintPeriod(sprints, new Date(2026, 11, 8, 23, 0))).toMatchObject({ from: '2026-11-25' });
  });

  it('is named as in Jira, without saying sprint twice', () => {
    const period = sprintPeriod(sprints, new Date(2026, 11, 15))!;
    expect(periodName(period, 'es')).toBe('sprint 2026 Q4-6 (12/9-12/22)');
    expect(periodName({ ...period, name: 'Sprint 24' }, 'en')).toBe('Sprint 24');
    expect(periodFileName(period)).toBe('qa-report-sprint-2026-12-09');
  });
});

describe('Test cases created', () => {
  const SPRINT = { span: 'sprint', name: 'Sprint 24', from: '2026-11-11', to: '2026-11-24' } as const;
  const at = [new Date(2026, 10, 10, 23, 59), new Date(2026, 10, 11, 0, 0), new Date(2026, 10, 24, 23, 59), new Date(2026, 10, 25, 0, 0)].map((d) => d.getTime());

  it('counts the ones created on the days of the period, next to the executed ones', () => {
    const report = buildWorkReport({ ...november(), tcsCreatedAt: at }, SPRINT);
    expect(report.tcsCreated).toBe(2);
    expect(workReportText(report, 'en')).toContain('• 2 TCs created\n• 22 TCs executed, ');
    expect(workReportText(report, 'es')).toContain('• 2 TCs creados\n• 22 TCs ejecutados, ');
    expect(workReportHtml(report, 'es')).toContain('TCs creados');
  });

  it('does not say zero when Jira could not say', () => {
    const report = buildWorkReport({ ...november(), tcsCreatedAt: null }, SPRINT);
    expect(report.tcsCreated).toBeNull();
    expect(workReportText(report, 'en')).not.toContain('created');
    expect(workReportHtml(report, 'en')).not.toContain('TCs created');
  });

  it('a period with only created test cases is not empty', () => {
    const report = buildWorkReport({ ...november(), runs: [], automations: [], tcsCreatedAt: at }, SPRINT);
    expect(workReportText(report, 'en')).toBe('*QA work report · Sprint 24* (Ana QA)\n• 2 TCs created');
  });
});

describe('Work report by sprint, from Jira', () => {
  const day = (days: number) => addDays(new Date(new Date().setHours(12, 0, 0, 0)), days);
  const sprintOf = (id: number, name: string, start: Date, originBoardId = 1) => ({ id, name, startDate: start.toISOString(), endDate: addDays(start, 14).toISOString(), originBoardId });
  let jiraDown = false;
  const asked: string[] = [];
  /** Board 1 gives its sprints in two pages, with one of another board; the [TC] search gives two pages. */
  const jira: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/board/1/sprint')) {
      const all = [sprintOf(1, 'Sprint 23', day(-19)), sprintOf(9, 'Another team', day(-1), 7), sprintOf(2, 'Sprint 24', day(-5))];
      const startAt = Number(url.searchParams.get('startAt'));
      return Response.json({ values: all.slice(startAt, startAt + 2), isLast: startAt + 2 >= all.length });
    }
    if (url.pathname === '/rest/api/3/search/jql' && url.searchParams.get('jql')!.includes('issuetype = Tests')) {
      if (jiraDown) return new Response('{}', { status: 500 });
      asked.push(url.searchParams.get('jql')!);
      const tc = (summary: string, when: Date) => ({ key: 'AVM-1', fields: { summary, created: when.toISOString() } });
      return url.searchParams.get('nextPageToken')
        ? Response.json({ issues: [tc('[TC] third', day(0)), tc('[TC] last sprint', day(-6))] })
        : Response.json({ issues: [tc('[TC] first', day(-5)), tc('[TC] second', day(-1)), tc('Performance plan', day(-1))], nextPageToken: 'p2' });
    }
    return new Response('{}', { status: 404 });
  };
  const connect = (srv: Awaited<ReturnType<typeof startServer>>, board: string) =>
    srv.call('PUT', '/api/jira/config', { site: 'https://example.atlassian.net', email: 'qa@example.com', jql: '', board, token: 'good' });
  const BOARD = 'https://example.atlassian.net/jira/software/c/projects/AVM/boards/1';

  it('reports this sprint and the last one with their own created test cases', async () => {
    const srv = await startServer({ fetchImpl: jira });
    await connect(srv, BOARD);
    const now = await srv.call('GET', '/api/work-report?span=sprint&back=0&lang=es');
    expect(now.status).toBe(200);
    expect(now.body).toMatchObject({ label: 'Sprint 24', name: `qa-report-sprint-${toYmd(day(-5))}.html`, empty: false, jiraError: null, counts: { tcsCreated: 3, tcsExecuted: 0 } });
    expect(asked.at(-1)).toContain('reporter = currentUser()');
    const last = await srv.call('GET', '/api/work-report?span=sprint&back=1&lang=es');
    expect(last.body).toMatchObject({ label: 'Sprint 23', counts: { tcsCreated: 1 } });
    expect((await srv.call('GET', '/api/work-report?span=sprint&back=2')).status).toBe(404);
    await srv.close();
  });

  it('without a board, says what to connect', async () => {
    const srv = await startServer({ fetchImpl: jira });
    expect((await srv.call('GET', '/api/work-report?span=sprint')).status).toBe(409);
    await connect(srv, '');
    expect((await srv.call('GET', '/api/work-report?span=sprint')).status).toBe(409);
    await srv.close();
  });

  it('when Jira fails, the month still comes out and says why the number is missing', async () => {
    const srv = await startServer({ fetchImpl: jira });
    await connect(srv, BOARD);
    jiraDown = true;
    const { status, body } = await srv.call('GET', '/api/work-report?span=month&lang=en');
    jiraDown = false;
    expect(status).toBe(200);
    expect(body.counts.tcsCreated).toBeNull();
    expect(body.jiraError).not.toBe('');
    expect(typeof body.jiraError).toBe('string');
    await srv.close();
  });

  it('keeps the finished sprint; while Jira fails it waits, up to 3 days', async () => {
    /** The reports saved by the first save, which starts 150 ms after the server: it waits until that save has asked Jira for the test cases, then up to 2 s for `expected`. */
    const started = async (ago: number, fetchImpl: typeof fetch, expected: string) => {
      let searched = false;
      const watched: typeof fetch = async (input, init) => {
        const res = await fetchImpl(input, init);
        if (String(input).includes('/search/jql')) searched = true;
        return res;
      };
      const pause = () => new Promise((resolve) => setTimeout(resolve, 50));
      const srv = await startServer({ fetchImpl: watched, firstReportSaveMs: 150 });
      await connect(srv, BOARD);
      const { body: state } = await srv.call('GET', '/api/state');
      const tested = await srv.call('POST', '/api/runs', { ...run(toYmd(day(-ago - 3))), typeId: state.settings.types[0].id });
      expect(tested.status).toBeLessThan(300);
      const saved = async () => ((await srv.call('GET', '/api/work-reports')).body.items as { name: string }[]).map((i) => i.name);
      for (let i = 0; i < 200 && !searched; i++) await pause();
      expect(searched).toBe(true);
      let names = await saved();
      for (let i = 0; i < 40 && !names.includes(expected); i++) {
        await pause();
        names = await saved();
      }
      await srv.close();
      return names;
    };
    /** The [TC] search answers `status` when it is not 200; the sprint before this one ended `ago` days ago. */
    const board = (ago: number, status = 200): typeof fetch => async (input) =>
      String(input).includes('/board/1/sprint')
        ? Response.json({ isLast: true, values: [sprintOf(1, 'Sprint 23', day(-14 - ago + 1)), sprintOf(2, 'Sprint 24', day(-ago + 1))] })
        : status === 200 ? Response.json({ issues: [{ key: 'AVM-1', fields: { summary: '[TC] one', created: day(-ago - 3).toISOString() } }] }) : new Response('{}', { status });
    const name = (ago: number) => `qa-report-sprint-${toYmd(day(-13 - ago))}.html`;
    expect(await started(1, board(1), name(1))).toContain(name(1));
    expect(await started(1, board(1, 500), name(1))).not.toContain(name(1));
    expect(await started(6, board(6, 500), name(6))).toContain(name(6));
    // Three servers, one after another, each allowed up to 12 s by `started`: the default 5 s ran out on a slow CI runner.
  }, 40_000);

  it('a copy that must wait is not written, and is written later', () => {
    const folder = path.join(mkdtempSync(path.join(tmpdir(), 'qa-rep-')), 'reports');
    const today = new Date(2026, 10, 25);
    const sprint = { span: 'sprint', name: 'Sprint 24', from: '2026-11-11', to: '2026-11-24' } as const;
    expect(saveFinishedReports(folder, () => null, () => 'x', today, sprint)).toEqual([]);
    expect(saveFinishedReports(folder, (p) => buildWorkReport(november(), p), () => 'x', today, sprint)).toContain('qa-report-sprint-2026-11-11.html');
    expect(listSavedReports(folder).map((r) => r.name)).toContain('qa-report-sprint-2026-11-11.html');
  });
});
