import { addDays, parseYmd, startOfDay, toYmd } from './dates.js';
import { estimateMinutes, laneOf, ticketsToValidate, type TicketCandidate } from './queue.js';
import { canOrchestrate } from './orchestrator.js';
import { countedRuns, filterByPeriod, summarize, type BugKeysByRun, type Bucket, type Period, type Summary } from './stats.js';
import type { AppState, JiraTicket, TestRun } from './types.js';

const isWeekend = (d: Date): boolean => d.getDay() === 0 || d.getDay() === 6;

export interface Streak {
  /** Days in the current streak (weekend days count only when they have runs). */
  current: number;
  /** Longest streak in the history (at least `current`). */
  best: number;
  /** Today already has a counted run. */
  today: boolean;
}

/**
 * Days in a row with QA work. A working day (Monday to Friday) with at least one counted run
 * extends the streak and one without runs breaks it; a weekend never breaks it, and a weekend
 * day with runs adds to it. Today without runs yet does not break it: there is still time.
 * Runs in test mode do not count, as in the rest of the dashboard.
 */
export function dayStreak(runs: readonly TestRun[], today: Date): Streak {
  const days = new Set(countedRuns(runs).map((r) => r.date));
  const t0 = startOfDay(today);
  const todayYmd = toYmd(t0);
  if (days.size === 0) return { current: 0, best: 0, today: false };

  // Walks from the first day with runs to today, keeping the running and the longest streak.
  const first = parseYmd([...days].sort()[0]!);
  let run = 0;
  let best = 0;
  for (let d = first; toYmd(d) <= todayYmd; d = addDays(d, 1)) {
    const ymd = toYmd(d);
    if (days.has(ymd)) run++;
    else if (!isWeekend(d) && ymd !== todayYmd) run = 0;
    best = Math.max(best, run);
  }
  return { current: run, best, today: days.has(todayYmd) };
}

export interface BestWeek {
  /** Monday of the week (YYYY-MM-DD). */
  from: string;
  runs: number;
}

/** The week (Monday to Sunday) with the most counted runs; on a tie, the most recent one. */
export function bestWeek(runs: readonly TestRun[]): BestWeek | null {
  const weeks = new Map<string, number>();
  for (const r of countedRuns(runs)) {
    const d = parseYmd(r.date);
    const monday = toYmd(addDays(d, -((d.getDay() + 6) % 7)));
    weeks.set(monday, (weeks.get(monday) ?? 0) + 1);
  }
  let best: BestWeek | null = null;
  for (const [from, count] of weeks) {
    if (!best || count > best.runs || (count === best.runs && from > best.from)) best = { from, runs: count };
  }
  return best;
}

/** The same numbers for the window of the same length right before the period; null for the whole history. */
export function previousPeriod(runs: readonly TestRun[], period: Period, today: Date, bugKeys?: BugKeysByRun): Summary | null {
  if (period === 0) return null;
  const end = addDays(startOfDay(today), -period);
  const before = countedRuns(runs).filter((r) => r.date <= toYmd(end));
  return summarize(filterByPeriod(before, period, end), bugKeys);
}

/** The summary of each chart bucket (per day or per week), for the KPI sparklines. */
export function bucketSummaries(runs: readonly TestRun[], buckets: readonly Bucket[], bugKeys?: BugKeysByRun): Summary[] {
  const counted = countedRuns(runs);
  return buckets.map((b) => summarize(counted.filter((r) => r.date >= b.from && r.date <= b.to), bugKeys));
}

export interface Change {
  /** Up, down or the same as the previous period. */
  direction: 'up' | 'down' | 'same';
  /** "+12 %" for counts, "+3 pts" for the pass rate. */
  amount: string;
}

/**
 * How a KPI moved against the previous period: in percent for counts, in points for the pass rate.
 * Null when there is nothing to compare with (no previous data, or no pass rate on either side).
 */
export function change(current: number | null, previous: number | null, unit: 'percent' | 'points'): Change | null {
  if (current === null || previous === null) return null;
  if (unit === 'points') {
    const diff = current - previous;
    return { direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same', amount: `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff)} pts` };
  }
  if (previous === 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return { direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'same', amount: `${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct)} %` };
}

export type NextStep =
  /** The first ticket "Validate all" would pick: ready for the orchestrator, never validated, nobody on it. */
  | { kind: 'validate'; candidate: TicketCandidate }
  /** A ticket with no runs whose status no site validates: log a test by hand. */
  | { kind: 'log'; ticket: JiraTicket }
  /** Nothing waiting for you. */
  | { kind: 'clear' };

/** The one thing to do next, in the order the queue would take it. */
export function nextStep(state: Pick<AppState, 'jira' | 'automations' | 'queue' | 'settings' | 'runs'> & { team?: AppState['team'] }, now = Date.now()): NextStep {
  const candidate = ticketsToValidate(state, now).find((c) => c.suggested);
  if (candidate) return { kind: 'validate', candidate };
  const logged = new Set(state.runs.map((r) => r.ticket).filter(Boolean));
  const ticket = state.jira.tickets.find((t) => !logged.has(t.key) && !canOrchestrate(t.status, state.settings.qa));
  return ticket ? { kind: 'log', ticket } : { kind: 'clear' };
}

/** How many tickets wait for you: the ones "Validate all" selects by default (the Dock badge). */
export const waitingCount = (state: Parameters<typeof ticketsToValidate>[0], now = Date.now()): number =>
  ticketsToValidate(state, now).filter((c) => c.suggested).length;

/**
 * How far along the running automations are, 0–1, for the Dock's progress bar: the elapsed time
 * over the estimate, for the one that started first. It stops at 95 % until the run finishes,
 * since the estimate is an average. Null when nothing is running.
 */
export function runProgress(state: Pick<AppState, 'automations' | 'jira' | 'settings'>, now = Date.now()): number | null {
  const running = state.automations.filter((a) => a.finishedAt === null).sort((a, b) => a.startedAt - b.startedAt)[0];
  if (!running) return null;
  const typeOf = (key: string): string => state.jira.tickets.find((t) => t.key === key)?.type ?? '';
  const input = running.kind === 'orchestrator'
    ? { kind: running.kind, ticketType: running.ticketType || typeOf(running.target) }
    : { kind: running.kind, site: laneOf(running, state.settings.qa) };
  const estimate = estimateMinutes(input, state.automations, state.settings.qa, typeOf);
  const fraction = (now - running.startedAt) / 60_000 / Math.max(1, estimate.minutes);
  return Math.min(0.95, Math.max(0.02, fraction));
}
