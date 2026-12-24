import { PERF_SLA_MS, perfPlan, perfWrites } from './scenarios.js';
import type { PerfCall, PerfCheck, PerfProblem, PerfState, Scenario } from './types.js';

/** What the last 1-user check of a scenario says; `none` when the app cannot check it (no finished script). */
export type PerfStatus = 'fail' | 'slow' | 'problem' | 'ok' | 'unchecked' | 'none';

/** Problems of this Mac, of the test user or of the environment: every other check would hit them too, so they end the round. */
const ROUND_STOPPERS: readonly PerfProblem[] = ['no-folder', 'no-python', 'no-jmeter', 'no-users', 'bad-users', 'sign-in', 'timeout'];
export const stopsRound = (code: PerfProblem): boolean => ROUND_STOPPERS.includes(code);

/** The response time a scenario allows, read from its SLA ("p95 < 5 s per report" → 5000); 2 s when it names none. */
export function perfLimitMs(sla: string): number {
  const found = /<\s*(\d+(?:[.,]\d+)?)\s*(ms|s)\b/i.exec(sla);
  if (!found) return PERF_SLA_MS;
  const value = Number(found[1]!.replace(',', '.')) * (found[2]!.toLowerCase() === 's' ? 1000 : 1);
  return value > 0 ? value : PERF_SLA_MS;
}

export interface PerfSummary {
  status: PerfStatus;
  plan: string | null;
  /** Its script writes on the test environment: checked only alone, after confirming it. */
  writes: boolean;
  limitMs: number;
  /** The last result, if it is of the scenario's current script. */
  check: PerfCheck | null;
  problem: PerfProblem | null;
  failing: number;
  /** Calls that answer but went over the limit at least once. */
  slow: number;
  /** The slowest answer of the check, in ms. */
  worstMs: number | null;
}

/** Where a scenario stands, in one word and the numbers behind it. */
export function perfSummary(s: Scenario, perf: Pick<PerfState, 'checks' | 'problems'> | undefined): PerfSummary {
  const plan = perfPlan(s);
  const limitMs = perfLimitMs(s.sla);
  const saved = perf?.checks[s.id];
  const check = plan !== null && saved?.plan === plan ? saved : null;
  const problem = (plan !== null && perf?.problems[s.id]) || null;
  const failing = check?.calls.filter((c) => c.failed > 0).length ?? 0;
  const slow = check?.calls.filter((c) => isSlow(c, limitMs)).length ?? 0;
  const worstMs = check?.calls.length ? Math.max(...check.calls.map((c) => c.maxMs)) : null;
  const status: PerfStatus = plan === null || !perf ? 'none' : problem ? 'problem' : !check ? 'unchecked' : failing > 0 ? 'fail' : slow > 0 ? 'slow' : 'ok';
  return { status, plan, writes: perfWrites(s), limitMs, check, problem, failing, slow, worstMs };
}

export const isSlow = (c: PerfCall, limitMs: number): boolean => c.failed === 0 && c.maxMs > limitMs;

/**
 * The median next to the baseline, in % (negative is faster); 0 when the difference is too small to mean
 * anything with so few samples (under 20 % or 50 ms); null without a baseline.
 */
export function perfChange(c: Pick<PerfCall, 'medianMs' | 'referenceMs'>): number | null {
  if (!c.referenceMs) return null;
  const diff = c.medianMs - c.referenceMs;
  return Math.abs(diff) < 50 || Math.abs(diff) < c.referenceMs * 0.2 ? 0 : Math.round((diff / c.referenceMs) * 100);
}

/** About what a check takes: sign-in and the plan, a minute each, and JMeter starting twice. */
export const perfSeconds = (plan: string | null): number => (plan === 'login' ? 70 : 130);

export interface PerfProgress {
  /** Position of the running check in its round, from 1. */
  position: number;
  total: number;
  /** 0 to 1, by the estimated time; it waits just below 1 when a check takes longer than usual. */
  fraction: number;
  secondsLeft: number;
}

/** How far the round is; `secondsOf` gives the estimate of each scenario. */
export function perfProgress(perf: PerfState, secondsOf: (id: string) => number, now: number): PerfProgress | null {
  const { running, round, waiting } = perf;
  if (!running || !round) return null;
  const done = round.ids.filter((id) => id !== running.scenarioId && !waiting.includes(id));
  const sum = (ids: readonly string[]) => ids.reduce((n, id) => n + secondsOf(id), 0);
  const own = secondsOf(running.scenarioId);
  const spent = Math.min(own * 0.97, Math.max(0, (now - running.startedAt) / 1000));
  const secondsLeft = own - spent + sum(waiting);
  return { position: done.length + 1, total: round.ids.length, fraction: (sum(done) + spent) / (sum(done) + own + sum(waiting)), secondsLeft };
}

/** "744 ms", "1.1 s" (en) or "1,1 s" (es): short, for a headline. The tables keep everything in ms, to compare. */
export const formatMs = (ms: number, lang: 'es' | 'en'): string =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toLocaleString(lang === 'en' ? 'en-US' : 'es-ES', { maximumFractionDigits: 1 })} s`;

export interface PerfOverview {
  counts: Record<PerfStatus, number>;
  /** What needs a look: failing first, then the ones without a result, then the slow ones; the slowest first in each. */
  attention: { scenario: Scenario; summary: PerfSummary }[];
  /** Scenarios a "Check all" would add: checkable, reading only, and neither running nor waiting. */
  ready: { id: string; plan: string }[];
  /** Checkable scenarios whose script writes: "Check all" leaves them out, they are checked one by one. */
  writing: number;
  /** When the last check ended; null when there is none. */
  lastAt: number | null;
}

/** How the app under test answers, over all its scenarios. */
export function perfOverview(items: readonly Scenario[], perf: PerfState | undefined): PerfOverview {
  const counts: Record<PerfStatus, number> = { fail: 0, slow: 0, problem: 0, ok: 0, unchecked: 0, none: 0 };
  const all = items.map((scenario) => ({ scenario, summary: perfSummary(scenario, perf) }));
  for (const { summary } of all) counts[summary.status]++;
  const rank = (s: PerfStatus): number => ['fail', 'problem', 'slow'].indexOf(s);
  const times = all.flatMap(({ summary }) => (summary.check ? [summary.check.finishedAt] : []));
  return {
    counts,
    attention: all.filter(({ summary }) => rank(summary.status) >= 0)
      .sort((a, b) => rank(a.summary.status) - rank(b.summary.status) || (b.summary.worstMs ?? 0) - (a.summary.worstMs ?? 0)),
    ready: all.flatMap(({ scenario: { id }, summary: { plan, writes } }) => (plan && !writes && perf && perf.running?.scenarioId !== id && !perf.waiting.includes(id) ? [{ id, plan }] : [])),
    writing: all.filter(({ summary: { plan, writes } }) => plan && writes).length,
    lastAt: times.length ? Math.max(...times) : null,
  };
}

/** About how many minutes checking these plans takes, one after another. */
export const perfMinutes = (plans: readonly (string | null)[]): number => Math.ceil(plans.reduce((n, p) => n + perfSeconds(p), 0) / 60);
