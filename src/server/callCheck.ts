import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { HTTP_METHODS, type CallChange, type CallFilesOutcome, type CallMissing, type HttpMethod, type PerfSite, type Scenario } from '../shared/types.js';
import { findPerfFolder } from './perfCheck.js';

/**
 * Whether the API calls of the scenarios are still in the app each site runs (v1.46.0). The app changes its calls from
 * one version to the next (Test's Close Work Order dialog stopped asking auto-creation-count on 2026-12-24); the
 * script `tools/callcheck.py` reads the site's public code (no sign-in) and says which calls it no longer has. Nothing
 * changes until a QA confirms it: then the scenario, its file in performance/ and its plan, when the plan is built.
 */
const SCRIPT = path.join('tools', 'callcheck.py');
/** Reading a site's code is a download of some 17 MB and a second of work. */
const MAX_CHECK_MS = 3 * 60_000;
/** Rebuilding a plan takes a second; a few are rebuilt at most. */
const MAX_APPLY_MS = 2 * 60_000;
const BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
/** The name of the app's code: it changes with each version. Only such a name goes to the script. */
export const BUNDLE = /^main-[A-Za-z0-9]+\.js$/;

export type CallProblem = 'no-folder' | 'no-script' | 'no-python' | 'no-site' | 'failed';

/** What a check of one site found: the same version as last time, the calls it no longer has, or why it could not tell. */
export type CallSiteOutcome = { bundle: string; same: true } | { bundle: string; same: false; missing: CallMissing[] } | { problem: CallProblem; message: string };

/** A change a QA confirmed, for the scenario's file in performance/: `to` null removes the call. */
export interface CallFileChange {
  id: string;
  script: string;
  method: HttpMethod;
  old: string;
  to: string | null;
}

/** What changed in performance/: the plans rebuilt, the ones to change by hand, the changes no file had. */
export type CallApplyOutcome = CallFilesOutcome;

export interface CallChecker {
  /** `known` is the version checked last time: when the site still runs it, nothing is downloaded. */
  check: (site: PerfSite, scenarios: readonly Scenario[], known: string | null) => Promise<CallSiteOutcome>;
  apply: (changes: readonly CallFileChange[], bundle: string) => Promise<CallApplyOutcome>;
}

/** What was checked: the calls of every scenario. When they change, the sites are checked again even on the same version. */
export const callsFingerprint = (scenarios: readonly Scenario[]): string =>
  createHash('sha256')
    .update(JSON.stringify(scenarios.map((s) => [s.id, s.requests.map((r) => `${r.method} ${r.path}`)])))
    .digest('hex')
    .slice(0, 16);

/** A call and the sites missing it: a kept call shows again when another site stops having it too. */
export const callKey = (c: Pick<CallChange, 'scenarioId' | 'method' | 'path' | 'sites'>): string => `${c.scenarioId} ${c.method} ${c.path} ${[...c.sites].sort().join(',')}`;

/**
 * The calls to review: what each site's check found, joined by call, for the scenarios and calls that are still
 * there (a call already changed or removed is not), without the kept ones. In the order of the scenarios and calls.
 */
export function callChanges(scenarios: readonly Scenario[], missing: Partial<Record<PerfSite, CallMissing[]>>, kept: readonly string[]): { changes: CallChange[]; kept: number } {
  const keptSet = new Set(kept);
  const changes: CallChange[] = [];
  let hidden = 0;
  for (const s of scenarios) {
    for (const r of s.requests) {
      if (changes.some((c) => c.scenarioId === s.id && c.method === r.method && c.path === r.path)) continue;
      const found = (['test', 'stage'] as const).flatMap((site) => (missing[site] ?? []).filter((m) => m.scenarioId === s.id && m.method === r.method && m.path === r.path).map((m) => ({ site, m })));
      if (found.length === 0) continue;
      const change: CallChange = {
        scenarioId: s.id,
        method: r.method,
        path: r.path,
        sites: found.map((f) => f.site),
        words: [...new Set(found.flatMap((f) => f.m.words))],
        suggestions: [...new Set(found.flatMap((f) => f.m.suggestions))],
      };
      if (keptSet.has(callKey(change))) hidden++;
      else changes.push(change);
    }
  }
  return { changes, kept: hidden };
}

