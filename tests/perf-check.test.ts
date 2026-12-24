import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findPerfFolder, readPerfResult, runPerfCheck, type PerfOutcome } from '../src/server/perfCheck';
import { perfPlan } from '../src/shared/scenarios';
import type { PerfCall, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.36.0): read scenarios with their JMeter script in `performance/` can be checked with 1 user
 * from the app, one or several at once; they run one at a time and the rest wait in line. The last result of
 * each scenario is kept; a check that could not run says why and leaves that result alone; a stopped one
 * leaves nothing. A problem that every other check would hit too (test user, JMeter, environment) ends the
 * round; one of a single script does not. A scenario that writes (v1.39.0) runs only alone and once the QA
 * confirms it, and its script is told that it may write.
 */
const scenario = (extra: Partial<ScenarioInput> = {}): ScenarioInput => ({
  module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
  testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', ...extra,
});
const call = (name: string, extra: Partial<PerfCall> = {}): PerfCall => ({ name, times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });

describe('the plan of a scenario', () => {
  it('comes from its script, only for a finished script', () => {
    expect(perfPlan(scenario())).toBe('part-list');
    expect(perfPlan(scenario({ kind: 'write' }))).toBe('part-list');
    expect(perfPlan(scenario({ coverage: 'in-progress' }))).toBeNull();
    for (const script of ['', 'https://example.com/part-list.jmx', 'performance/parts/part-list.js', 'performance/../../part-list.jmx', 'performance/parts/--users.jmx', 'performance/parts/a b.jmx']) {
      expect(perfPlan(scenario({ script })), script).toBeNull();
    }
  });
});

