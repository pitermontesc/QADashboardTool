// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CallChangesPanel } from '../src/client/components/CallChangesPanel';
import { LangProvider } from '../src/client/i18n';
import type { CallSiteOutcome } from '../src/server/callCheck';
import type { Lang, PerfSite, PerfState, Scenario, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.46.0, UI): the Scenarios view says whether every call of the scenarios is still in the app of Test
 * and Stage, and which version each runs. For each call that is not, it says where it is missing and what that
 * means, and the words that left the code; the QA picks what replaces it (a suggestion, another path) or removes
 * it, sees what will change, and only then confirms. Or keeps it as is. All in the app's language.
 */
const oldCall = '/api/warranty-claims/work-order/{workOrderId}/auto-creation-count';
const newCall = '/api/warranty-claims/work-order/{workOrderId}/close-preview';
const input: ScenarioInput = {
  module: 'Work Orders', title: 'Close a work order', priority: 'critical', kind: 'write', goal: '', preconditions: '', steps: [],
  requests: [{ method: 'GET', path: oldCall, notes: '', baselineMs: 150, sizeKb: 2, captured: true }],
  testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/work-orders/wo-close.jmx', notes: '', lang: 'en',
};

let srv: Awaited<ReturnType<typeof startServer>>;
let answers: Record<PerfSite, CallSiteOutcome>;
beforeAll(async () => {
  srv = await startServer({
    firstCallCheckMs: 1_000_000_000,
    callCheck: {
      check: async (site) => answers[site],
      apply: async () => ({ rebuilt: [], byHand: ['wo-close.json'], notInFiles: 0, errors: [] }),
    },
  });
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await srv.close();
});

let scenario: Scenario;
beforeEach(async () => {
  for (const s of (await srv.call('GET', '/api/state')).body.scenarios.items) await srv.call('DELETE', `/api/scenarios/${s.id}`);
  await srv.call('DELETE', '/api/scenario-calls/kept');
  scenario = (await srv.call('POST', '/api/scenarios', input)).body;
  answers = {
    test: { bundle: 'main-NEW1.js', same: false, missing: [{ scenarioId: scenario.id, method: 'GET', path: oldCall, words: ['auto-creation-count'], suggestions: [newCall] }] },
    stage: { bundle: 'main-OLD1.js', same: false, missing: [] },
  };
  await srv.call('POST', '/api/scenario-calls/check', {});
  await vi.waitFor(async () => {
    if ((await srv.call('GET', '/api/state')).body.perf.calls.running) throw new Error('still checking');
  });
});
afterEach(cleanup);

async function show(lang: Lang = 'en') {
  const perf: PerfState = (await srv.call('GET', '/api/state')).body.perf;
  const onNotice = vi.fn<(m: string) => void>();
  const onError = vi.fn<(m: string) => void>();
  const onScenario = vi.fn<(s: Scenario) => void>();
  function Harness() {
    const [state, setState] = useState(perf);
    const [items, setItems] = useState([scenario]);
    return (
      <CallChangesPanel
        calls={state.calls!}
        items={items}
        onPerf={setState}
        onScenario={(next) => {
          onScenario(next);
          setItems([next]);
        }}
        onNotice={onNotice}
        onError={onError}
      />
    );
  }
  render(<LangProvider value={lang}><Harness /></LangProvider>);
  return { onNotice, onError, onScenario };
}

describe('calls no longer in the app (UI)', () => {
  it('says which call, where it is missing, what that means and which words left the code', async () => {
    await show();
    expect(screen.getByRole('status').textContent).toBe('1 call is no longer in the app');
    expect(screen.getByText(/Test: main-NEW1\.js/)).toBeTruthy();
    expect(screen.getByText(`GET ${oldCall}`)).toBeTruthy();
    expect(screen.getByText('No longer on Test (Stage still makes it)')).toBeTruthy();
    expect(screen.getByText(/Not in the code: auto-creation-count/)).toBeTruthy();
  });

  it('changes nothing until the QA sees what changes and confirms it', async () => {
    const { onScenario, onNotice } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    // The suggestion is picked, and what will change is said before confirming.
    expect((screen.getByRole('radio', { name: `GET ${newCall}` }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/The scenario "Close a work order" changes:/).textContent).toContain(`GET ${newCall}`);
    expect(onScenario).not.toHaveBeenCalled();
    expect((await srv.call('GET', '/api/state')).body.scenarios.items[0].requests[0].path).toBe(oldCall);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm the change' }));
    await waitFor(() => expect(onScenario).toHaveBeenCalledOnce());
    expect(onScenario.mock.calls[0]![0].requests[0]).toMatchObject({ path: newCall, baselineMs: null });
    expect(onNotice).toHaveBeenCalledWith('Scenario "Close a work order" changed · Change the plan of wo-close.json by hand: it is written by hand');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Every call of the scenarios is still in the app.'));
  });

  it('takes another path only when it is an API path, or removes the call', async () => {
    const { onScenario } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    const confirm = screen.getByRole('button', { name: 'Confirm the change' }) as HTMLButtonElement;
    fireEvent.change(screen.getByRole('textbox', { name: 'Another path' }), { target: { value: 'https://example.com/x' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Remove the call from the scenario' }));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(onScenario).toHaveBeenCalledOnce());
    expect(onScenario.mock.calls[0]![0].requests).toEqual([]);
  });

  it('keeps a call as it is, and shows the kept ones again', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Keep as is' }));
    await waitFor(() => expect(screen.getByText(/1 call kept as is/)).toBeTruthy());
    expect(screen.queryByText(`GET ${oldCall}`)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show them again' }));
    await waitFor(() => expect(screen.getByText(`GET ${oldCall}`)).toBeTruthy());
  });

  it("speaks the app's language", async () => {
    await show('es');
    expect(screen.getByRole('status').textContent).toBe('1 llamada ya no está en la app');
    expect(screen.getByText('Ya no está en Test (Stage aún la hace)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cambiar…' })).toBeTruthy();
  });
});
