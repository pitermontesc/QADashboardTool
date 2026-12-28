// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerfLiveDialog } from '../src/client/components/PerfLiveDialog';
import { LangProvider } from '../src/client/i18n';
import type { PerfLive, PerfState, Scenario } from '../src/shared/types';

/**
 * Contract (v1.45.0, USER-GUIDE "Live checks"): the window lists the round's scenarios one by one, in the order
 * they run, each with its state; the one running shows its lines with the time, failing calls marked.
 */
const scenario = (id: string, title: string): Scenario => ({
  id, module: 'Parts', title, priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [], testData: '', load: '', sla: '',
  coverage: 'scripted', script: `performance/parts/${id}.jmx`, notes: '', createdAt: 0, updatedAt: 0, lang: 'en', translations: {},
} as unknown as Scenario);
const live: PerfLive = {
  roundStartedAt: 1,
  scenarios: [{ scenarioId: 'a', startedAt: 10, finishedAt: null, dropped: 0, lines: [
    { at: 11, text: 'part-list ...' },
    { at: 12, text: '  ok   200    312 ms  GET /api/parts/' },
    { at: 13, text: '  FAIL 500     40 ms  GET /api/parts/{id}' },
  ] }],
};
const perf: PerfState = { running: { scenarioId: 'a', startedAt: 10, site: 'stage' }, waiting: ['b'], round: { startedAt: 1, ids: ['a', 'b'], site: 'stage' }, problems: {}, checks: {} };

describe('Live checks window', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(live), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows each scenario of the round in order, and the lines of the one running', async () => {
    render(<LangProvider value="en"><PerfLiveDialog items={[scenario('b', 'Search a part'), scenario('a', 'Open the part list')]} perf={perf} onClose={() => {}} /></LangProvider>);
    expect(screen.getByText(/on Stage/)).toBeTruthy();
    // The lines arrive with the first read of the server.
    await vi.waitFor(() => expect(document.querySelectorAll('.live-lines li')).toHaveLength(3));
    const groups = [...document.querySelectorAll<HTMLElement>('.live-group')];
    expect(groups.map((g) => g.querySelector('.live-title')!.textContent)).toEqual(['Open the part list', 'Search a part']);
    expect(within(groups[0]!).getByText('Checking')).toBeTruthy();
    expect(within(groups[1]!).getByText('Waiting its turn')).toBeTruthy();
    const lines = [...groups[0]!.querySelectorAll('.live-lines li')];
    expect(lines.map((l) => [l.className, l.querySelector('span')!.textContent])).toEqual([
      ['step', 'part-list ...'],
      ['call-ok', 'ok   200    312 ms  GET /api/parts/'],
      ['call-fail', 'FAIL 500     40 ms  GET /api/parts/{id}'],
    ]);
  });
});