describe('1-user check (API)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let started: string[];
  /** Whether each check started was allowed to write. */
  let writes: boolean[];
  let stopped: number;
  let finish: (outcome: PerfOutcome) => void;
  beforeEach(async () => {
    started = [];
    writes = [];
    stopped = 0;
    srv = await startServer({
      perfCheck: (plan, allowed) => {
        started.push(plan);
        writes.push(allowed === true);
        return { done: new Promise((resolve) => (finish = resolve)), stop: () => { stopped++; finish({ problem: 'failed' }); } };
      },
    });
  });
  afterEach(() => srv.close());
  const add = async (extra: Partial<ScenarioInput> = {}): Promise<string> => (await srv.call('POST', '/api/scenarios', scenario(extra))).body.id;
  const perf = async () => (await srv.call('GET', '/api/state')).body.perf;
  const ended = () => vi.waitFor(async () => expect((await perf()).running).toBeNull());
  const check = (...ids: string[]) => srv.call('POST', '/api/scenario-checks', { ids });
  const good: PerfOutcome = { ok: true, calls: [call('GET /api/parts/')] };
  /** Three scenarios, each with its own plan: plan-0, plan-1 and plan-2. */
  const addThree = async () => [await add({ title: 'S0', script: 'performance/x/plan-0.jmx' }), await add({ title: 'S1', script: 'performance/x/plan-1.jmx' }), await add({ title: 'S2', script: 'performance/x/plan-2.jmx' })] as const;
  const hasStarted = (...plans: string[]) => vi.waitFor(() => expect(started).toEqual(plans));

  it('runs the script and keeps its result, also after the scenario is edited and in the data file', async () => {
    const id = await add();
    const res = await check(id);
    expect(res.status).toBe(202);
    expect(res.body.running.scenarioId).toBe(id);
    expect(started).toEqual(['part-list']);
    finish(good);
    await ended();
    await srv.call('PUT', `/api/scenarios/${id}`, scenario({ title: 'Open Parts' }));
    const result = (await perf()).checks[id];
    expect(result).toMatchObject({ plan: 'part-list', ok: true, calls: [call('GET /api/parts/')] });
    expect(result.finishedAt).toBeGreaterThanOrEqual(result.startedAt);
    expect(JSON.parse(readFileSync(srv.file, 'utf8')).perfChecks[id]).toEqual(result);
  });

  it('runs several one at a time, in order, and a scenario asked for twice only once', async () => {
    const [a, b, c] = await addThree();
    expect((await check(a, b, b)).body).toMatchObject({ running: { scenarioId: a }, waiting: [b] });
    expect((await check(a, b, c)).body).toMatchObject({ running: { scenarioId: a }, waiting: [b, c], round: { ids: [a, b, c] } });
    expect(started).toEqual(['plan-0']);
    finish(good);
    await hasStarted('plan-0', 'plan-1');
    finish({ problem: 'failed' });
    await hasStarted('plan-0', 'plan-1', 'plan-2');
    finish(good);
    await ended();
    const end = await perf();
    expect(Object.keys(end.checks).sort()).toEqual([a, c].sort());
    expect(end.problems).toEqual({ [b]: 'failed' });
    expect(end.round.ids).toEqual([a, b, c]);
  });

  it('runs a scenario that writes only alone and confirmed, and tells its script that it may write', async () => {
    const readable = await add();
    const writing = await add({ title: 'Create a part', kind: 'write', script: 'performance/x/create.jmx' });
    expect((await check(writing)).status).toBe(400);
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [readable, writing], writes: true })).status).toBe(400);
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [writing], writes: 'yes' })).status).toBe(400);
    expect(started).toEqual([]);
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [writing], writes: true })).status).toBe(202);
    finish(good);
    await ended();
    await check(readable);
    finish(good);
    await ended();
    expect(started).toEqual(['create', 'part-list']);
    expect(writes).toEqual([true, false]);
  });

  it('a scenario that becomes one that writes while it waits is not run: nobody confirmed it', async () => {
    const [a, b] = await addThree();
    await check(a, b);
    await srv.call('PUT', `/api/scenarios/${b}`, scenario({ title: 'S1', kind: 'write', script: 'performance/x/plan-1.jmx' }));
    finish(good);
    await ended();
    expect(started).toEqual(['plan-0']);
    expect((await perf()).round.ids).toEqual([a]);
  });

  it('never runs a scenario that has no finished script or does not exist, nor the others asked for with it', async () => {
    const readable = await add();
    for (const extra of [{ coverage: 'in-progress' }, { script: 'https://example.com/x.jmx' }] as Partial<ScenarioInput>[]) {
      expect((await check(readable, await add(extra))).status).toBe(400);
    }
    expect((await check(readable, 'nope')).status).toBe(404);
    expect((await check()).status).toBe(400);
    expect(started).toEqual([]);
  });

  it('a check that could not run says why, keeps the last result, and the next one clears it', async () => {
    const id = await add();
    await check(id);
    finish(good);
    await ended();
    await check(id);
    finish({ problem: 'sign-in' });
    await ended();
    expect((await perf()).problems).toEqual({ [id]: 'sign-in' });
    expect((await perf()).checks[id].ok).toBe(true);
    expect((await check(id)).body.problems).toEqual({});
    finish({ problem: 'failed' });
  });

  it('a failed sign-in ends the round: going on could lock the test user', async () => {
    const [a, b, c] = await addThree();
    await check(a, b, c);
    finish({ problem: 'sign-in' });
    await ended();
    expect(started).toEqual(['plan-0']);
    expect(await perf()).toMatchObject({ waiting: [], problems: { [a]: 'sign-in' }, round: { ids: [a] } });
  });

  it('stopping one leaves neither a result nor a problem, and the rest go on', async () => {
    const [a, b, c] = await addThree();
    await check(a, b, c);
    expect((await srv.call('DELETE', `/api/scenario-checks/${b}`)).body.waiting).toEqual([c]);
    expect(stopped).toBe(0);
    await srv.call('DELETE', `/api/scenario-checks/${a}`);
    expect(stopped).toBe(1);
    await hasStarted('plan-0', 'plan-2');
    finish(good);
    await ended();
    expect(await perf()).toMatchObject({ problems: {}, round: { ids: [c] } });
    expect(Object.keys((await perf()).checks)).toEqual([c]);
  });

  it('stopping all leaves nothing running or waiting', async () => {
    const [a, b, c] = await addThree();
    await check(a, b, c);
    expect((await srv.call('DELETE', '/api/scenario-checks')).status).toBe(200);
    await ended();
    expect(stopped).toBe(1);
    expect(started).toEqual(['plan-0']);
    expect(await perf()).toMatchObject({ running: null, waiting: [], problems: {}, checks: {}, round: { ids: [] } });
  });

  it('drops the result of a scenario deleted meanwhile, and skips one deleted while it waited', async () => {
    const [a, b, c] = await addThree();
    await check(a, b, c);
    await srv.call('DELETE', `/api/scenarios/${a}`);
    await srv.call('DELETE', `/api/scenarios/${b}`);
    finish(good);
    await hasStarted('plan-0', 'plan-2');
    finish(good);
    await ended();
    expect(Object.keys((await perf()).checks)).toEqual([c]);
  });
});

