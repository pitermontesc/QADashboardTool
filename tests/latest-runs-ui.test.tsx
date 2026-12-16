// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LatestRuns } from '../src/client/components/LatestRuns';
import { LangProvider } from '../src/client/i18n';
import { defaultSettings } from '../src/shared/defaults';
import type { TestRun } from '../src/shared/types';

/** Contract (USER-GUIDE "Latest runs"): all the runs, newest first, 8 per page, with Older and Newer above and below the list. */
const settings = defaultSettings();
const runs = (n: number): TestRun[] => Array.from({ length: n }, (_, i) => ({
  id: `r${i + 1}`, createdAt: i, date: `2026-11-${String(i + 1).padStart(2, '0')}`, typeId: settings.types[0]!.id, title: `Run ${i + 1}`, ticket: '', env: 'QA', result: 'passed',
  passed: null, failed: null, blocked: null, bugs: null, minutes: null, notes: '', testMode: false,
}));
const ui = (n: number) => <LangProvider value="en"><LatestRuns runs={runs(n)} settings={settings} /></LangProvider>;
const titles = () => screen.getAllByRole('row').slice(1).map((tr) => tr.querySelectorAll('td')[2]!.textContent);
const above = () => within(screen.getByRole('group', { name: 'Pages of runs' }));
const below = () => within(screen.getByRole('group', { name: 'Pages of runs, at the end' }));
const button = (name: RegExp) => above().getByRole<HTMLButtonElement>('button', { name });

describe('Latest runs', () => {
  afterEach(cleanup);

  it('reaches the oldest run and comes back', () => {
    render(ui(18));
    expect(titles()).toEqual([18, 17, 16, 15, 14, 13, 12, 11].map((i) => `Run ${i}`));
    expect(above().getByText('1–8 of 18')).toBeTruthy();
    expect(button(/Newer/).disabled).toBe(true);
    fireEvent.click(button(/Older/));
    fireEvent.click(button(/Older/));
    expect(titles()).toEqual(['Run 2', 'Run 1']);
    expect(above().getByText('17–18 of 18')).toBeTruthy();
    expect(button(/Older/).disabled).toBe(true);
    fireEvent.click(button(/Newer/));
    expect(above().getByText('9–16 of 18')).toBeTruthy();
  });

  it('changes page from the end of the list and shows the new page from its start', () => {
    const scroll = vi.fn<() => void>();
    Element.prototype.scrollIntoView = scroll;
    render(ui(18));
    fireEvent.click(below().getByRole('button', { name: /Older/ }));
    expect(titles()).toEqual([10, 9, 8, 7, 6, 5, 4, 3].map((i) => `Run ${i}`));
    expect(above().getByText('9–16 of 18')).toBeTruthy();
    expect(below().getByText('9–16 of 18')).toBeTruthy();
    expect(scroll).toHaveBeenCalledTimes(1);
    // The ones above are already at the start: nothing moves.
    fireEvent.click(button(/Newer/));
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it('has no buttons when everything fits on one page', () => {
    render(ui(8));
    expect(titles()).toHaveLength(8);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('goes back to the last page when its runs are deleted', () => {
    const { rerender } = render(ui(17));
    fireEvent.click(button(/Older/));
    fireEvent.click(button(/Older/));
    rerender(ui(16));
    expect(above().getByText('9–16 of 16')).toBeTruthy();
    expect(titles()).toContain('Run 1');
  });
});
