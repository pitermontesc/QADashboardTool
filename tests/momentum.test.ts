import { describe, expect, it } from 'vitest';
import { bestWeek, bucketSummaries, change, dayStreak, nextStep, previousPeriod, runProgress, waitingCount } from '../src/shared/momentum';
import { defaultQaConfig } from '../src/shared/orchestrator';
import { buildBuckets } from '../src/shared/stats';
import type { AppState, Automation, JiraTicket, TestRun, TicketClaim } from '../src/shared/types';

/**
 * Contract (v1.29.0), "Your day" and the summary trends:
 * - the streak counts days in a row with a counted run (not in test mode); a working day without
 *   runs breaks it, a weekend never does and a weekend day with runs adds to it; today without runs
 *   yet does not break it; `best` is the longest streak in the history;
 * - the best week is the Monday-to-Sunday week with the most counted runs (the most recent on a tie);
 * - each KPI compares with the window of the same length right before the period (none for "All"):
 *   in percent for counts, in points for the pass rate, nothing when the previous value is 0;
 * - the next step is the first ticket "Validate all" would select; else a ticket with no runs that no
 *   site validates, to log by hand; else nothing;
 * - the Dock badge counts the tickets "Validate all" selects; the Dock progress is elapsed time over
 *   the estimate of the first running automation, between 2 % and 95 %.
 */

const TODAY = new Date(2026, 11, 16); // Wednesday 2026-12-16
const NOW = TODAY.getTime() + 15 * 3_600_000;
const MIN = 60_000;
const QA = defaultQaConfig(); // qa: On Develop, stg: On Staging

let seq = 0;
const run = (date: string, extra: Partial<TestRun> = {}): TestRun => ({
  id: `r${++seq}`, createdAt: seq, date, typeId: 't0', title: 'Run', ticket: '', env: 'QA', result: 'passed',
  passed: null, failed: null, blocked: null, bugs: null, minutes: null, notes: '', testMode: false, ...extra,
});
const runsOn = (...dates: string[]): TestRun[] => dates.map((d) => run(d));
const automation = (extra: Partial<Automation>): Automation => ({
  id: `a${++seq}`, kind: 'orchestrator', target: 'AVM-1', title: 'QA orchestrator', env: 'QA', startedAt: NOW - 10 * MIN, finishedAt: null,
  verdict: null, summary: '', link: '', details: null, runId: null, pid: null, logFile: '', lang: 'en', translations: {}, dryRun: false,
  fullCoverage: false, site: 'qa', ticketType: 'Story', queued: null, ...extra,
});
const ticket = (key: string, status: string): JiraTicket => ({ key, summary: key, status, type: 'Story', priority: 'Medium', created: NOW - 86_400_000, epic: '', blockedBy: [] });
const state = (tickets: JiraTicket[], extra: { runs?: TestRun[]; automations?: Automation[]; claims?: TicketClaim[] } = {}) =>
  ({
    jira: { tickets },
    automations: extra.automations ?? [],
    queue: { items: [], paused: {}, skipped: [], finished: [] },
    settings: { qa: QA },
    runs: extra.runs ?? [],
    team: { claims: extra.claims ?? [] },
  }) as unknown as AppState;

describe('day streak', () => {
  it('skips a weekend without runs and counts today', () => {
    expect(dayStreak(runsOn('2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16'), TODAY)).toEqual({ current: 4, best: 4, today: true });
  });

  it('stays alive while today has no runs yet', () => {
    expect(dayStreak(runsOn('2026-12-14', '2026-12-15'), TODAY)).toEqual({ current: 2, best: 2, today: false });
  });

  it('breaks on a working day without runs', () => {
    expect(dayStreak(runsOn('2026-12-14', '2026-12-16'), TODAY)).toMatchObject({ current: 1, best: 1 });
    // Friday worked, Monday missed: gone by Tuesday.
    expect(dayStreak(runsOn('2026-12-11'), new Date(2026, 11, 15))).toEqual({ current: 0, best: 1, today: false });
  });

  it('adds a weekend day with runs', () => {
    expect(dayStreak(runsOn('2026-12-11', '2026-12-12', '2026-12-14'), new Date(2026, 11, 14))).toMatchObject({ current: 3 });
  });

  it('keeps the longest streak as the best one', () => {
    const runs = runsOn('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-15', '2026-12-16');
    expect(dayStreak(runs, TODAY)).toEqual({ current: 2, best: 5, today: true });
  });

  it('leaves runs in test mode out', () => {
    expect(dayStreak([run('2026-12-16', { testMode: true })], TODAY)).toEqual({ current: 0, best: 0, today: false });
  });
});

