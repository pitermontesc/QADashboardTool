import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readPerfResult, type PerfOutcome } from '../src/server/perfCheck';
import { hasFindings, perfFindings, perfReport } from '../src/shared/perfReport';
import type { PerfCall, PerfCheck, PerfSite, Scenario, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.44.0):
 * - A 1-user check runs on Test or on Stage, as the QA chooses; a round runs on one site, and the check
 *   says where it ran. The script is told only when it is Stage, so older copies of performance/ keep working on Test.
 * - When a check finds something (a call that fails, one over the scenario's limit, or one clearly slower
 *   than its baseline), the app saves a report for the developers next to its data and the check points to it.
 *   A clean check saves nothing.
 * - The report says the site, what was found, what the user does, every call, and how to repeat it. Stage
 *   has no baselines (they were measured on Test), so its report compares with none.
 * - The QA can create a Jira issue from a check, with the text they reviewed. Once per check.
 */
const call = (name: string, extra: Partial<PerfCall> = {}): PerfCall => ({ name, times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });
const input = (extra: Partial<ScenarioInput> = {}): ScenarioInput => ({
  module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: 'Find a part fast', preconditions: '', steps: ['Open Parts', 'Search a part'],
  requests: [], testData: '', load: '', sla: '2 s', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', ...extra,
});
const scenario = (extra: Partial<ScenarioInput> = {}): Scenario =>
  ({ id: 's1', createdAt: 0, updatedAt: 0, ...input(extra) }) as unknown as Scenario;
const checkOf = (calls: PerfCall[], site?: PerfSite): PerfCheck => ({
  plan: 'part-list', startedAt: Date.UTC(2026, 11, 23, 14, 15), finishedAt: Date.UTC(2026, 11, 23, 14, 16), ok: true, calls, ...(site ? { site } : {}),
});

describe('what a check found', () => {
  it('counts failing calls, calls over the limit and calls clearly slower than their baseline', () => {
    const check = checkOf([
      call('GET /api/parts/', { failed: 2, codes: ['500'], why: 'Internal Server Error' }),
      call('GET /api/parts/{}', { maxMs: 2600 }),
      call('GET /api/shops/', { medianMs: 400, referenceMs: 160 }),
      call('GET /api/me', { medianMs: 170, referenceMs: 160 }),
    ]);
    const f = perfFindings(check, 2000);
    expect(f.failing.map((c) => c.name)).toEqual(['GET /api/parts/']);
    expect(f.slow.map((c) => c.name)).toEqual(['GET /api/parts/{}']);
    expect(f.slower.map((s) => s.call.name)).toEqual(['GET /api/shops/']);
    expect(hasFindings(f)).toBe(true);
  });

  it('finds nothing in a check where everything answers in time and as fast as before', () => {
    expect(hasFindings(perfFindings(checkOf([call('GET /api/parts/'), call('GET /api/me', { medianMs: 140 })]), 2000))).toBe(false);
  });
});

describe('the report for developers', () => {
  const found = checkOf([
    call('GET /api/parts/', { failed: 2, times: 8, codes: ['500', '502'], why: 'Internal Server Error' }),
    call('GET /api/parts/{}', { maxMs: 2600, medianMs: 900, referenceMs: 880 }),
    call('GET /api/shops/', { medianMs: 400, referenceMs: 160 }),
  ]);

  it('says what was found, where, what the user does, every call and how to repeat it', () => {
    const r = perfReport(scenario(), found, 'en');
    expect(r.title).toBe('Performance: Open the part list');
    expect(r.summary).toBe('1 of 3 calls fails · 1 over the limit · 1 slower than its baseline');
    expect(r.text).toContain('Site: Test (test.alpinedatasolutions.com)');
    expect(r.text).toMatch(/`GET \/api\/parts\/` — failed 2 of 8 times · HTTP 500, 502 · first answer: Internal Server Error/);
    expect(r.text).toMatch(/`GET \/api\/parts\/\{\}` — max 2600 ms · median 900 ms/);
    expect(r.text).toMatch(/`GET \/api\/shops\/` — median 400 ms against a 160 ms baseline \(\+150%\)/);
    expect(r.text).toContain('1. Open Parts\n2. Search a part');
    expect(r.text).toContain('| `GET /api/shops/` | 8 | 0 | 400 ms | 200 ms | 160 ms | 2 KB |');
    expect(r.text).toContain('`python3 tools/check.py part-list`');
    expect(r.html).toMatch(/^<!doctype html>/);
    expect(r.html).toContain(r.fragment);
  });

  it('on Stage, compares with no baseline and repeats on Stage', () => {
    const r = perfReport(scenario(), { ...found, site: 'stage', where: 'staging.alpinevm.com' }, 'en');
    expect(r.text).toContain('Site: Stage (staging.alpinevm.com)');
    expect(r.text).toContain('| `GET /api/shops/` | 8 | 0 | 400 ms | 200 ms | — | 2 KB |');
    expect(r.text).toContain('`python3 tools/check.py part-list --site stage`');
    expect(r.text).toContain('on Stage there is nothing to compare with');
    expect(r.name).toMatch(/-part-list-stage\.html$/);
  });

  it('says that a scenario that writes ran once and with --writes', () => {
    const r = perfReport(scenario({ kind: 'write', script: 'performance/work-orders/wo-create.jmx' }), { ...found, plan: 'wo-create' }, 'en');
    expect(r.text).toContain('`python3 tools/check.py wo-create --writes`');
    expect(r.text).toContain('1 user, once');
  });

  it('comes in the language asked for', () => {
    const r = perfReport(scenario(), found, 'es');
    expect(r.summary).toBe('1 de 3 llamadas falla · 1 pasa del límite · 1 más lenta que su referencia');
    expect(r.text).toContain('Sitio: Test (test.alpinedatasolutions.com)');
  });

  it('escapes what it shows in HTML', () => {
    const r = perfReport(scenario({ title: '<img src=x onerror=alert(1)>' }), checkOf([call('GET /api/<script>', { failed: 1 })]), 'en');
    expect(r.html).not.toContain('<img src=x');
    expect(r.html).not.toContain('<script>');
    expect(r.html).toContain('&lt;script&gt;');
  });
});

