import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { PerfCall, PerfProblem, PerfSite } from '../shared/types.js';
import { MAX_FIELDS, type AnswersSeen } from './answers.js';

/** The check script, inside the folder of the performance scripts (the private `avm-perf` repository). */
const SCRIPT = path.join('tools', 'check.py');
/** A check is sign-in and one plan, a minute each, plus the time JMeter takes to start and stop. */
const MAX_CHECK_MS = 8 * 60_000;
/** An app opened from Finder does not get Homebrew's folders in its PATH. */
const BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];

/**
 * What a check found: the calls of the plan, where it ran and its results folder, or why the plan was not checked.
 * `answers` is the shape of each call's answers that went well, when the script says it (v1.47.0).
 */
export type PerfOutcome = { ok: boolean; calls: PerfCall[]; where?: string; folder?: string; answers?: AnswersSeen } | { problem: PerfProblem };

export interface PerfHandle {
  done: Promise<PerfOutcome>;
  stop: () => void;
}

/**
 * Runs one plan with 1 user on a site; `writes` lets a plan that writes do it once. `onLine` gets each line the
 * script says while it runs (its steps and one line per call). Throws nothing: what goes wrong is in the outcome.
 */
export type PerfChecker = (plan: string, writes?: boolean, site?: PerfSite, onLine?: (line: string) => void) => PerfHandle;

/** Tokens and emails never reach the screen, even if a call's name had one. */
const LINE_SECRETS: [RegExp, string][] = [
  [/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
];
const MAX_LINE = 300;

/** One line of the script, as the app shows it: without secrets, control characters or more than 300 characters. */
export function perfLine(raw: string): string {
  // Tabs stay; other control characters (colours, bells) go.
  let line = [...raw].filter((c) => c === '\t' || (c >= ' ' && c !== '\u007f')).join('').trimEnd();
  for (const [pattern, mask] of LINE_SECRETS) line = line.replace(pattern, mask);
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
}

/**
 * The folder with the performance scripts: `QA_DASH_PERF`, the `performance/` folder of the project this
 * app was built in, or a copy of either repository where people usually clone them. Null if there is none.
 */
export function findPerfFolder(from = path.dirname(fileURLToPath(import.meta.url)), home = os.homedir(), env = process.env.QA_DASH_PERF): string | null {
  const candidates = env ? [env] : [];
  for (let dir = from; ; dir = path.dirname(dir)) {
    candidates.push(path.join(dir, 'performance'));
    if (path.dirname(dir) === dir) break;
  }
  for (const base of [home, path.join(home, 'Downloads'), path.join(home, 'Documents')]) {
    candidates.push(path.join(base, 'QADashboardTool', 'performance'), path.join(base, 'avm-perf'));
  }
  return candidates.find((dir) => existsSync(path.join(dir, SCRIPT))) ?? null;
}

const callSchema = z.object({
  name: z.string(), group: z.boolean(), times: z.number(), failed: z.number(), medianMs: z.number(), maxMs: z.number(),
  referenceMs: z.number().nullable(), kb: z.number(), why: z.string(), codes: z.array(z.string()).optional(),
  // Field paths and JSON types of its answers, and the words of the plan that read them (v1.47.0).
  shape: z.record(z.string().max(400), z.string().max(80)).optional(),
  reads: z.array(z.string().max(100)).optional(),
});
const resultSchema = z.union([
  z.object({ error: z.string() }),
  z.object({ ok: z.boolean(), where: z.string().optional(), folder: z.string().optional(), plans: z.array(z.object({ name: z.string(), ok: z.boolean(), problem: z.string(), calls: z.array(callSchema) })) }),
]);

/** Problems the script names itself; anything else counts as `failed`. */
const SCRIPT_PROBLEMS: readonly PerfProblem[] = ['no-jmeter', 'no-users', 'bad-users', 'no-data', 'unknown-plan', 'blocked', 'stage-only', 'writes'];

/** Reads the JSON `check.py --json` prints. Sign-in always runs first: if it fails, the plan was not checked. */
export function readPerfResult(plan: string, stdout: string): PerfOutcome {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout);
  } catch {
    return { problem: 'failed' };
  }
  const parsed = resultSchema.safeParse(raw);
  if (!parsed.success) return { problem: 'failed' };
  if ('error' in parsed.data) {
    const { error } = parsed.data;
    return { problem: SCRIPT_PROBLEMS.find((p) => p === error) ?? 'failed' };
  }
  const { plans, where, folder } = parsed.data;
  const result = plans.find((p) => p.name === plan);
  const signIn = plans.find((p) => p.name === 'login');
  if (!result) return { problem: signIn && !signIn.ok ? 'sign-in' : 'failed' };
  // Each plan signs in too, to get its token: those requests are not part of the scenario.
  const own = result.calls.filter((c) => !c.group && !c.name.startsWith('[login]'));
  const answers: AnswersSeen = {};
  for (const c of own) {
    if (c.shape && Object.keys(c.shape).length) {
      answers[c.name] = { shape: Object.fromEntries(Object.entries(c.shape).slice(0, MAX_FIELDS)), reads: (c.reads ?? []).slice(0, MAX_FIELDS) };
    }
  }
  const calls = own.map(({ group: _group, codes, shape: _shape, reads: _reads, ...call }) => ({
    ...call,
    why: call.why.slice(0, 500),
    ...(codes ? { codes: codes.slice(0, 10).map((c) => c.slice(0, 10)) } : {}),
  }));
  if (result.problem || calls.length === 0) return { problem: /no token/.test(result.problem) ? 'sign-in' : 'failed' };
  return {
    ok: result.ok, calls,
    ...(where ? { where: where.slice(0, 200) } : {}),
    ...(folder ? { folder: folder.slice(0, 200) } : {}),
    ...(Object.keys(answers).length ? { answers } : {}),
  };
}

