import { describe, expect, it } from 'vitest';
import { formatMs, perfChange, perfLimitMs, perfProgress, perfSummary } from '../src/shared/perf';
import type { PerfCall, PerfState, Scenario } from '../src/shared/types';

/**
 * Contract (v1.36.0): each scenario is summed up in one state. A failing call weighs more than a slow one; a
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
    ['none', scenario({ kind: 'write' }), state([call()])],
    ['none', scenario({ coverage: 'none', script: '' }), state(null)],
  ] as const)('%s', (status, s, perf) => {
    expect(perfSummary(s, perf).status).toBe(status);
  });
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
