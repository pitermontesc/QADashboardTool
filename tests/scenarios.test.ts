import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { coverageByModule, reviewStatus, scenariosCsvRows, scenariosMarkdown } from '../src/shared/scenarios';
import { Store } from '../src/server/store';
import type { Scenario, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.30.0): the app keeps the critical scenarios of the app under test, for performance
 * scripts, and the two-weekly review of them.
 * - A scenario has a module, title, priority, kind, steps and the API calls it makes; the API
 *   validates them, creates, edits and deletes them, and they survive a restart.
 * - The coverage map lists the modules to cover in their order, with none, partial (some without a
 *   finished script) or full; a module only a scenario names is added at the end.
 * - The review is due with no review yet and from 14 days after the last one.
 * - An import merges by module and title (updating those, adding the rest) or replaces everything.
 * - Exports: Markdown for people (with the coverage table and the calls still to capture) and one CSV
 *   row per API call for JMeter.
 */

const DAY = 86_400_000;
const input = (extra: Partial<ScenarioInput> = {}): ScenarioInput => ({
  module: 'Work Orders', title: 'Open a work order', priority: 'critical', kind: 'read', goal: 'Mechanics open WOs all day',
  preconditions: '', steps: ['Open Work Orders', 'Click a work order'],
  requests: [
    { method: 'GET', path: '/api/work-orders/page/', notes: 'shopIds', baselineMs: 300, sizeKb: 2, captured: true },
    { method: 'GET', path: '/api/work-order-details/{id}', notes: '', baselineMs: 1737, sizeKb: 15, captured: true },
  ],
  testData: '', load: '25 users', sla: 'p95 < 2 s', coverage: 'none', script: '', notes: '', ...extra,
});
const scenario = (extra: Partial<Scenario> = {}): Scenario => ({ ...input(), id: 's1', createdAt: 1, updatedAt: 1, ...extra });

describe('scenario review', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  it('is due with no review and from 14 days after the last one', () => {
    expect(reviewStatus([], now)).toMatchObject({ last: null, due: true, daysLeft: null });
    expect(reviewStatus([{ at: now - 3 * DAY, by: 'Piter', notes: '' }], now)).toMatchObject({ due: false, daysLeft: 11 });
    expect(reviewStatus([{ at: now - 14 * DAY, by: '', notes: '' }], now)).toMatchObject({ due: true, daysLeft: 0 });
    expect(reviewStatus([{ at: now - 20 * DAY, by: '', notes: '' }], now).daysLeft).toBe(-6);
  });
});

describe('coverage by module', () => {
  it('keeps the listed order, marks each module and adds the ones only a scenario names', () => {
    const items = [
      scenario({ id: 'a', module: 'work orders', coverage: 'scripted' }),
      scenario({ id: 'b', module: 'Parts', coverage: 'scripted', priority: 'high' }),
      scenario({ id: 'c', module: 'Parts', coverage: 'none', priority: 'critical' }),
      scenario({ id: 'd', module: 'Login' }),
    ];
    expect(coverageByModule(items, ['Work Orders', 'Parts', 'Reports'])).toEqual([
      { module: 'Work Orders', scenarios: 1, scripted: 1, criticalOpen: 0, state: 'full' },
      { module: 'Parts', scenarios: 2, scripted: 1, criticalOpen: 1, state: 'partial' },
      { module: 'Reports', scenarios: 0, scripted: 0, criticalOpen: 0, state: 'none' },
      { module: 'Login', scenarios: 1, scripted: 0, criticalOpen: 1, state: 'partial' },
    ]);
  });
});

describe('exports', () => {
  const items = [
    scenario({ requests: [...input().requests, { method: 'POST', path: '/api/work-orders/', notes: 'body: new WO', baselineMs: null, sizeKb: null, captured: false }] }),
  ];
  it('writes Markdown any QA can read, with the gaps and the calls still to capture', () => {
    const md = scenariosMarkdown(items, ['Work Orders', 'Reports'], 'es', Date.parse('2026-12-14T12:00:00Z'));
    expect(md).toContain('# Escenarios críticos (2026-12-14)');
    expect(md).toContain('| Reports | **ninguno** | 0 |');
    expect(md).toContain('## Open a work order');
    expect(md).toContain('- **Prioridad:** Crítico · Lectura');
    expect(md).toContain('2. Click a work order');
    expect(md).toContain('| GET | `/api/work-order-details/{id}` | 1737 ms · 15 KB | — |');
    expect(md).toContain('| POST | `/api/work-orders/` (por capturar) | — | body: new WO |');
  });

  it('writes one CSV row per API call for JMeter', () => {
    const rows = scenariosCsvRows(items);
    expect(rows[0]).toEqual(['scenario', 'module', 'priority', 'kind', 'order', 'method', 'path', 'notes', 'baseline_ms', 'size_kb', 'captured', 'sla', 'load', 'coverage']);
    expect(rows).toHaveLength(4);
    expect(rows[2]).toEqual(['Open a work order', 'Work Orders', 'critical', 'read', 2, 'GET', '/api/work-order-details/{id}', '', 1737, 15, 'yes', 'p95 < 2 s', '25 users', 'none']);
    expect(rows[3]?.[10]).toBe('no');
  });
});

