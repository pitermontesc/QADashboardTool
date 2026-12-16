import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findPerfFolder, readPerfResult, runPerfCheck, type PerfOutcome } from '../src/server/perfCheck';
import { perfPlan } from '../src/shared/scenarios';
import type { PerfCall, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.35.0): a read scenario with its JMeter script in `performance/` can be checked with 1 user
 * from the app, one at a time. The last result of each scenario is kept; a check that could not run says
 * why and leaves that result alone; a stopped one leaves nothing. A scenario that writes is never run.
 */
const scenario = (extra: Partial<ScenarioInput> = {}): ScenarioInput => ({
  module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
  testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', ...extra,
});
const call = (name: string, extra: Partial<PerfCall> = {}): PerfCall => ({ name, times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });

describe('the plan of a scenario', () => {
  it('comes from its script, only for a finished script of a read scenario', () => {
    expect(perfPlan(scenario())).toBe('part-list');
    expect(perfPlan(scenario({ kind: 'write' }))).toBeNull();
    expect(perfPlan(scenario({ coverage: 'in-progress' }))).toBeNull();
    for (const script of ['', 'https://example.com/part-list.jmx', 'performance/parts/part-list.js', 'performance/../../part-list.jmx', 'performance/parts/--users.jmx', 'performance/parts/a b.jmx']) {
      expect(perfPlan(scenario({ script })), script).toBeNull();
    }
  });
});

describe('1-user check (API)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let started: string[];
  let stopped: number;
  let finish: (outcome: PerfOutcome) => void;
  beforeEach(async () => {
    started = [];
    stopped = 0;
    srv = await startServer({
      perfCheck: (plan) => {
        started.push(plan);
        return { done: new Promise((resolve) => (finish = resolve)), stop: () => { stopped++; finish({ problem: 'failed' }); } };
      },
    });
  });
  afterEach(() => srv.close());
  const add = async (extra: Partial<ScenarioInput> = {}): Promise<string> => (await srv.call('POST', '/api/scenarios', scenario(extra))).body.id;
  const perf = async () => (await srv.call('GET', '/api/state')).body.perf;
  const ended = () => vi.waitFor(async () => expect((await perf()).running).toBeNull());

  it('runs the script and keeps its result, also after the scenario is edited and in the data file', async () => {
    const id = await add();
    const res = await srv.call('POST', `/api/scenarios/${id}/check`, {});
    expect(res.status).toBe(202);
    expect(res.body.running.scenarioId).toBe(id);
    expect(started).toEqual(['part-list']);
    finish({ ok: true, calls: [call('GET /api/parts/')] });
    await ended();
    await srv.call('PUT', `/api/scenarios/${id}`, scenario({ title: 'Open Parts' }));
    const check = (await perf()).checks[id];
    expect(check).toMatchObject({ plan: 'part-list', ok: true, calls: [call('GET /api/parts/')] });
    expect(check.finishedAt).toBeGreaterThanOrEqual(check.startedAt);
    expect(JSON.parse(readFileSync(srv.file, 'utf8')).perfChecks[id]).toEqual(check);
  });

  it('runs one at a time', async () => {
    const [a, b] = [await add(), await add({ title: 'Open a part', script: 'performance/parts/part-detail.jmx' })];
    await srv.call('POST', `/api/scenarios/${a}/check`, {});
    expect((await srv.call('POST', `/api/scenarios/${b}/check`, {})).status).toBe(409);
    expect(started).toEqual(['part-list']);
    finish({ ok: true, calls: [call('GET /api/parts/')] });
    await ended();
    expect((await srv.call('POST', `/api/scenarios/${b}/check`, {})).status).toBe(202);
    expect(started).toEqual(['part-list', 'part-detail']);
    finish({ problem: 'failed' });
  });

  it('never runs a scenario that writes, has no finished script or does not exist', async () => {
    for (const extra of [{ kind: 'write' }, { coverage: 'in-progress' }, { script: 'https://example.com/x.jmx' }] as Partial<ScenarioInput>[]) {
      expect((await srv.call('POST', `/api/scenarios/${await add(extra)}/check`, {})).status).toBe(400);
    }
    expect((await srv.call('POST', '/api/scenarios/nope/check', {})).status).toBe(404);
    expect(started).toEqual([]);
  });

  it('a check that could not run says why, keeps the last result, and the next one clears it', async () => {
    const id = await add();
    await srv.call('POST', `/api/scenarios/${id}/check`, {});
    finish({ ok: true, calls: [call('GET /api/parts/')] });
    await ended();
    await srv.call('POST', `/api/scenarios/${id}/check`, {});
    finish({ problem: 'sign-in' });
    await ended();
    expect((await perf()).problem).toEqual({ scenarioId: id, code: 'sign-in' });
    expect((await perf()).checks[id].ok).toBe(true);
    expect((await srv.call('POST', `/api/scenarios/${id}/check`, {})).body.problem).toBeNull();
    finish({ problem: 'failed' });
  });

  it('stopping it leaves neither a result nor a problem', async () => {
    const id = await add();
    await srv.call('POST', `/api/scenarios/${id}/check`, {});
    expect((await srv.call('DELETE', '/api/scenario-check')).status).toBe(200);
    expect(stopped).toBe(1);
    await ended();
    expect(await perf()).toEqual({ running: null, problem: null, checks: {} });
  });

  it('drops the result of a scenario deleted meanwhile', async () => {
    const id = await add();
    await srv.call('POST', `/api/scenarios/${id}/check`, {});
    await srv.call('DELETE', `/api/scenarios/${id}`);
    finish({ ok: true, calls: [call('GET /api/parts/')] });
    await ended();
    expect((await perf()).checks).toEqual({});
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