describe('what the script prints, with its site and results folder', () => {
  it('keeps the HTTP codes of each call, where it ran and its results folder', () => {
    const plan = { name: 'part-list', ok: false, problem: '', calls: [{ ...call('GET /api/parts/', { failed: 1, why: '500' }), group: false, codes: ['200', '500'] }] };
    const signIn = { name: 'login', ok: true, problem: '', calls: [] };
    const result = readPerfResult('part-list', JSON.stringify({ ok: false, site: 'stage', where: 'staging.alpinevm.com', folder: 'checks/2026-12-23-141600-stage', plans: [signIn, plan] }));
    expect(result).toMatchObject({ where: 'staging.alpinevm.com', folder: 'checks/2026-12-23-141600-stage', calls: [{ name: 'GET /api/parts/', codes: ['200', '500'] }] });
  });
});

describe('checking on Test or Stage, and reporting (API)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let sites: (PerfSite | undefined)[];
  let finish: (outcome: PerfOutcome) => void;
  let issues: { fields: Record<string, unknown> }[];
  let jiraDown: boolean;
  const fetchImpl: typeof fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    if (pathname === '/rest/api/2/issue' && init?.method === 'POST') {
      if (jiraDown) return Response.json({ errorMessages: ['Jira is down'] }, { status: 503 });
      issues.push(JSON.parse(String(init.body)));
      return Response.json({ key: `AVM-${900 + issues.length}` }, { status: 201 });
    }
    return Response.json({ issues: [] });
  };
  beforeEach(async () => {
    sites = [];
    issues = [];
    jiraDown = false;
    srv = await startServer({
      fetchImpl,
      perfCheck: (_plan, _writes, site) => {
        sites.push(site);
        return { done: new Promise((resolve) => (finish = resolve)), stop: () => finish({ problem: 'failed' }) };
      },
    });
  });
  afterEach(() => srv.close());
  const add = async (extra: Partial<ScenarioInput> = {}): Promise<string> => (await srv.call('POST', '/api/scenarios', input(extra))).body.id;
  const perf = async () => (await srv.call('GET', '/api/state')).body.perf;
  const ended = () => vi.waitFor(async () => expect((await perf()).running).toBeNull());
  const reportsDir = () => path.join(path.dirname(srv.file), 'perf-reports');
  const slowOne: PerfOutcome = { ok: true, where: 'staging.alpinevm.com', folder: 'checks/2026-12-23-141600-stage', calls: [call('GET /api/parts/', { maxMs: 2600 })] };
  const clean: PerfOutcome = { ok: true, calls: [call('GET /api/parts/')] };
  const connectJira = () => srv.call('PUT', '/api/jira/config', { site: 'https://example.atlassian.net', email: 'qa@example.com', jql: '', token: 'x' });

  it('runs on the site asked for, Test when none is said, and keeps where it ran', async () => {
    const id = await add();
    const res = await srv.call('POST', '/api/scenario-checks', { ids: [id], site: 'stage' });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ running: { scenarioId: id, site: 'stage' }, round: { site: 'stage' } });
    finish(slowOne);
    await ended();
    expect((await perf()).checks[id]).toMatchObject({ site: 'stage', where: 'staging.alpinevm.com', folder: 'checks/2026-12-23-141600-stage' });
    await srv.call('POST', '/api/scenario-checks', { ids: [id] });
    finish(clean);
    await ended();
    expect(sites).toEqual(['stage', 'test']);
    expect((await perf()).checks[id].site).toBe('test');
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [id], site: 'prod' })).status).toBe(400);
  });

  it('runs a round on one site: another site waits until it ends', async () => {
    const a = await add({ title: 'A', script: 'performance/x/plan-a.jmx' });
    const b = await add({ title: 'B', script: 'performance/x/plan-b.jmx' });
    await srv.call('POST', '/api/scenario-checks', { ids: [a], site: 'test' });
    const other = await srv.call('POST', '/api/scenario-checks', { ids: [b], site: 'stage' });
    expect(other.status).toBe(409);
    // The app speaks Spanish unless the QA changes it.
    expect(other.body.error).toBe('Hay comprobaciones en curso en Test: espera a que terminen, o detenlas, para comprobar en Stage');
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [b], site: 'test' })).status).toBe(202);
    finish(clean);
    await vi.waitFor(() => expect(sites).toEqual(['test', 'test']));
    finish(clean);
    await ended();
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [b], site: 'stage' })).status).toBe(202);
  });

  it('saves the report for developers when the check found something, and nothing when it is clean', async () => {
    const id = await add();
    await srv.call('POST', '/api/scenario-checks', { ids: [id], site: 'stage' });
    finish(slowOne);
    await ended();
    const report = (await perf()).checks[id].report as string;
    expect(report).toMatch(/perf-reports\/\d{4}-\d{2}-\d{2}-\d{4}-part-list-stage\.html$/);
    const file = path.join(reportsDir(), path.basename(report));
    const html = readFileSync(file, 'utf8');
    expect(html).toContain('Performance: Open the part list');
    expect(html).toContain('Stage (staging.alpinevm.com)');
    expect(html).toContain('GET /api/parts/');

    await srv.call('POST', '/api/scenario-checks', { ids: [id] });
    finish(clean);
    await ended();
    expect((await perf()).checks[id].report).toBeUndefined();
    expect(existsSync(file)).toBe(true);
  });

  it('creates a Jira issue from a check once, with the text the QA sent', async () => {
    const id = await add();
    await srv.call('POST', '/api/scenario-checks', { ids: [id] });
    finish(slowOne);
    await ended();
    const issue = { project: 'AVM', issueType: 'Bug', summary: '[Performance] Open the part list: 1 over the limit', description: '**Findings**\n- `GET /api/parts/` max 2600 ms' };

    expect((await srv.call('POST', `/api/scenario-checks/${id}/jira`, issue)).status).toBe(400);
    expect(issues).toEqual([]);
    await connectJira();
    expect((await srv.call('POST', `/api/scenario-checks/${id}/jira`, { ...issue, project: 'avm' })).status).toBe(400);
    expect((await srv.call('POST', `/api/scenario-checks/${id}/jira`, { ...issue, summary: ' ' })).status).toBe(400);

    const res = await srv.call('POST', `/api/scenario-checks/${id}/jira`, issue);
    expect(res.status).toBe(201);
    expect(res.body.key).toBe('AVM-901');
    expect(res.body.perf.checks[id].jira).toMatchObject({ key: 'AVM-901' });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.fields).toMatchObject({ project: { key: 'AVM' }, issuetype: { name: 'Bug' }, summary: issue.summary });
    expect(issues[0]!.fields.description).toContain('*Findings*');
    expect(issues[0]!.fields.assignee).toBeUndefined();

    const again = await srv.call('POST', `/api/scenario-checks/${id}/jira`, issue);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('Esta comprobación ya se reportó en AVM-901');
    expect(issues).toHaveLength(1);
    expect((await perf()).checks[id].jira.key).toBe('AVM-901');
  });

  it('reports nothing for a scenario without a check, and keeps the check unreported when Jira fails', async () => {
    const id = await add();
    await connectJira();
    const issue = { project: 'AVM', issueType: 'Bug', summary: 'Slow', description: '' };
    expect((await srv.call('POST', `/api/scenario-checks/${id}/jira`, issue)).status).toBe(404);
    expect((await srv.call('POST', '/api/scenario-checks/nope/jira', issue)).status).toBe(404);
    await srv.call('POST', '/api/scenario-checks', { ids: [id] });
    finish(slowOne);
    await ended();
    jiraDown = true;
    expect((await srv.call('POST', `/api/scenario-checks/${id}/jira`, issue)).status).toBeGreaterThanOrEqual(500);
    expect((await perf()).checks[id].jira).toBeUndefined();
    jiraDown = false;
    expect((await srv.call('POST', `/api/scenario-checks/${id}/jira`, issue)).status).toBe(201);
  });
});
