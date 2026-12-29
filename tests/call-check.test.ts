import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callChanges, readCallCheck, type CallChecker, type CallFileChange, type CallSiteOutcome } from '../src/server/callCheck';
import type { CallMissing, PerfSite, Scenario, ScenarioInput, ScenarioRequest } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.46.0): the app changes its API calls from one version to the next. The app asks each site (Test and
 * Stage) which version of its app it runs, when it starts and every few hours, and reads the code again only for a
 * new version (or when the scenarios' calls changed since); "Check now" reads it again anyway. The calls a site's app
 * no longer makes are listed by call, with the sites missing it, the words of its path that left the code and the
 * paths that look most like it. Nothing changes until the QA confirms it: a new path for the call (its time is cleared:
 * it was measured on the old call; a note in the scenario's language keeps the old path), or none to remove it; then
 * the scenario's file in performance/ and its plan. A call the QA keeps is hidden while the same sites miss it.
 */
const req = (path: string, extra: Partial<ScenarioRequest> = {}): ScenarioRequest => ({ method: 'GET', path, notes: '', baselineMs: 150, sizeKb: 2, captured: true, ...extra });
const input = (extra: Partial<ScenarioInput> = {}): ScenarioInput => ({
  module: 'Work Orders', title: 'Close a work order', priority: 'critical', kind: 'write', goal: '', preconditions: '', steps: [],
  requests: [req('/api/work-orders/{workOrderId}'), req('/api/warranty-claims/work-order/{workOrderId}/auto-creation-count', { notes: 'Before closing.' })],
  testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/work-orders/wo-close.jmx', notes: '', lang: 'en', ...extra,
});
const missing = (scenarioId: string, path: string, extra: Partial<CallMissing> = {}): CallMissing => ({ scenarioId, method: 'GET', path, words: [], suggestions: [], ...extra });
const scenarioOf = (id: string, requests: ScenarioRequest[]): Scenario => ({ ...input({ requests }), id, createdAt: 0, updatedAt: 0, lang: 'en', translations: {} });

describe('the calls to review', () => {
  const s1 = scenarioOf('s1', [req('/api/a'), req('/api/b')]);
  const s2 = scenarioOf('s2', [req('/api/c')]);

  it('join what each site found by call, in the order of the scenarios and their calls', () => {
    const { changes, kept } = callChanges([s1, s2], {
      test: [missing('s2', '/api/c', { words: ['c'] }), missing('s1', '/api/b', { words: ['b'], suggestions: ['/api/b2'] })],
      stage: [missing('s1', '/api/b', { words: ['b'], suggestions: ['/api/b3'] })],
    }, []);
    expect(kept).toBe(0);
    expect(changes).toEqual([
      { scenarioId: 's1', method: 'GET', path: '/api/b', sites: ['test', 'stage'], words: ['b'], suggestions: ['/api/b2', '/api/b3'] },
      { scenarioId: 's2', method: 'GET', path: '/api/c', sites: ['test'], words: ['c'], suggestions: [] },
    ]);
  });

  it('leave out the calls and scenarios that are no longer there', () => {
    const { changes } = callChanges([s1], { test: [missing('s1', '/api/gone'), missing('s9', '/api/a'), { ...missing('s1', '/api/a'), method: 'POST' }] }, []);
    expect(changes).toEqual([]);
  });

  it('hide a kept call while the same sites miss it, and show it again when another site misses it too', () => {
    const keptKey = 's1 GET /api/b test';
    expect(callChanges([s1], { test: [missing('s1', '/api/b')] }, [keptKey])).toEqual({ changes: [], kept: 1 });
    expect(callChanges([s1], { test: [missing('s1', '/api/b')], stage: [missing('s1', '/api/b')] }, [keptKey]).changes).toHaveLength(1);
  });
});

describe("the script's answer", () => {
  it('is the version, and the calls of each scenario that the code no longer has', () => {
    const out = JSON.stringify({
      site: 'test', where: 'https://test.example.com', bundle: 'main-ABC123.js', paths: 900, scenarios: 2, calls: 9,
      changed: [{ id: 's1', file: '', script: '', title: 'Close', calls: [{ method: 'GET', path: '/api/x/{id}/old', found: false, missing: ['old'], suggestions: ['/api/x/{id}/new'] }] }],
    });
    expect(readCallCheck(`${out}\n`)).toEqual({ bundle: 'main-ABC123.js', same: false, missing: [missing('s1', '/api/x/{id}/old', { words: ['old'], suggestions: ['/api/x/{id}/new'] })] });
    expect(readCallCheck(JSON.stringify({ site: 'test', where: 'x', bundle: 'main-ABC123.js', same: true }))).toEqual({ bundle: 'main-ABC123.js', same: true });
  });

  it('says why when the site could not be read or the answer is not one', () => {
    expect(readCallCheck(JSON.stringify({ error: 'no-site', message: 'Could not read the app of https://x: timed out' }))).toEqual({ problem: 'no-site', message: 'Could not read the app of https://x: timed out' });
    expect(readCallCheck('Traceback (most recent call last)')).toMatchObject({ problem: 'failed' });
    expect(readCallCheck(JSON.stringify({ bundle: 'main-X.js', changed: [{ id: 's1', calls: [{ method: 'FETCH', path: '/api/x' }] }] }))).toMatchObject({ problem: 'failed' });
  });
});

describe('checking the calls (API)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  /** What each site answers, and what each check was asked. */
  let answers: Record<PerfSite, CallSiteOutcome>;
  let asked: { site: PerfSite; known: string | null; ids: string[] }[];
  let applied: { changes: CallFileChange[]; bundle: string }[];
  const checker = (): CallChecker => ({
    check: async (site, scenarios, known) => {
      asked.push({ site, known, ids: scenarios.map((s) => s.id) });
      return answers[site];
    },
    apply: async (changes, bundle) => {
      applied.push({ changes: [...changes], bundle });
      return { rebuilt: [], byHand: ['wo-close.json'], notInFiles: 0, errors: [] };
    },
  });
  const start = async (extra: Parameters<typeof startServer>[0] = {}) => {
    srv = await startServer({ callCheck: checker(), firstCallCheckMs: 1_000_000_000, ...extra });
  };
  beforeEach(() => {
    asked = [];
    applied = [];
  });
  afterEach(() => srv.close());
  const add = async (extra: Partial<ScenarioInput> = {}): Promise<Scenario> => (await srv.call('POST', '/api/scenarios', input(extra))).body;
  const calls = async () => (await srv.call('GET', '/api/state')).body.perf.calls;
  const checked = () => vi.waitFor(async () => expect((await calls()).running).toBe(false));
  const checkNow = async () => {
    const res = await srv.call('POST', '/api/scenario-calls/check', {});
    expect(res.status).toBe(202);
    await checked();
  };
  const oldCall = '/api/warranty-claims/work-order/{workOrderId}/auto-creation-count';
  const newCall = '/api/warranty-claims/work-order/{workOrderId}/close-preview';

  it('asks both sites and lists each call no longer in the app, with the sites missing it', async () => {
    await start();
    const s = await add();
    answers = {
      test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall, { words: ['auto-creation-count'], suggestions: [newCall] })] },
      stage: { bundle: 'main-OLD1.js', same: false, missing: [] },
    };
    await checkNow();
    expect(asked.map((a) => a.site).sort()).toEqual(['stage', 'test']);
    expect(asked[0]!.ids).toEqual([s.id]);
    const state = await calls();
    expect(state.sites.test).toMatchObject({ bundle: 'main-NEW1.js' });
    expect(state.sites.stage).toMatchObject({ bundle: 'main-OLD1.js' });
    expect(state.changes).toEqual([{ scenarioId: s.id, method: 'GET', path: oldCall, sites: ['test'], words: ['auto-creation-count'], suggestions: [newCall] }]);
  });

  it('reads the code when the app starts with nothing checked yet', async () => {
    answers = { test: { bundle: 'main-A.js', same: false, missing: [] }, stage: { bundle: 'main-B.js', same: false, missing: [] } };
    await start({ firstCallCheckMs: 20 });
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await checked();
    expect(asked.map((a) => a.known)).toEqual([null, null]);
    expect((await calls()).sites).toMatchObject({ test: { bundle: 'main-A.js' }, stage: { bundle: 'main-B.js' } });
  });

  /** A check of one scenario's calls, then the app starts again on the same data. */
  const restarted = async (between: () => Promise<unknown> = async () => undefined) => {
    await start();
    await add();
    answers = { test: { bundle: 'main-A.js', same: false, missing: [] }, stage: { bundle: 'main-B.js', same: false, missing: [] } };
    await checkNow();
    await between();
    await srv.close();
    asked = [];
    srv = await startServer({ callCheck: checker(), firstCallCheckMs: 20 }, path.dirname(srv.file));
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await checked();
    return Object.fromEntries(asked.map((a) => [a.site, a.known]));
  };

  it('on the next start asks each site only whether it still runs the version checked; the QA can read it again', async () => {
    expect(await restarted()).toEqual({ test: 'main-A.js', stage: 'main-B.js' });
    asked = [];
    await checkNow();
    expect(asked.map((a) => a.known)).toEqual([null, null]);
  });

  it('reads it again on the same version for the calls added since', async () => {
    expect(await restarted(() => add({ title: 'Another' }))).toEqual({ test: null, stage: null });
  });

  it('keeps what it found last time when a site cannot be read, and says why', async () => {
    await start();
    const s = await add();
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-OLD1.js', same: false, missing: [] } };
    await checkNow();
    answers.test = { problem: 'no-site', message: 'timed out' };
    await checkNow();
    const state = await calls();
    expect(state.sites.test).toMatchObject({ bundle: 'main-NEW1.js', error: 'timed out' });
    expect(state.changes).toHaveLength(1);
  });

  it('says when it cannot check at all', async () => {
    await start();
    await add();
    answers = { test: { problem: 'no-script', message: 'performance/ has no tools/callcheck.py' }, stage: { problem: 'no-script', message: '' } };
    await checkNow();
    expect(await calls()).toMatchObject({ problem: 'no-script', changes: [] });
  });

  it('changes a call only as the QA confirms it: new path, its time cleared, the old one in a note, then performance/', async () => {
    await start();
    const s = await add();
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-OLD1.js', same: false, missing: [] } };
    await checkNow();
    expect((await srv.call('GET', '/api/state')).body.scenarios.items[0].requests[1].path).toBe(oldCall);

    const res = await srv.call('POST', '/api/scenario-calls/apply', { scenarioId: s.id, method: 'GET', path: oldCall, to: newCall });
    expect(res.status).toBe(200);
    const changed = res.body.scenario.requests[1];
    expect(changed).toMatchObject({ method: 'GET', path: newCall, baselineMs: null, sizeKb: null, captured: false });
    expect(changed.notes).toMatch(new RegExp(`^Before closing\\. Was ${oldCall.replace(/[{}]/g, '\\$&')} until \\d{4}-\\d{2}-\\d{2} \\(main-NEW1\\.js\\)\\.$`));
    expect(res.body.scenario.requests[0]).toEqual(req('/api/work-orders/{workOrderId}'));
    expect(applied).toEqual([{ changes: [{ id: s.id, script: s.script, method: 'GET', old: oldCall, to: newCall }], bundle: 'main-NEW1.js' }]);
    expect(res.body.files).toEqual({ rebuilt: [], byHand: ['wo-close.json'], notInFiles: 0, errors: [] });
    expect(res.body.perf.calls.changes).toEqual([]);
    // Saved, in the data file too.
    const saved = JSON.parse(readFileSync(srv.file, 'utf8'));
    expect(saved.scenarios.items[0].requests[1].path).toBe(newCall);
  });

  it("writes the note in the scenario's language", async () => {
    await start();
    const s = await add({ lang: 'es' });
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] } };
    await checkNow();
    const res = await srv.call('POST', '/api/scenario-calls/apply', { scenarioId: s.id, method: 'GET', path: oldCall, to: newCall });
    expect(res.body.scenario.requests[1].notes).toMatch(/^Before closing\. Antes: .+ \(hasta \d{4}-\d{2}-\d{2}, main-NEW1\.js\)\.$/);
  });

  it('removes a call when the QA confirms none replaces it', async () => {
    await start();
    const s = await add();
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-OLD1.js', same: false, missing: [] } };
    await checkNow();
    const res = await srv.call('POST', '/api/scenario-calls/apply', { scenarioId: s.id, method: 'GET', path: oldCall, to: null });
    expect(res.status).toBe(200);
    expect(res.body.scenario.requests.map((r: ScenarioRequest) => r.path)).toEqual(['/api/work-orders/{workOrderId}']);
    expect(applied[0]!.changes[0]!.to).toBeNull();
  });

  it('refuses a change that is not on the list, a path that is not an API path, or a call the scenario already has', async () => {
    await start();
    const s = await add();
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-OLD1.js', same: false, missing: [] } };
    await checkNow();
    const apply = (body: object) => srv.call('POST', '/api/scenario-calls/apply', { scenarioId: s.id, method: 'GET', path: oldCall, ...body });
    expect((await apply({ path: '/api/work-orders/{workOrderId}', to: newCall })).status).toBe(404);
    for (const to of ['https://evil.example.com/api/x', '/api/x y', '/api/../secret', '/api/x?y=1', 'api/x']) expect((await apply({ to })).status, to).toBe(400);
    expect((await apply({ to: oldCall })).status).toBe(400);
    expect((await apply({ to: '/api/work-orders/{workOrderId}' })).status).toBe(409);
    expect(applied).toEqual([]);
    expect((await srv.call('GET', '/api/state')).body.scenarios.items[0].requests[1].path).toBe(oldCall);
  });

  it('does not change a scenario while it is being checked', async () => {
    let finish: () => void = () => undefined;
    await start({ perfCheck: () => ({ done: new Promise((resolve) => (finish = () => resolve({ ok: true, calls: [] }))), stop: () => finish() }) });
    const s = await add({ kind: 'read' });
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-OLD1.js', same: false, missing: [] } };
    await checkNow();
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [s.id] })).status).toBe(202);
    expect((await srv.call('POST', '/api/scenario-calls/apply', { scenarioId: s.id, method: 'GET', path: oldCall, to: newCall })).status).toBe(409);
    expect(applied).toEqual([]);
    finish();
  });

  it('keeps a call as it is until the sites missing it change, and shows the kept ones again when asked', async () => {
    await start();
    const s = await add();
    answers = { test: { bundle: 'main-NEW1.js', same: false, missing: [missing(s.id, oldCall)] }, stage: { bundle: 'main-OLD1.js', same: false, missing: [] } };
    await checkNow();
    const kept = await srv.call('POST', '/api/scenario-calls/keep', { scenarioId: s.id, method: 'GET', path: oldCall });
    expect(kept.status).toBe(200);
    expect(kept.body.calls).toMatchObject({ changes: [], kept: 1 });
    // Test runs a newer version that still misses it: it stays kept.
    answers.test = { bundle: 'main-NEW2.js', same: false, missing: [missing(s.id, oldCall)] };
    await checkNow();
    expect(await calls()).toMatchObject({ changes: [], kept: 1 });
    // Stage is updated and misses it too: it comes back.
    answers.stage = { bundle: 'main-NEW2.js', same: false, missing: [missing(s.id, oldCall)] };
    await checkNow();
    expect(await calls()).toMatchObject({ changes: [{ sites: ['test', 'stage'] }], kept: 0 });
    // Kept again, then shown again.
    await srv.call('POST', '/api/scenario-calls/keep', { scenarioId: s.id, method: 'GET', path: oldCall });
    const shown = await srv.call('DELETE', '/api/scenario-calls/kept');
    expect(shown.body.calls).toMatchObject({ changes: [{ path: oldCall }], kept: 0 });
  });

  it('has no checker without the performance folder in tests or the demo unless one is given', async () => {
    srv = await startServer({ launchClaude: async () => ({ exitCode: 0 }) as never });
    expect((await srv.call('POST', '/api/scenario-calls/check', {})).status).toBe(400);
  });
});