describe('scenarios API', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer();
  });
  afterAll(() => srv.close());

  it('creates, edits and deletes a scenario, and validates it', async () => {
    const created = await srv.call('POST', '/api/scenarios', input());
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ module: 'Work Orders', title: 'Open a work order', coverage: 'none' });
    expect((await srv.call('GET', '/api/state')).body.scenarios.items).toHaveLength(1);

    const edited = await srv.call('PUT', `/api/scenarios/${created.body.id}`, input({ coverage: 'scripted', script: 'jmeter/wo.jmx' }));
    expect(edited.body).toMatchObject({ id: created.body.id, coverage: 'scripted', script: 'jmeter/wo.jmx', createdAt: created.body.createdAt });

    expect((await srv.call('POST', '/api/scenarios', input({ module: ' ' }))).status).toBe(400);
    expect((await srv.call('POST', '/api/scenarios', { ...input(), requests: [{ method: 'FETCH', path: '/x' }] })).status).toBe(400);
    expect((await srv.call('PUT', '/api/scenarios/nope', input())).status).toBe(404);

    expect((await srv.call('DELETE', `/api/scenarios/${created.body.id}`)).status).toBe(204);
    expect((await srv.call('GET', '/api/state')).body.scenarios.items).toHaveLength(0);
    expect((await srv.call('DELETE', `/api/scenarios/${created.body.id}`)).status).toBe(404);
  });

  it('saves the module list without blanks or repeats, and records reviews newest first', async () => {
    const saved = await srv.call('PUT', '/api/scenario-modules', { modules: ['Work Orders', ' ', 'work orders', 'Parts '] });
    expect(saved.body.modules).toEqual(['Work Orders', 'Parts']);
    await srv.call('POST', '/api/scenario-reviews', { notes: 'first' });
    const second = await srv.call('POST', '/api/scenario-reviews', { notes: 'added Reports' });
    expect(second.status).toBe(201);
    expect(second.body.reviews.map((r: { notes: string }) => r.notes)).toEqual(['added Reports', 'first']);
  });

  it('imports a catalog: merge updates by module and title and adds the rest; replace drops the others', async () => {
    await srv.call('POST', '/api/scenarios', input({ title: 'Search work orders' }));
    const merged = await srv.call('POST', '/api/scenario-import', {
      items: [input({ title: 'SEARCH work orders ', coverage: 'in-progress' }), input({ module: 'Reports', title: 'Run Inventory Valuation' })],
      modules: ['Reports'],
      mode: 'merge',
    });
    expect(merged.body).toMatchObject({ added: 1, updated: 1 });
    expect(merged.body.state.items.map((s: Scenario) => [s.title, s.coverage])).toEqual([
      // Titles are saved trimmed.
      ['SEARCH work orders', 'in-progress'],
      ['Run Inventory Valuation', 'none'],
    ]);
    expect(merged.body.state.modules).toEqual(['Work Orders', 'Parts', 'Reports']);

    const replaced = await srv.call('POST', '/api/scenario-import', { items: [input({ module: 'Login', title: 'Sign in' })], modules: ['Login'], mode: 'replace' });
    expect(replaced.body.state.items.map((s: Scenario) => s.title)).toEqual(['Sign in']);
    expect(replaced.body.state.modules).toEqual(['Login']);
    expect((await srv.call('POST', '/api/scenario-import', { items: [{ title: 'no module' }] })).status).toBe(400);
  });

  it('keeps the scenarios across a restart, and a file from before v1.30.0 has none', async () => {
    const reopened = new Store(srv.file).getState().scenarios;
    expect(reopened.items.map((s) => s.title)).toEqual(['Sign in']);
    expect(reopened.reviews.length).toBe(2);

    const old = JSON.parse(readFileSync(srv.file, 'utf8'));
    delete old.scenarios;
    writeFileSync(srv.file, JSON.stringify(old));
    expect(new Store(srv.file).getState().scenarios).toEqual({ items: [], modules: [], reviews: [] });
  });
});
