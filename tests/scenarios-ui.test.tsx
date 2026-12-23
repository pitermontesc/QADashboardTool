// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ScenariosView } from '../src/client/components/ScenariosView';
import { LangProvider } from '../src/client/i18n';
import { setPerfSite } from '../src/client/perfSite';
import type { PerfCall, PerfState, Scenario, ScenarioInput, ScenariosState } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.30.0, UI; v1.36.0 puts the results first and the coverage map behind «See by module»):
 * the Scenarios view shows the coverage map on request (modules without scenarios included), filters the
 * list by a module, opens a scenario to its steps and API calls, records the
 * two-weekly review and asks a second click before deleting.
 */
const input = (module: string, title: string, extra: Partial<ScenarioInput> = {}): ScenarioInput => ({
  module, title, priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: ['Open the list', 'Click the first row'],
  requests: [{ method: 'GET', path: '/api/work-order-details/{id}', notes: '', baselineMs: 1737, sizeKb: 15, captured: true }],
  testData: '', load: '', sla: 'p95 < 2 s', coverage: 'none', script: '', notes: '', ...extra,
});

describe('Scenarios view (UI)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer();
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
    await srv.call('PUT', '/api/scenario-modules', { modules: ['Work Orders', 'Parts', 'Reports'] });
    await srv.call('POST', '/api/scenarios', input('Work Orders', 'Open a work order'));
    await srv.call('POST', '/api/scenarios', input('Parts', 'Search a part', { priority: 'high', coverage: 'scripted' }));
  });
  afterEach(() => {
    cleanup();
    setPerfSite('test');
  });
  afterAll(() => srv.close());

  async function show() {
    const initial = (await srv.call('GET', '/api/state')).body.scenarios as ScenariosState;
    const notices: string[] = [];
    function Harness() {
      const [scenarios, setScenarios] = useState(initial);
      return <ScenariosView scenarios={scenarios} translating={0} onChange={setScenarios} onNotice={(m) => notices.push(m)} onError={(m) => notices.push(`error: ${m}`)} />;
    }
    render(<LangProvider value="es"><Harness /></LangProvider>);
    return notices;
  }

  it('shows the coverage map, filters by module and opens a scenario', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Ver por módulo' }));
    expect(screen.getByRole('button', { name: 'Reports: Sin escenarios' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Parts: 1 escenario · 1 con script' })).toBeTruthy();
    expect(screen.getByText('2 escenarios')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Parts/ }));
    expect(screen.getByText('1 de 2 escenarios')).toBeTruthy();
    expect(screen.queryByText('Open a work order')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Parts/ }));
    fireEvent.click(screen.getByText('Open a work order'));
    expect(screen.getByText('Click the first row')).toBeTruthy();
    expect(screen.getByText('/api/work-order-details/{id}')).toBeTruthy();
    expect(screen.getByText('1737 ms · 15 KB')).toBeTruthy();
  });

  it('records the review when it is due, and deletes only on the second click', async () => {
    const notices = await show();
    expect(screen.getByText('Toca revisar los escenarios.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Marcar revisión hecha/ }));
    fireEvent.change(screen.getByLabelText('Qué revisaste o cambiaste (opcional)'), { target: { value: 'Added Reports' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar revisión/ }));
    await waitFor(() => expect(screen.queryByText('Toca revisar los escenarios.')).toBeNull());
    expect(screen.getByText(/Última revisión hace 0 días/)).toBeTruthy();
    expect((await srv.call('GET', '/api/state')).body.scenarios.reviews[0].notes).toBe('Added Reports');

    const card = screen.getByText('Search a part').closest('article')!;
    fireEvent.click(within(card).getByText('Search a part'));
    fireEvent.click(within(card).getByRole('button', { name: /Borrar/ }));
    expect((await srv.call('GET', '/api/state')).body.scenarios.items).toHaveLength(2);
    fireEvent.click(within(card).getByRole('button', { name: /¿Confirmar\?/ }));
    await waitFor(() => expect(screen.queryByText('Search a part')).toBeNull());
    expect((await srv.call('GET', '/api/state')).body.scenarios.items).toHaveLength(1);
    expect(notices).toContain('Escenario borrado');
  });

  it('in English shows each scenario translated, and the original with a notice while Claude translates it (v1.32.0)', () => {
    const base = { ...input('Work Orders', 'Abrir una orden'), id: 'a', createdAt: 1, updatedAt: 1, lang: 'es' as const };
    const state: ScenariosState = {
      modules: ['Work Orders'], reviews: [],
      items: [
        { ...base, translations: { en: { title: 'Open a work order', goal: '', preconditions: '', steps: ['Open the list', 'Click the first row'], testData: '', load: '', sla: 'p95 < 2 s', notes: '', requestNotes: [''] } } },
        { ...base, id: 'b', title: 'Buscar una orden', translations: {} },
      ],
    };
    render(<LangProvider value="en"><ScenariosView scenarios={state} translating={1} onChange={() => undefined} onNotice={() => undefined} onError={() => undefined} /></LangProvider>);
    expect(screen.getByText('Open a work order')).toBeTruthy();
    expect(screen.queryByText('Abrir una orden')).toBeNull();
    expect(screen.getByText('Buscar una orden')).toBeTruthy();
    expect(screen.getByText(/Translating 1 scenario into English with Claude/)).toBeTruthy();
  });

  describe('1-user checks (v1.36.0)', () => {
    const call = (extra: Partial<PerfCall> = {}): PerfCall => ({ name: 'GET /api/parts/', times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });
    const item = (id: string, title: string, extra: Partial<Scenario> = {}): Scenario => ({
      ...input('Parts', title), id, createdAt: 1, updatedAt: 1, lang: 'en', translations: {}, coverage: 'scripted', script: `performance/parts/${id}.jmx`, ...extra,
    });
    const items = [
      item('good', 'Open the parts'), item('broken', 'Open a part'), item('new', 'Search parts'), item('writes', 'Create a part', { kind: 'write' }),
      item('draft', 'Close a part order', { kind: 'write', coverage: 'in-progress' }),
    ];
    const result = (plan: string, c: PerfCall) => ({ plan, startedAt: 1, finishedAt: 2, ok: !c.failed, calls: [c] });
    const perf: PerfState = { running: null, waiting: [], round: null, problems: {}, checks: { good: result('good', call()), broken: result('broken', call({ failed: 8, why: '500' })) } };
    const showChecks = (state: PerfState) => {
      const asked: { method: string; path: string; body: unknown }[] = [];
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        asked.push({ method: init?.method ?? 'GET', path: url, body: init?.body ? JSON.parse(String(init.body)) : null });
        return new Response(JSON.stringify(state), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      render(<LangProvider value="en"><ScenariosView scenarios={{ modules: ['Parts'], reviews: [], items }} translating={0} perf={state} onChange={() => undefined} onPerf={() => undefined} onNotice={() => undefined} onError={() => undefined} /></LangProvider>);
      return asked;
    };
    const titles = () => screen.getAllByRole('article').map((a) => a.querySelector('b')?.textContent);

    it('counts the scenarios by result, and a tile shows only its own', () => {
      showChecks(perf);
      const tiles = within(screen.getByRole('group', { name: 'How the scenarios answer' }));
      expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual(['1FailingSome call fails', '0SlowOver their limit', '1Answer wellEverything in time', '2Not checkedReady to check', '1Not checkableNo finished script']);
      fireEvent.click(tiles.getByRole('button', { name: /Failing/ }));
      expect(titles()).toEqual(['Open a part']);
      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
      expect(titles()).toHaveLength(5);
    });

    it('checks every scenario in the list that can be checked, or one from its row', async () => {
      const asked = showChecks(perf);
      fireEvent.click(screen.getByRole('button', { name: /^Check all 3/ }));
      await waitFor(() => expect(asked).toHaveLength(1));
      expect(asked[0]).toMatchObject({ method: 'POST', path: '/api/scenario-checks' });
      expect([...(asked[0]!.body as { ids: string[] }).ids].sort()).toEqual(['broken', 'good', 'new']);
      fireEvent.click(screen.getByRole('button', { name: 'Check: Open a part' }));
      await waitFor(() => expect(asked).toHaveLength(2));
      expect(asked[1]!.body).toEqual({ ids: ['broken'], site: 'test' });
      // One that writes opens, so that it is confirmed there.
      fireEvent.click(screen.getByRole('button', { name: 'Check: Create a part' }));
      expect(screen.getByRole('button', { name: 'Check once with 1 user' })).toBeTruthy();
      expect(asked).toHaveLength(2);
    });

    it('a scenario that cannot be checked says why when it is opened', () => {
      showChecks(perf);
      fireEvent.click(screen.getByText('Close a part order'));
      expect(screen.getByText(/^This flow creates or changes data\. When its script is finished and the team agrees to run it/)).toBeTruthy();
    });

    it('a scenario that writes is checked from inside, once it is confirmed, and says so to the server', async () => {
      const asked = showChecks(perf);
      fireEvent.click(screen.getByRole('button', { name: 'Check: Create a part' }));
      fireEvent.click(screen.getByRole('button', { name: 'Check once with 1 user' }));
      expect(asked).toHaveLength(0);
      fireEvent.click(screen.getByRole('button', { name: 'Run it once' }));
      await waitFor(() => expect(asked).toHaveLength(1));
      expect(asked[0]).toMatchObject({ method: 'POST', path: '/api/scenario-checks', body: { ids: ['writes'], writes: true } });
    });

    it('checks on the site chosen, Test or Stage, and keeps the round\'s site while it runs (v1.44.0)', async () => {
      const asked = showChecks(perf);
      const sites = within(screen.getByRole('group', { name: 'Site for the checks' }));
      expect(sites.getByRole('button', { name: 'Test' }).getAttribute('aria-pressed')).toBe('true');
      fireEvent.click(sites.getByRole('button', { name: 'Stage' }));
      fireEvent.click(screen.getByRole('button', { name: 'Check: Open a part' }));
      await waitFor(() => expect(asked).toHaveLength(1));
      expect(asked[0]!.body).toEqual({ ids: ['broken'], site: 'stage' });
      cleanup();
      // The choice stays on this Mac; a round in progress shows its own site and cannot be switched.
      showChecks({ ...perf, running: { scenarioId: 'good', startedAt: Date.now(), site: 'test' }, round: { startedAt: Date.now(), ids: ['good'], site: 'test' } });
      const busy = within(screen.getByRole('group', { name: 'Site for the checks' }));
      expect(busy.getByRole('button', { name: 'Test' }).getAttribute('aria-pressed')).toBe('true');
      expect(busy.getByRole('button', { name: 'Stage' }).hasAttribute('disabled')).toBe(true);
      expect(screen.getByText(/^on Test · /)).toBeTruthy();
    });

    it('shows how far the round is and stops all of it, or takes one out of the line', async () => {
      const asked = showChecks({ ...perf, running: { scenarioId: 'broken', startedAt: Date.now() }, waiting: ['new'], round: { startedAt: Date.now(), ids: ['good', 'broken', 'new'] } });
      expect(screen.getByText('Checking 2 of 3: Open a part')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Take out of the line: Search parts' }));
      fireEvent.click(screen.getByRole('button', { name: 'Stop all' }));
      await waitFor(() => expect(asked.map((a) => `${a.method} ${a.path}`)).toEqual(['DELETE /api/scenario-checks/new', 'DELETE /api/scenario-checks']));
    });
  });
});
