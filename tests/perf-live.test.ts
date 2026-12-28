import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { perfLine, runPerfCheck, type PerfOutcome } from '../src/server/perfCheck';
import { liveGroups } from '../src/client/components/PerfLiveDialog';
import type { PerfLive, PerfState, Scenario, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.45.0, USER-GUIDE "Live checks"): while 1-user checks run, the app shows what each one does, line
 * by line (check.py's steps and one line per call with its HTTP code and time), grouped by scenario in the order
 * they run. A new round starts an empty list; asking for a scenario again in the round replaces its lines. No
 * token or email reaches the screen, and each line is cut at 300 characters.
 */
describe('a line of the script', () => {
  it('loses tokens, emails and control characters, and is cut at 300 characters', () => {
    expect(perfLine('  ok   200    312 ms  GET /api/parts/')).toBe('  ok   200    312 ms  GET /api/parts/');
    expect(perfLine('  FAIL 401     12 ms  GET /api/x?t=eyJhbGciOi.eyJzdWIiOi.sig for qa.user@example.com')).toBe('  FAIL 401     12 ms  GET /api/x?t=[token] for [email]');
    expect(perfLine('\u001b[31mred\u001b[0m\tdone\u0007')).toBe('[31mred[0m\tdone');
    const long = perfLine('x'.repeat(500));
    expect(long).toHaveLength(300);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('the script says what it does', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('each line of its progress reaches the app while it runs, and the result is still read', async () => {
    const project = mkdtempSync(path.join(tmpdir(), 'qa-perf-'));
    mkdirSync(path.join(project, 'performance', 'tools'), { recursive: true });
    writeFileSync(path.join(project, 'performance', 'tools', 'check.py'), `import json, sys, time
print('part-list ...', file=sys.stderr, flush=True)
print('  ok   200    312 ms  GET /api/parts/', file=sys.stderr, flush=True)
time.sleep(0.3)
sys.stderr.write('  FAIL 500     40 ms  GET /api/parts/{id}')
print(json.dumps({'ok': False, 'plans': [{'name': 'part-list', 'ok': False, 'problem': '', 'calls': [
  {'name': 'GET /api/parts/', 'group': False, 'times': 1, 'failed': 0, 'medianMs': 312, 'maxMs': 312, 'referenceMs': None, 'kb': 2, 'why': ''}]}]}))`);
    vi.stubEnv('QA_DASH_PERF', path.join(project, 'performance'));
    const lines: string[] = [];
    const run = runPerfCheck('part-list', false, 'test', (line) => lines.push(line));
    await vi.waitFor(() => expect(lines).toEqual(['part-list ...', '  ok   200    312 ms  GET /api/parts/']), 5_000);
    expect(await run.done).toMatchObject({ ok: false, calls: [{ name: 'GET /api/parts/' }] });
    // The last line, without its line break, is not lost.
    expect(lines.at(-1)).toBe('  FAIL 500     40 ms  GET /api/parts/{id}');
  });
});

describe('live lines (API)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let say: (line: string) => void;
  let finish: (outcome: PerfOutcome) => void;
  beforeEach(async () => {
    srv = await startServer({
      perfCheck: (_plan, _writes, _site, onLine) => {
        say = (line) => onLine?.(line);
        return { done: new Promise((resolve) => (finish = resolve)), stop: () => finish({ problem: 'failed' }) };
      },
    });
  });
  afterEach(() => srv.close());
  const scenario = (title: string, plan: string): ScenarioInput => ({
    module: 'Parts', title, priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
    testData: '', load: '', sla: '', coverage: 'scripted', script: `performance/x/${plan}.jmx`, notes: '',
  });
  const add = async (title: string, plan: string): Promise<string> => (await srv.call('POST', '/api/scenarios', scenario(title, plan))).body.id;
  const live = async (): Promise<PerfLive> => (await srv.call('GET', '/api/scenario-checks/live')).body;
  const done: PerfOutcome = { ok: true, calls: [] };
  const texts = (l: PerfLive) => l.scenarios.map((s) => ({ id: s.scenarioId, lines: s.lines.map((x) => x.text), ended: s.finishedAt !== null }));

  it('keeps what each check said, by scenario, and a new round starts empty', async () => {
    const a = await add('A', 'plan-a');
    const b = await add('B', 'plan-b');
    expect(await live()).toEqual({ roundStartedAt: null, scenarios: [] });
    await srv.call('POST', '/api/scenario-checks', { ids: [a, b], site: 'test' });
    say('plan-a ...');
    say('  ok   200    100 ms  GET /api/a/');
    expect(texts(await live())).toEqual([{ id: a, lines: ['plan-a ...', '  ok   200    100 ms  GET /api/a/'], ended: false }]);
    finish(done);
    await vi.waitFor(async () => expect((await live()).scenarios).toHaveLength(2));
    say('plan-b ...');
    expect(texts(await live())).toEqual([
      { id: a, lines: ['plan-a ...', '  ok   200    100 ms  GET /api/a/'], ended: true },
      { id: b, lines: ['plan-b ...'], ended: false },
    ]);
    finish(done);
    await vi.waitFor(async () => expect((await srv.call('GET', '/api/state')).body.perf.running).toBeNull());
    // The last round stays to read until a new one starts.
    expect((await live()).scenarios).toHaveLength(2);
    await srv.call('POST', '/api/scenario-checks', { ids: [b], site: 'test' });
    expect(texts(await live())).toEqual([{ id: b, lines: [], ended: false }]);
    finish(done);
  });
});

describe('the live window', () => {
  const s = (id: string, plan: string): Scenario => ({
    id, module: 'Parts', title: id, priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [], testData: '', load: '', sla: '',
    coverage: 'scripted', script: `performance/x/${plan}.jmx`, notes: '', createdAt: 0, updatedAt: 0, lang: 'en', translations: {},
  } as unknown as Scenario);
  const entry = (scenarioId: string, startedAt: number, finishedAt: number | null) => ({ scenarioId, startedAt, finishedAt, dropped: 0, lines: [] });

  it('groups by scenario in the order the round runs them, each with where it stands', () => {
    const items = [s('A', 'a'), s('B', 'b'), s('C', 'c'), s('D', 'd'), s('E', 'e')];
    const perf: PerfState = {
      running: { scenarioId: 'B', startedAt: 20 },
      waiting: ['C'],
      round: { startedAt: 1, ids: ['A', 'B', 'C', 'D'] },
      problems: { D: 'no-data' },
      checks: { A: { plan: 'a', startedAt: 10, finishedAt: 19, ok: false, calls: [{ name: 'GET /a', times: 1, failed: 1, medianMs: 1, maxMs: 1, referenceMs: null, kb: 0, why: '500' }] } },
    };
    const live: PerfLive = { roundStartedAt: 1, scenarios: [entry('E', 2, 5), entry('A', 10, 19), entry('B', 20, null), entry('D', 30, 31)] };
    expect(liveGroups(items, perf, live).map((g) => [g.scenarioId, g.status])).toEqual([['A', 'fail'], ['B', 'running'], ['C', 'waiting'], ['D', 'problem'], ['E', 'stopped']]);
  });
});