describe('best week', () => {
  it('takes the week with most runs, the most recent on a tie, without test mode', () => {
    const runs = [
      ...runsOn('2026-11-30', '2026-12-01'),
      ...Array.from({ length: 5 }, () => run('2026-12-02', { testMode: true })),
      ...runsOn('2026-12-07', '2026-12-09', '2026-12-13'),
      ...runsOn('2026-12-14', '2026-12-15', '2026-12-16'),
    ];
    expect(bestWeek(runs)).toEqual({ from: '2026-12-14', runs: 3 });
    expect(bestWeek([])).toBeNull();
  });
});

describe('trends', () => {
  it('compares with the window of the same length right before', () => {
    // 7 days up to Wed 16 = 10..16; the previous window is 3..9.
    const runs = runsOn('2026-12-02', '2026-12-03', '2026-12-09', '2026-12-10');
    expect(previousPeriod(runs, 7, TODAY)?.executions).toBe(2);
    expect(previousPeriod(runs, 0, TODAY)).toBeNull();
  });

  it('says the change in percent for counts and in points for the pass rate', () => {
    expect(change(12, 10, 'percent')).toEqual({ direction: 'up', amount: '+20 %' });
    expect(change(8, 10, 'percent')).toEqual({ direction: 'down', amount: '−20 %' });
    expect(change(10, 10, 'percent')).toEqual({ direction: 'same', amount: '±0 %' });
    expect(change(5, 0, 'percent')).toBeNull();
    expect(change(92, 89, 'points')).toEqual({ direction: 'up', amount: '+3 pts' });
    expect(change(80, 89, 'points')).toEqual({ direction: 'down', amount: '−9 pts' });
    expect(change(null, 89, 'points')).toBeNull();
  });

  it('sums each chart bucket for the sparklines, without test mode', () => {
    const runs = [run('2026-12-15', { passed: 3 }), run('2026-12-16', { passed: 2 }), run('2026-12-16', { passed: 1 }), run('2026-12-16', { passed: 50, testMode: true })];
    const series = bucketSummaries(runs, buildBuckets(runs, 7, TODAY));
    expect(series.map((s) => s.executions)).toEqual([0, 0, 0, 0, 0, 1, 2]);
    expect(series.map((s) => s.cases)).toEqual([0, 0, 0, 0, 0, 3, 3]);
  });
});

describe('next step', () => {
  it('is the first ticket "Validate all" would select (STG lane first)', () => {
    const step = nextStep(state([ticket('AVM-1', 'On Develop'), ticket('AVM-4', 'On Staging')]), NOW);
    expect(step.kind === 'validate' && step.candidate.ticket.key).toBe('AVM-4');
  });

  it('skips a ticket a teammate is on, then offers to log one no site validates, then nothing', () => {
    const claims: TicketClaim[] = [{ key: 'AVM-1', site: 'qa', env: 'QA', state: 'running', by: 'Luis', at: NOW - MIN, verdict: null }];
    const tickets = [ticket('AVM-1', 'On Develop'), ticket('AVM-2', 'Review')];
    const step = nextStep(state(tickets, { claims }), NOW);
    expect(step.kind === 'log' && step.ticket.key).toBe('AVM-2');
    expect(nextStep(state(tickets, { claims, runs: [run('2026-12-16', { ticket: 'AVM-2' })] }), NOW)).toEqual({ kind: 'clear' });
  });

  it('counts the waiting tickets for the Dock badge', () => {
    const claims: TicketClaim[] = [{ key: 'AVM-1', site: 'qa', env: 'QA', state: 'running', by: 'Luis', at: NOW - MIN, verdict: null }];
    expect(waitingCount(state([ticket('AVM-1', 'On Develop'), ticket('AVM-3', 'On Develop'), ticket('AVM-4', 'On Staging')], { claims }), NOW)).toBe(2);
  });
});

describe('Dock progress', () => {
  const history = [
    automation({ startedAt: NOW - 500 * MIN, finishedAt: NOW - 460 * MIN, verdict: 'PASSED' }),
    automation({ startedAt: NOW - 400 * MIN, finishedAt: NOW - 360 * MIN, verdict: 'PASSED' }),
  ];

  it('is the elapsed time over the estimate (40 min here), capped at 95 %', () => {
    const tickets = [ticket('AVM-1', 'On Develop')];
    expect(runProgress(state(tickets, { automations: [...history, automation({ startedAt: NOW - 10 * MIN })] }), NOW)).toBeCloseTo(0.25);
    expect(runProgress(state(tickets, { automations: [...history, automation({ startedAt: NOW - 90 * MIN })] }), NOW)).toBe(0.95);
    expect(runProgress(state(tickets, { automations: [...history, automation({ startedAt: NOW })] }), NOW)).toBe(0.02);
    expect(runProgress(state(tickets, { automations: history }), NOW)).toBeNull();
  });
});
