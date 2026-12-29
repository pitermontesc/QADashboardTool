// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnswerChangesPanel } from '../src/client/components/AnswerChangesPanel';
import { LangProvider } from '../src/client/i18n';
import type { AnswersSeen } from '../src/server/answers';
import type { AnswerShape, Lang, PerfState, Scenario, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.47.0, UI): the Scenarios view lists the answers that no longer have the shape the QA accepted: the
 * scenario, the call, the site and when, the fields gone, with another type or new, and whether the script reads one
 * that is gone (then it says to change the script, and where). The QA accepts the new answer only after reading what
 * that means and confirming it. Nothing is shown when no answer changed. All in the app's language.
 */
const input: ScenarioInput = {
  module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
  testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', lang: 'en',
};
const before: AnswerShape = { $: 'object', '$.items': 'array', '$.items[]': 'object', '$.items[].id': 'number', '$.items[].partNumber': 'string', '$.total': 'number' };
const after: AnswerShape = { $: 'object', '$.items': 'array', '$.items[]': 'object', '$.items[].id': 'number', '$.items[].number': 'string', '$.total': 'string' };

let srv: Awaited<ReturnType<typeof startServer>>;
let next: AnswersSeen;
beforeAll(async () => {
  srv = await startServer({
    firstCallCheckMs: 1_000_000_000,
    callCheck: { check: async () => ({ problem: 'no-folder', message: '' }), apply: async () => ({ problem: 'no-folder', message: '' }) },
    perfCheck: () => ({
      done: Promise.resolve({ ok: true, calls: [{ name: 'GET /api/parts/', times: 2, failed: 0, medianMs: 100, maxMs: 120, referenceMs: null, kb: 1, why: '' }], answers: next }),
      stop: () => undefined,
    }),
  });
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await srv.close();
});

let scenario: Scenario;
const checked = async () => {
  const count = (await srv.call('GET', '/api/state')).body.perf.checks[scenario.id]?.finishedAt ?? 0;
  await srv.call('POST', '/api/scenario-checks', { ids: [scenario.id], site: 'test' });
  await vi.waitFor(async () => {
    const perf = (await srv.call('GET', '/api/state')).body.perf;
    if (perf.running || (perf.checks[scenario.id]?.finishedAt ?? 0) <= count) throw new Error('still checking');
  });
};
beforeEach(async () => {
  for (const s of (await srv.call('GET', '/api/state')).body.scenarios.items) await srv.call('DELETE', `/api/scenarios/${s.id}`);
  scenario = (await srv.call('POST', '/api/scenarios', input)).body;
});
afterEach(cleanup);

/** Checks twice: the first answer is the accepted one, the second has the shape `after`. */
async function changed(reads: string[]) {
  next = { 'GET /api/parts/': { shape: before, reads } };
  await checked();
  await new Promise((r) => setTimeout(r, 5));
  next = { 'GET /api/parts/': { shape: after, reads } };
  await checked();
}

async function show(lang: Lang = 'en') {
  const perf: PerfState = (await srv.call('GET', '/api/state')).body.perf;
  const onNotice = vi.fn<(m: string) => void>();
  const onError = vi.fn<(m: string) => void>();
  function Harness() {
    const [state, setState] = useState(perf);
    return <AnswerChangesPanel answers={state.answers ?? []} items={[scenario]} onPerf={setState} onNotice={onNotice} onError={onError} />;
  }
  render(
    <LangProvider value={lang}>
      <Harness />
    </LangProvider>,
  );
  return { onNotice, onError };
}

describe('answers that changed', () => {
  it('shows nothing when no answer changed', async () => {
    next = { 'GET /api/parts/': { shape: before, reads: [] } };
    await checked();
    await show();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says what changed and that the script reads a field that is gone, and accepts it only once confirmed', async () => {
    await changed(['partNumber']);
    const { onNotice, onError } = await show();
    expect(screen.getByRole('status').textContent).toBe('1 answer changed');
    expect(screen.getByText('Open the part list')).toBeTruthy();
    expect(screen.getByText('GET /api/parts/')).toBeTruthy();
    expect(screen.getByText(/^On Test, /)).toBeTruthy();
    expect(screen.getByText('The script reads items[].partNumber: change it in parts/part-list.jmx and check the scenario again.')).toBeTruthy();
    expect(screen.getByText('items[].partNumber')).toBeTruthy();
    expect(screen.getByText('total (number → string)')).toBeTruthy();
    expect(screen.getByText('items[].number')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Accept the new answer…' }));
    expect(screen.getByText('The next checks on Test will compare this call with the new answer.')).toBeTruthy();
    expect(screen.getByText(/^The script still reads items\[\]\.partNumber/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((await srv.call('GET', '/api/state')).body.perf.answers).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Accept the new answer…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(onNotice).toHaveBeenCalledWith('Answer accepted in "Open the part list"'));
    expect(onError).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
    expect((await srv.call('GET', '/api/state')).body.perf.answers).toEqual([]);
  });

  it('says when the script does not read the fields, in Spanish', async () => {
    await changed(['id']);
    await show('es');
    expect(screen.getByRole('status').textContent).toBe('1 respuesta cambió');
    expect(screen.getByText('El script no lee estos campos. Revisa si el cambio importa para el escenario.')).toBeTruthy();
    expect(screen.getByText(/^En Test, /)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aceptar la respuesta nueva…' })).toBeTruthy();
  });
});
