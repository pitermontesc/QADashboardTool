// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Automations } from '../src/client/components/Automations';
import { LangProvider } from '../src/client/i18n';
import type { Automation } from '../src/shared/types';

/**
 * Contract (USER-GUIDE "Automated QA runs"): the section lists every run worked on in the last 10 days (today
 * and the 9 days before: in progress, or started or finished in them) and says how many are from today. With
 * fewer than 6 it goes on with the latest of earlier days.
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

  it('lists every run of the last 10 days, also one launched the day before that ended in them, and no older ones', () => {
    const today = names('T', 10).map((key, i) => run(key, at(15, 18 - i), i === 0 ? null : at(15, 19 - i)));
    const lastWeek = names('W', 3).map((key, i) => run(key, at(10 - i, 12), at(10 - i, 13)));
    const tenthDay = run('D6', at(6, 9), at(6, 10));
    const overnight = run('NIGHT', at(5, 23), at(6, 1));
    const older = run('OLD', at(5, 20), at(5, 21));
    expect(show([...today, ...lastWeek, tenthDay, overnight, older])).toEqual([...names('T', 10), ...names('W', 3), 'D6', 'NIGHT']);
    expect(screen.getByText('10 today')).toBeTruthy();
  });

  it('with few runs in the last 10 days, goes on with the latest ones up to 6', () => {
    const older = names('OLD', 8).map((key, i) => run(key, at(4, 18 - i), at(4, 19 - i)));
    expect(show([run('T-1', at(15, 9), at(15, 10)), ...older])).toEqual(['T-1', ...names('OLD', 5)]);
    expect(screen.getByText('1 today')).toBeTruthy();
  });

  it('keeps one left without a result before the last 10 days in sight', () => {
    const today = names('T', 7).map((key, i) => run(key, at(15, 18 - i), at(15, 19 - i)));
    expect(show([...today, run('STUCK', at(2, 9), null)])).toContain('STUCK');
    expect(screen.getByText('7 today')).toBeTruthy();
  });
});
