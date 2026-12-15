// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ScenariosView } from '../src/client/components/ScenariosView';
import { LangProvider } from '../src/client/i18n';
import type { ScenarioInput, ScenariosState } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.30.0, UI): the Scenarios view shows the coverage map (modules without scenarios
 * included), filters the list by a module, opens a scenario to its steps and API calls, records the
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
  afterEach(cleanup);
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
});
