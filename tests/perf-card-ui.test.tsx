// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerfCard } from '../src/client/components/PerfCard';
import { ScenariosView } from '../src/client/components/ScenariosView';
import { LangProvider } from '../src/client/i18n';
import type { PerfStatus } from '../src/shared/perf';
import type { Lang, PerfCall, PerfState, Scenario } from '../src/shared/types';

/**
 * Contract (v1.36.0, dashboard): the Performance card counts the scenarios by how they answer, lists the ones
 * that need a look, checks them all and leads to Scenarios. It is not there until some scenario can be checked.
 */
const item = (id: string, extra: Partial<Scenario> = {}): Scenario => ({
  id, createdAt: 0, updatedAt: 0, lang: 'en', translations: {}, module: 'Parts', title: `Flow ${id}`, priority: 'critical', kind: 'read', goal: '', preconditions: '',
  steps: [], requests: [], testData: '', load: '', sla: '', coverage: 'scripted', script: `performance/x/${id}.jmx`, notes: '', ...extra,
});
const check = (plan: string, extra: Partial<PerfCall> = {}) => {
  const call: PerfCall = { name: 'GET /api/x', times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra };
  return { plan, startedAt: 1, finishedAt: 2, ok: !call.failed, calls: [call] };
};
const items = [item('good'), item('slow'), item('broken'), item('new'), item('writes', { kind: 'write' })];
const perf: PerfState = { running: null, waiting: [], round: null, problems: {}, checks: { good: check('good'), slow: check('slow', { maxMs: 4100 }), broken: check('broken', { failed: 8 }) } };

function show(state: PerfState | undefined, list = items, lang: Lang = 'en') {
  const onCheck = vi.fn<(ids: string[]) => void>();
  const onOpen = vi.fn<(focus: { id?: string; result?: PerfStatus }) => void>();
  const { container } = render(<LangProvider value={lang}><PerfCard items={list} perf={state} onCheck={onCheck} onOpen={onOpen} /></LangProvider>);
  return { container, onCheck, onOpen };
}

describe('Performance on the dashboard', () => {
  afterEach(cleanup);

  it('counts the scenarios and opens Scenarios on a result or on one that needs a look', () => {
    const { onOpen } = show(perf);
    expect(screen.getByText(/4 of 5 scenarios are checked with 1 user/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1 slow' }));
    expect(onOpen).toHaveBeenLastCalledWith({ result: 'slow' });
    expect(screen.getAllByRole('button', { name: /^Flow/ }).map((b) => b.querySelector('b')?.textContent)).toEqual(['Flow broken', 'Flow slow']);
    expect(screen.getByRole('button', { name: /Flow slow/ }).textContent).toContain('4.1 s of 2 s');
    fireEvent.click(screen.getByRole('button', { name: /Flow broken/ }));
    expect(onOpen).toHaveBeenLastCalledWith({ id: 'broken' });
  });

  it('checks them all, and while they run says how far it is instead', () => {
    const { onCheck } = show(perf);
    fireEvent.click(screen.getByRole('button', { name: /^Check all 4/ }));
    expect(onCheck).toHaveBeenCalledWith(['good', 'slow', 'broken', 'new']);
    cleanup();
    show({ ...perf, running: { scenarioId: 'slow', startedAt: Date.now() }, waiting: ['new'], round: { startedAt: 1, ids: ['good', 'slow', 'new'] } });
    expect(screen.getByRole('button', { name: /^Checking 2 of 3/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Check all/ })).toBeNull();
  });

  it('says when all is well and when nothing was checked, in the app language', () => {
    show({ ...perf, checks: { good: perf.checks.good! } }, [items[0]!]);
    expect(screen.getByText('Every scenario checked answers in time.')).toBeTruthy();
    cleanup();
    show({ ...perf, checks: {} }, items, 'es');
    expect(screen.getByText('Todavía no se ha comprobado ningún escenario.')).toBeTruthy();
  });

  it('is not there when no scenario can be checked', () => {
    expect(show(perf, [items[4]!]).container.innerHTML).toBe('');
    expect(show(perf, []).container.innerHTML).toBe('');
    expect(show(undefined).container.innerHTML).toBe('');
  });

  it('Scenarios opens filtered by the result clicked', () => {
    render(<LangProvider value="en"><ScenariosView scenarios={{ modules: [], reviews: [], items }} translating={0} perf={perf} focusResult="slow" onChange={() => undefined} onNotice={() => undefined} onError={() => undefined} /></LangProvider>);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Flow slow')).toBeTruthy();
  });
});
