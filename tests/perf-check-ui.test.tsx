// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerfCheckPanel } from '../src/client/components/PerfCheckPanel';
import { LangProvider } from '../src/client/i18n';
import type { Lang, PerfCall, PerfState, Scenario } from '../src/shared/types';

/**
 * Contract (v1.36.0, UI; v1.39.0: one that writes too, confirmed each time): only a scenario with its finished
 * script in `performance/` offers the 1-user check.
 * The result says first whether the calls answer, then shows the failing ones, then the slowest, and marks
 * those over the limit of the scenario's SLA (2 s if it names none) and the ones much slower than the baseline; a result of another
 * script is not shown; a check that could not run says how to fix it, in the app's language.
 */
const scenario = (extra: Partial<Scenario> = {}): Scenario => ({
  id: 's1', createdAt: 0, updatedAt: 0, lang: 'en', translations: {}, module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '',
  steps: [], requests: [], testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', ...extra,
});
const call = (name: string, extra: Partial<PerfCall> = {}): PerfCall => ({ name, times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });
const idle: PerfState = { running: null, waiting: [], round: null, problems: {}, checks: {} };
const withCalls = (calls: PerfCall[], plan = 'part-list'): PerfState => ({ ...idle, checks: { s1: { plan, startedAt: 1, finishedAt: 2, ok: calls.every((c) => !c.failed), calls } } });

function show(perf: PerfState, s = scenario(), lang: Lang = 'en') {
  const onCheck = vi.fn<() => void>();
  const onStop = vi.fn<() => Promise<void>>(async () => undefined);
  const { container } = render(<LangProvider value={lang}><PerfCheckPanel scenario={s} perf={perf} onCheck={onCheck} onStop={onStop} /></LangProvider>);
  return { container, onCheck, onStop };
}
const rows = () => within(screen.getAllByRole('rowgroup')[1]!).getAllByRole('row').map((r) => r.textContent ?? '');

const names = () => within(screen.getAllByRole('rowgroup')[1]!).getAllByRole('row').map((r) => r.querySelector('code')?.textContent);

describe('1-user check (UI)', () => {
  afterEach(cleanup);

  it('is offered only for a scenario with its finished script', () => {
    const { onCheck } = show(idle);
    fireEvent.click(screen.getByRole('button', { name: 'Check with 1 user' }));
    expect(onCheck).toHaveBeenCalledOnce();
    cleanup();
    for (const extra of [{ coverage: 'in-progress' as const }, { script: '' }]) {
      expect(show(idle, scenario(extra)).container.innerHTML).toBe('');
      cleanup();
    }
  });

  it('a scenario that writes runs only after confirming it, each time', () => {
    const { onCheck } = show(idle, scenario({ kind: 'write', testData: 'Test asset 000TEST' }));
    expect(screen.getByText(/It writes on the test environment: you confirm each time/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check once with 1 user' }));
    expect(onCheck).not.toHaveBeenCalled();
    const ask = screen.getByRole('alertdialog', { name: 'This check writes on the test environment' });
    expect(ask.textContent).toContain('Test asset 000TEST');
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check once with 1 user' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run it once' }));
    expect(onCheck).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    cleanup();
    show(idle, scenario({ kind: 'write' }), 'es');
    fireEvent.click(screen.getByRole('button', { name: 'Comprobar una vez con 1 usuario' }));
    expect(screen.getByRole('alertdialog', { name: 'Esta comprobación escribe en el ambiente de prueba' })).toBeTruthy();
  });

  it('shows failing calls first, then the slowest, and marks the slow ones', () => {
    show(withCalls([call('GET /quick'), call('GET /slow', { medianMs: 744, maxMs: 2134 }), call('GET /broken', { failed: 8, medianMs: 90, why: '500 Server Error' })]));
    expect(names()).toEqual(['GET /broken', 'GET /slow', 'GET /quick']);
    expect(screen.getByText('1 of 3 calls fails')).toBeTruthy();
    expect(rows()[0]).toContain('Failed 8 of 8 times. 500 Server Error');
    expect(rows()[1]).toContain('Slow');
    expect(rows()[2]).not.toContain('Slow');
  });

  it('shows the 6 most relevant calls and the rest on request', () => {
    show(withCalls(Array.from({ length: 23 }, (_, i) => call(`GET /${i}`))));
    expect(screen.getByText('All 23 calls answer')).toBeTruthy();
    expect(rows()).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 23 calls' }));
    expect(rows()).toHaveLength(23);
  });

  it('does not show the result of another script', () => {
    show(withCalls([call('GET /old')], 'old-plan'));
    expect(screen.queryByText('GET /old')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check with 1 user' })).toBeTruthy();
  });

  it('takes the limit from the SLA of the scenario, and tells a real change from noise', () => {
    const perf = withCalls([call('GET /report', { medianMs: 3000, maxMs: 4200, referenceMs: 1000 }), call('GET /same', { medianMs: 170 }), call('GET /new', { referenceMs: null })]);
    show(perf, scenario({ sla: 'Proposal: p95 < 5 s per report, 0 % errors' }));
    expect(screen.getByText('all in under 5 s')).toBeTruthy();
    expect(rows()[0]).toContain('200% slower');
    expect(rows()[0]).not.toContain('Slow');
    expect(rows()[1]).toContain('Similar');
    cleanup();
    show(perf);
    expect(screen.getByText('1 went over 2 s')).toBeTruthy();
  });

  it('can be stopped while it runs and taken out of the line while it waits; another one running does not block it', async () => {
    const { onStop } = show({ ...idle, running: { scenarioId: 's1', startedAt: Date.now() } });
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();
    expect(await screen.findByText('Stopping…')).toBeTruthy();
    cleanup();
    const other = { ...idle, running: { scenarioId: 'other', startedAt: Date.now() } };
    const waiting = show({ ...other, waiting: ['s1'] });
    fireEvent.click(screen.getByRole('button', { name: 'Take out of the line' }));
    expect(waiting.onStop).toHaveBeenCalledOnce();
    cleanup();
    const { onCheck } = show(other);
    fireEvent.click(screen.getByRole('button', { name: 'Check with 1 user' }));
    expect(onCheck).toHaveBeenCalledOnce();
  });

  it('says why it could not run, in the language of the app', () => {
    show({ ...idle, problems: { s1: 'no-users' } }, scenario(), 'es');
    expect(screen.getByRole('alert').textContent).toContain('Falta el usuario de prueba');
    cleanup();
    show({ ...idle, problems: { other: 'no-users' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
