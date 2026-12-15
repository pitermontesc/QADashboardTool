// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Automations } from '../src/client/components/Automations';
import { LangProvider } from '../src/client/i18n';
import type { Automation } from '../src/shared/types';

/**
 * Contract (USER-GUIDE "Automated QA runs"): the section lists every run worked on today (in progress, or
 * started or finished today) and how many there are. With fewer than 6 it goes on with the latest of earlier days.
 */
const NOW = new Date(2026, 11, 15, 19, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const run = (target: string, startedAt: number, finishedAt: number | null): Automation => ({
  id: target, kind: 'orchestrator', target, title: target, env: 'QA', startedAt, finishedAt, verdict: finishedAt ? 'PASSED' : null, summary: '', link: '', details: null,
  runId: null, pid: null, logFile: '', lang: 'en', translations: {}, dryRun: false, fullCoverage: false, site: 'qa', ticketType: '', queued: null,
});
const show = (automations: Automation[]) => {
  render(<LangProvider value="en"><Automations automations={automations} runs={[]} onDismiss={() => {}} onOpen={() => {}} /></LangProvider>);
  return within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.querySelector('b')!.textContent);
};
const names = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${i + 1}`);

describe('Automated QA runs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('lists every run of today, also one launched yesterday that ended today, and no older ones', () => {
    const today = names('T', 10).map((key, i) => run(key, at(15, 18 - i), i === 0 ? null : at(15, 19 - i)));
    const overnight = run('NIGHT', at(14, 23), at(15, 1));
    const yesterday = run('OLD', at(14, 20), at(14, 21));
    expect(show([...today, overnight, yesterday])).toEqual([...names('T', 10), 'NIGHT']);
    expect(screen.getByText('11 today')).toBeTruthy();
  });

  it('with few runs today, goes on with the latest ones up to 6', () => {
    const older = names('OLD', 8).map((key, i) => run(key, at(14, 18 - i), at(14, 19 - i)));
    expect(show([run('T-1', at(15, 9), at(15, 10)), ...older])).toEqual(['T-1', ...names('OLD', 5)]);
    expect(screen.getByText('1 today')).toBeTruthy();
  });

  it('keeps one left without a result on an earlier day in sight', () => {
    const today = names('T', 7).map((key, i) => run(key, at(15, 18 - i), at(15, 19 - i)));
    expect(show([...today, run('STUCK', at(12, 9), null)])).toContain('STUCK');
    expect(screen.getByText('7 today')).toBeTruthy();
  });
});
