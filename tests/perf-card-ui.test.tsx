// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerfCard, PerfMajor } from '../src/client/components/PerfCard';
import { ScenariosView } from '../src/client/components/ScenariosView';
import { LangProvider } from '../src/client/i18n';
import type { PerfStatus } from '../src/shared/perf';
import type { Lang, PerfCall, PerfState, Scenario, TestRun } from '../src/shared/types';

/**
 * Contract (v1.36.0, dashboard; v1.39.0: a scenario that writes counts, but Check all leaves it out; v1.44.1: the card says so, and the button no longer says all): the Performance card counts the scenarios by how they answer, lists the ones
 * that need a look, checks them all and leads to Scenarios. It is not there until some scenario can be checked.
 * When the Performance suite is highlighted, its card says how the checks went and has the button instead.
 */
const item = (id: string, extra: Partial<Scenario> = {}): Scenario => ({
  id, createdAt: 0, updatedAt: 0, lang: 'en', translations: {}, module: 'Parts', title: `Flow ${id}`, priority: 'critical', kind: 'read', goal: '', preconditions: '',
  steps: [], requests: [], testData: '', load: '', sla: '', coverage: 'scripted', script: `performance/x/${id}.jmx`, notes: '', ...extra,
});
const check = (plan: string, extra: Partial<PerfCall> = {}) => {
  const call: PerfCall = { name: 'GET /api/x', times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra };
  return { plan, startedAt: 1, finishedAt: 2, ok: !call.failed, calls: [call] };
};
/** `draft` writes and its script is not finished: it cannot be checked. */
const items = [item('good'), item('slow'), item('broken'), item('new'), item('draft', { kind: 'write', coverage: 'in-progress' })];
const perf: PerfState = { running: null, waiting: [], round: null, problems: {}, checks: { good: check('good'), slow: check('slow', { maxMs: 4100 }), broken: check('broken', { failed: 8 }) } };

function show(state: PerfState | undefined, list = items, lang: Lang = 'en') {
  const onCheck = vi.fn<(ids: string[]) => void>();
  const onOpen = vi.fn<(focus: { id?: string; result?: PerfStatus }) => void>();
  const { container } = render(<LangProvider value={lang}><PerfCard items={list} perf={state} onCheck={onCheck} onOpen={onOpen} /></LangProvider>);
  return { container, onCheck, onOpen };
}

function showMajor(state: PerfState, last?: TestRun, list = items, lang: Lang = 'en') {
  const onCheck = vi.fn<(ids: string[]) => void>();
  const onOpen = vi.fn<(focus: { id?: string; result?: PerfStatus }) => void>();
  const type = { id: 't9', name: 'Performance', major: true, color: '#6d28d9' };
  const { container } = render(<LangProvider value={lang}><PerfMajor type={type} last={last} items={list} perf={state} onCheck={onCheck} onOpen={onOpen} /></LangProvider>);
  return { container, onCheck, onOpen };
}

describe('Performance among the highlighted suites', () => {
  afterEach(cleanup);

  it('says how the checks went, how many there are, and checks them all', () => {
    const { container, onCheck, onOpen } = showMajor(perf);
    expect(container.textContent).toContain('3 of 4 scenarios checked');
    fireEvent.click(screen.getByRole('button', { name: 'Failing' }));
    expect(onOpen).toHaveBeenLastCalledWith({ result: 'fail' });
    fireEvent.click(screen.getByRole('button', { name: /^Check all 4/ }));
    expect(onCheck).toHaveBeenCalledWith(['good', 'slow', 'broken', 'new']);
    expect(container.textContent).not.toContain('Last logged run');
  });

  it('gives no verdict before the first check, in the app language', () => {
    const { container } = showMajor({ ...perf, checks: {} }, undefined, items, 'es');
    expect(container.textContent).toContain('0 de 4 escenarios comprobados');
    expect(container.querySelector('.status-pill')).toBeNull();
  });

  it('while the checks run, it says how far they are', () => {
    showMajor({ ...perf, running: { scenarioId: 'slow', startedAt: Date.now() }, waiting: ['new'], round: { startedAt: 1, ids: ['good', 'slow', 'new'] } });
    expect(screen.getByRole('button', { name: 'In progress' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Checking 2 of 3/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Check all/ })).toBeNull();
  });

  it('keeps a logged run apart from the checks', () => {
    const run: TestRun = {
      id: 'r', createdAt: 0, typeId: 't9', title: 'Load test with 25 users', date: '2026-12-10', ticket: '', env: 'QA', result: 'failed',
      passed: null, failed: null, blocked: null, bugs: null, minutes: null, notes: '', testMode: false,
    };
    const { container } = showMajor({ ...perf, checks: { good: perf.checks.good! } }, run);
    expect(screen.getByRole('button', { name: 'Answers well' })).toBeTruthy();
    expect(container.textContent).toContain('Last logged run: Load test with 25 users Failed');
  });

  it('counts the ones that write among the checked, says they are left out, and the button no longer says all', () => {
    const writes = { w1: check('w1'), w2: check('w2') };
    const { container, onCheck } = showMajor({ ...perf, checks: { ...perf.checks, ...writes } }, undefined, [...items, item('w1', { kind: 'write' }), item('w2', { kind: 'write' })]);
    expect(container.textContent).toContain('5 of 6 scenarios checked');
    expect(container.textContent).toContain('2 write data: check them one by one, in Scenarios');
    fireEvent.click(screen.getByRole('button', { name: /^Check 4 / }));
    expect(onCheck).toHaveBeenCalledWith(['good', 'slow', 'broken', 'new']);
  });

  it('then the card below has no second button', () => {
    render(<LangProvider value="en"><PerfCard items={items} perf={perf} onCheck={() => undefined} onOpen={() => undefined} canCheck={false} /></LangProvider>);
    expect(screen.queryByRole('button', { name: /^Check all/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'See scenarios' })).toBeTruthy();
  });
});

describe('Performance on the dashboard', () => {
  afterEach(cleanup);

  it('counts the scenarios and opens Scenarios on a result or on one that needs a look', () => {
    const { onOpen } = show(perf);
    expect(screen.getByText(/4 of 5 scenarios can be checked with 1 user/)).toBeTruthy();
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

  it('counts a scenario that writes as one to check, but Check all leaves it out: it is confirmed one by one', () => {
    const { onCheck } = show(perf, [...items, item('writes', { kind: 'write' })]);
    expect(screen.getByText(/5 of 6 scenarios can be checked with 1 user/)).toBeTruthy();
    expect(screen.getByText('1 writes data: check it by itself, in Scenarios')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Check all/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Check 4 / }));
    expect(onCheck).toHaveBeenCalledWith(['good', 'slow', 'broken', 'new']);
    cleanup();
    show(perf, [...items, item('w1', { kind: 'write' }), item('w2', { kind: 'write' })], 'es');
    expect(screen.getByText('2 escriben datos: se comprueban uno por uno, en Escenarios')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Comprobar 4 / })).toBeTruthy();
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