/**
 * Runs `tools/check.py <plan> --json --site <site>`: 1 user for a minute. With `writes`, `--writes` too: the plan
 * writes on that site, once. The script refuses a plan that writes without it, and one the team has not agreed to.
 */
export const runPerfCheck: PerfChecker = (plan, writes = false, site = 'test', onLine) => {
  const folder = findPerfFolder();
  if (!folder) return { done: Promise.resolve({ problem: 'no-folder' }), stop: () => undefined };
  // If the app closes, the script notices and ends by itself.
  // Test is the script's default, so a copy of performance/ older than --site still checks it. The site is one of two
  // fixed words, never free text.
  const child = spawn('python3', [SCRIPT, plan, '--json', ...(site === 'stage' ? ['--site', 'stage'] : []), ...(writes ? ['--writes'] : [])], {
    cwd: folder,
    // stdout is the result (one JSON); stderr, what the script is doing, line by line.
    stdio: ['ignore', 'pipe', onLine ? 'pipe' : 'ignore'],
    env: { ...process.env, PATH: [...BIN_DIRS, process.env.PATH ?? ''].join(path.delimiter), PYTHONIOENCODING: 'utf-8' },
  });
  // SIGTERM, never SIGKILL: the script ends JMeter and deletes its raw results, which hold what sign-in sent.
  const stop = (): void => void child.kill('SIGTERM');
  const done = new Promise<PerfOutcome>((resolve) => {
    let stdout = '';
    let late = false;
    const limit = setTimeout(() => {
      late = true;
      stop();
    }, MAX_CHECK_MS);
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    let partial = '';
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      const lines = (partial + chunk).split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) onLine?.(perfLine(line));
    });
    child.stderr?.once('end', () => {
      if (partial.trim()) onLine?.(perfLine(partial));
      partial = '';
    });
    const finish = (outcome: PerfOutcome): void => {
      clearTimeout(limit);
      resolve(outcome);
    };
    child.once('error', () => finish({ problem: 'no-python' }));
    child.once('close', () => finish(late ? { problem: 'timeout' } : readPerfResult(plan, stdout)));
  });
  return { done, stop };
};
