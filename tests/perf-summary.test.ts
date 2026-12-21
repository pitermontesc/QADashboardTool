import { describe, expect, it } from 'vitest';
import { formatMs, perfChange, perfLimitMs, perfMinutes, perfOverview, perfProgress, perfSummary } from '../src/shared/perf';
import type { PerfCall, PerfState, Scenario } from '../src/shared/types';

/**
 * Contract (v1.36.0; v1.39.0: a scenario that writes is summed up like the others): each scenario is summed up in one state. A failing call weighs more than a slow one; a
 * check that could not run weighs more than an old result; only a result of its current script counts.
 */
const scenario = (extra: Partial<Scenario> = {}): Scenario => ({
  id: 's1', createdAt: 0, updatedAt: 0, lang: 'en', translations: {}, module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '',
  steps: [], requests: [], testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', ...extra,
});
const call = (extra: Partial<PerfCall> = {}): PerfCall => ({ name: 'GET /api/parts/', times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });
const state = (calls: PerfCall[] | null, extra: Partial<PerfState> = {}): PerfState => ({
  running: null, waiting: [], round: null, problems: {}, checks: calls ? { s1: { plan: 'part-list', startedAt: 1, finishedAt: 2, ok: calls.every((c) => !c.failed), calls } } : {}, ...extra,
});

describe('the state of a scenario', () => {
  it.each([
    ['ok', scenario(), state([call()])],
    ['slow', scenario(), state([call({ maxMs: 2001 })])],
    ['ok', scenario({ sla: 'p95 < 5 s' }), state([call({ maxMs: 2001 })])],
    ['fail', scenario(), state([call({ maxMs: 9000 }), call({ failed: 1 })])],
    ['problem', scenario(), state([call()], { problems: { s1: 'sign-in' } })],
    ['unchecked', scenario(), state(null)],
    ['unchecked', scenario({ script: 'performance/parts/part-detail.jmx' }), state([call()])],
    ['ok', scenario({ kind: 'write' }), state([call()])],
    ['none', scenario({ kind: 'write', coverage: 'in-progress' }), state([call()])],
    ['none', scenario({ coverage: 'none', script: '' }), state(null)],
  ] as const)('%s', (status, s, perf) => {
    expect(perfSummary(s, perf).status).toBe(status);
  });
});

it('says when a scenario writes', () => {
  expect(perfSummary(scenario({ kind: 'write' }), state(null)).writes).toBe(true);
  expect(perfSummary(scenario(), state(null)).writes).toBe(false);
});

it('reads the limit from the SLA, in seconds or ms, and uses 2 s without one', () => {
  expect(perfLimitMs('Propuesta: p95 < 2 s por llamada, 0 % de errores')).toBe(2000);
  expect(perfLimitMs('p95 < 1,5 s')).toBe(1500);
  expect(perfLimitMs('p95 <800ms')).toBe(800);
  expect(perfLimitMs('to be agreed')).toBe(2000);
  expect(perfLimitMs('< 0 s')).toBe(2000);
});

it('calls a change only what is over 20 % and 50 ms from the baseline', () => {
  expect(perfChange({ medianMs: 300, referenceMs: 200 })).toBe(50);
  expect(perfChange({ medianMs: 100, referenceMs: 200 })).toBe(-50);
  expect(perfChange({ medianMs: 60, referenceMs: 20 })).toBe(0);
  expect(perfChange({ medianMs: 1100, referenceMs: 1000 })).toBe(0);
  expect(perfChange({ medianMs: 100, referenceMs: null })).toBeNull();
});

it('tells how far the round is, and never gets to the end before the check does', () => {
  const round = { startedAt: 0, ids: ['a', 'b', 'c', 'd'] };
  const perf = state(null, { round, running: { scenarioId: 'b', startedAt: 100_000 }, waiting: ['c', 'd'] });
  expect(perfProgress(perf, () => 100, 150_000)).toEqual({ position: 2, total: 4, fraction: 0.375, secondsLeft: 250 });
  const late = perfProgress({ ...perf, round: { startedAt: 0, ids: ['b'] }, waiting: [] }, () => 100, 900_000)!;
  expect(late.fraction).toBeLessThan(1);
  expect(late.secondsLeft).toBeGreaterThan(0);
  expect(perfProgress(state(null, { round }), () => 100, 0)).toBeNull();
});

it('writes a short time in each language', () => {
  expect([formatMs(744, 'es'), formatMs(1070, 'es'), formatMs(1070, 'en'), formatMs(2000, 'en')]).toEqual(['744 ms', '1,1 s', '1.1 s', '2 s']);
});

it('sums up every scenario: what needs a look first, and what can still be checked', () => {
  const items = ['ok', 'slow', 'slower', 'broken', 'blocked', 'new'].map((id) => scenario({ id, script: `performance/x/${id}.jmx` }));
  const check = (plan: string, finishedAt: number, c: Partial<PerfCall>) => ({ plan, startedAt: 1, finishedAt, ok: !c.failed, calls: [call(c)] });
  const perf = state(null, {
    running: { scenarioId: 'new', startedAt: 1 }, waiting: ['ok'], problems: { blocked: 'timeout' },
    checks: { ok: check('ok', 5, {}), slow: check('slow', 9, { maxMs: 2500 }), slower: check('slower', 7, { maxMs: 4000 }), broken: check('broken', 8, { failed: 1 }) },
  });
  const all = perfOverview([...items, scenario({ id: 'writes', kind: 'write' })], perf);
  // The one that writes can be checked, but only by itself, after confirming it: never by "Check all".
  expect(all.counts).toEqual({ ok: 1, slow: 2, fail: 1, problem: 1, unchecked: 2, none: 0 });
  expect(all.attention.map((a) => a.scenario.id)).toEqual(['broken', 'blocked', 'slower', 'slow']);
  expect(all.ready.map((r) => r.id)).toEqual(['slow', 'slower', 'broken', 'blocked']);
  expect(all.lastAt).toBe(9);
  expect(perfOverview(items, state(null)).lastAt).toBeNull();
  expect(perfMinutes(['login', 'part-list'])).toBe(4);
});