describe('what the script prints', () => {
  const raw = (name: string, extra = {}) => ({ ...call(name), group: false, codes: ['200'], ...extra });
  const signIn = { name: 'login', ok: true, problem: '', calls: [raw('POST login-actions/authenticate (password)')] };
  const print = (...plans: unknown[]) => JSON.stringify({ ok: true, where: 'test', plans });

  it('gives the calls of the plan, without its own sign-in or the totals', () => {
    const plan = { name: 'part-list', ok: false, problem: '', calls: [raw('[login] POST token'), raw('GET /api/parts/', { failed: 2, why: '500' }), raw('Open part list (total)', { group: true, referenceMs: null })] };
    const result = readPerfResult('part-list', print(signIn, plan));
    expect(result).toMatchObject({ ok: false, calls: [{ name: 'GET /api/parts/', failed: 2, why: '500' }] });
    expect('calls' in result && result.calls).toHaveLength(1);
  });

  it('tells a failed sign-in from a script that broke', () => {
    expect(readPerfResult('part-list', print({ ...signIn, ok: false }))).toEqual({ problem: 'sign-in' });
    expect(readPerfResult('login', print({ ...signIn, ok: false, problem: 'the app was never called: there was no token' }))).toEqual({ problem: 'sign-in' });
    expect(readPerfResult('part-list', print(signIn, { name: 'part-list', ok: false, problem: 'JMeter did not finish in time', calls: [] }))).toEqual({ problem: 'failed' });
    expect(readPerfResult('part-list', JSON.stringify({ error: 'no-users', message: 'No users file' }))).toEqual({ problem: 'no-users' });
    expect(readPerfResult('wo-close', JSON.stringify({ error: 'blocked', message: 'cannot be undone' }))).toEqual({ problem: 'blocked' });
    // v1.44.1: wo-close runs only on Stage; the script refuses it on Test with its own code.
    expect(readPerfResult('wo-close', JSON.stringify({ error: 'stage-only', message: 'runs only on stage' }))).toEqual({ problem: 'stage-only' });
    expect(readPerfResult('wo-create', JSON.stringify({ error: 'writes', message: 'name it alone, with --writes' }))).toEqual({ problem: 'writes' });
    expect(readPerfResult('part-list', JSON.stringify({ error: 'something new', message: '' }))).toEqual({ problem: 'failed' });
    for (const text of ['', 'Traceback…', '{}']) expect(readPerfResult('part-list', text)).toEqual({ problem: 'failed' });
  });
});

describe('running the script', () => {
  /** A `performance/` folder whose check.py is `body`. */
  const folder = (body: string): string => {
    const project = mkdtempSync(path.join(tmpdir(), 'qa-perf-'));
    mkdirSync(path.join(project, 'performance', 'tools'), { recursive: true });
    writeFileSync(path.join(project, 'performance', 'tools', 'check.py'), body);
    return path.join(project, 'performance');
  };
  afterEach(() => vi.unstubAllEnvs());

  it('finds the folder next to the app, however deep the app is', () => {
    const perf = folder('');
    const app = path.join(path.dirname(perf), 'release', 'mac', 'App.app', 'Contents', 'Resources', 'app.asar', 'dist', 'server');
    expect(findPerfFolder(app, '/nowhere', undefined)).toBe(perf);
    expect(findPerfFolder('/nowhere', '/nowhere', undefined)).toBeNull();
  });

  it('asks it for one plan and reads its answer', async () => {
    vi.stubEnv('QA_DASH_PERF', folder(`import json, sys
assert sys.argv[1:] == ['part-list', '--json'], sys.argv
print(json.dumps({'ok': True, 'plans': [{'name': 'part-list', 'ok': True, 'problem': '', 'calls': [
  {'name': 'GET /api/parts/', 'group': False, 'times': 8, 'failed': 0, 'medianMs': 150, 'maxMs': 200, 'referenceMs': 160, 'kb': 2, 'why': ''}]}]}))`));
    expect(await runPerfCheck('part-list').done).toEqual({ ok: true, calls: [call('GET /api/parts/')] });
  });

  it('lets a plan that writes do it only when told so', async () => {
    vi.stubEnv('QA_DASH_PERF', folder(`import json, sys
assert sys.argv[1:] == ['wo-create', '--json', '--writes'], sys.argv
print(json.dumps({'ok': True, 'plans': [{'name': 'wo-create', 'ok': True, 'problem': '', 'calls': [
  {'name': 'POST /api/work-order-details/create/', 'group': False, 'times': 1, 'failed': 0, 'medianMs': 150, 'maxMs': 200, 'referenceMs': 160, 'kb': 2, 'why': ''}]}]}))`));
    expect(await runPerfCheck('wo-create', true).done).toMatchObject({ ok: true, calls: [{ name: 'POST /api/work-order-details/create/', times: 1 }] });
  });

  it('when stopped, the script can still clean up what it left', async () => {
    const perf = folder(`import pathlib, signal, sys, time
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
try:
    pathlib.Path('raw').write_text('x')
    time.sleep(30)
finally:
    pathlib.Path('raw').unlink()
    pathlib.Path('cleaned').write_text('x')`);
    vi.stubEnv('QA_DASH_PERF', perf);
    const run = runPerfCheck('part-list');
    await vi.waitFor(() => expect(existsSync(path.join(perf, 'raw'))).toBe(true), 10_000);
    run.stop();
    await run.done;
    expect(existsSync(path.join(perf, 'raw'))).toBe(false);
    expect(existsSync(path.join(perf, 'cleaned'))).toBe(true);
  }, 20_000);
});