const methodSchema = z.enum(HTTP_METHODS);
const checkSchema = z.union([
  z.object({ bundle: z.string().regex(BUNDLE), same: z.literal(true) }),
  z.object({
    bundle: z.string(),
    changed: z.array(
      z.object({
        id: z.string(),
        calls: z.array(z.object({ method: methodSchema, path: z.string(), missing: z.array(z.string()).default([]), suggestions: z.array(z.string()).default([]) })),
      }),
    ),
  }),
  z.object({ error: z.string(), message: z.string().default('') }),
]);
const applySchema = z.object({
  rebuilt: z.array(z.string()),
  byHand: z.array(z.string()),
  notInFiles: z.array(z.unknown()),
  errors: z.array(z.string()),
});

/** Reads what `callcheck.py --json` printed. */
export function readCallCheck(stdout: string): CallSiteOutcome {
  let parsed: z.infer<typeof checkSchema>;
  try {
    parsed = checkSchema.parse(JSON.parse(stdout.trim().split('\n').pop() ?? ''));
  } catch {
    return { problem: 'failed', message: 'The check said nothing it could read' };
  }
  if ('error' in parsed) return { problem: parsed.error === 'no-site' ? 'no-site' : 'failed', message: parsed.message };
  if ('same' in parsed) return parsed;
  const missing = parsed.changed.flatMap((s) => s.calls.map((c) => ({ scenarioId: s.id, method: c.method, path: c.path, words: c.missing, suggestions: c.suggestions })));
  return { bundle: parsed.bundle, same: false, missing };
}

/** Runs the script with these arguments; its stdout, or why it could not run. */
function runScript(args: readonly string[], maxMs: number): Promise<{ stdout: string; code: number } | { problem: CallProblem; message: string }> {
  const folder = findPerfFolder();
  if (!folder) return Promise.resolve({ problem: 'no-folder', message: 'There is no performance/ folder' });
  // A copy of performance/ from before v1.46.0 has no checker.
  if (!existsSync(path.join(folder, SCRIPT))) return Promise.resolve({ problem: 'no-script', message: 'performance/ has no tools/callcheck.py: update it' });
  return new Promise((resolve) => {
    const child = spawn('python3', ['-I', SCRIPT, ...args], {
      cwd: folder,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH: [...BIN_DIRS, process.env.PATH ?? ''].join(path.delimiter), PYTHONIOENCODING: 'utf-8' },
    });
    let stdout = '';
    let stderr = '';
    const limit = setTimeout(() => child.kill('SIGTERM'), maxMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-2000)));
    child.once('error', () => {
      clearTimeout(limit);
      resolve({ problem: 'no-python', message: 'python3 could not be run' });
    });
    child.once('close', (code) => {
      clearTimeout(limit);
      resolve(code === null ? { problem: 'failed', message: 'The check took too long' } : stdout.trim() ? { stdout, code } : { problem: 'failed', message: stderr.trim().split('\n').pop() ?? 'The check said nothing' });
    });
  });
}

/** Runs it with a JSON file it reads, in a folder of its own that goes away after. */
async function withFile<T>(data: unknown, run: (file: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'qa-dash-calls-'));
  try {
    const file = path.join(dir, 'input.json');
    writeFileSync(file, JSON.stringify(data));
    return await run(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const runCallCheck: CallChecker = {
  check: (site, scenarios, known) =>
    withFile(
      scenarios.map((s) => ({ id: s.id, title: s.title, script: s.script, requests: s.requests.map((r) => ({ method: r.method, path: r.path })) })),
      async (file) => {
        // The site is one of two fixed words; the version only goes when it is a main-*.js name.
        const args = ['--json', '--site', site, '--scenarios', file, ...(known && BUNDLE.test(known) ? ['--known', known] : [])];
        const run = await runScript(args, MAX_CHECK_MS);
        return 'problem' in run ? run : readCallCheck(run.stdout);
      },
    ),
  apply: (changes, bundle) =>
    withFile(
      changes.map((c) => ({ id: c.id, script: c.script, method: c.method, old: c.old, new: c.to })),
      async (file) => {
        const run = await runScript(['--json', '--apply', file, ...(BUNDLE.test(bundle) ? ['--bundle', bundle] : [])], MAX_APPLY_MS);
        if ('problem' in run) return run;
        try {
          const out = applySchema.parse(JSON.parse(run.stdout.trim().split('\n').pop() ?? ''));
          return { rebuilt: out.rebuilt, byHand: out.byHand, notInFiles: out.notInFiles.length, errors: out.errors };
        } catch {
          return { problem: 'failed', message: 'The change said nothing it could read' };
        }
      },
    ),
};
