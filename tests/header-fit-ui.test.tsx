// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RunningIndicator } from '../src/client/components/RunningIndicator';
import { fitHeader, headerRef } from '../src/client/fitHeader';
import { LangProvider } from '../src/client/i18n';
import type { Automation } from '../src/shared/types';

/**
 * Contract (v1.34.1): what is running is never cut off in the header. The header gives up its parts in order,
 * only as many as it needs, also when its content changes; the indicator's name always says everything.
 * (jsdom has no layout, so the widths are given; the real ones were measured from 1600 to 900 px.)
 */
const setWidth = (el: HTMLElement, width: () => number, content: () => number) => {
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: width });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, get: content });
};
const steps = (el: HTMLElement): number => (el.dataset.fit ? el.dataset.fit.split(' ').length : 0);

/** A header whose indicator needs `needs` px, has `room` px, and gains 50 px with each thing given up. */
function header(room: () => number, needs: number) {
  const el = document.createElement('header');
  const run = document.createElement('button');
  run.className = 'running-indicator';
  el.append(run);
  setWidth(el, () => 1000, () => 1000);
  setWidth(run, () => room() + 50 * steps(el), () => needs);
  return el;
}

describe('Header fit', () => {
  it('gives up only what the indicator needs, in order', () => {
    const roomy = header(() => 300, 200);
    fitHeader(roomy);
    expect(roomy.dataset.fit).toBe('');
    const tight = header(() => 60, 200);
    fitHeader(tight);
    expect(tight.dataset.fit).toBe('1 2 3');
  });

  it('gives the parts back when there is room again', () => {
    let room = 60;
    const el = header(() => room, 200);
    fitHeader(el);
    room = 400;
    fitHeader(el);
    expect(el.dataset.fit).toBe('');
  });

  it('stops when nothing is left to give up', () => {
    const el = header(() => 0, 5000);
    fitHeader(el);
    expect(steps(el)).toBe(10);
  });

  it('fits again when what it shows changes, until it is taken away', async () => {
    let room = 300;
    const el = header(() => room, 200);
    const stop = headerRef(el)!;
    expect(steps(el)).toBe(0);
    room = 110;
    el.append('1 queued');
    await Promise.resolve();
    expect(steps(el)).toBe(2);
    stop();
    room = 300;
    el.append('more');
    await Promise.resolve();
    expect(steps(el)).toBe(2);
  });
});

describe('Running indicator', () => {
  afterEach(cleanup);
  const run = (kind: Automation['kind'], target: string): Automation => ({
    id: target, kind, target, title: '', env: 'QA', startedAt: Date.now() - 12 * 60_000, finishedAt: null, verdict: null, summary: '', link: '', details: null,
    runId: null, pid: null, logFile: '', lang: 'en', translations: {}, dryRun: false, fullCoverage: false, site: 'qa', ticketType: '', queued: null,
  });
  const name = (active: Automation[], queued: number) => {
    render(<LangProvider value="en"><RunningIndicator active={active} queued={queued} onClick={() => {}} /></LangProvider>);
    return screen.getByRole('button').getAttribute('aria-label');
  };

  it('says what runs, for how long and what waits', () => {
    expect(name([run('orchestrator', 'AVM-7057')], 3)).toBe('Running · Orchestrator AVM-7057 · 12 min · 3 queued');
    expect(screen.getByRole('button').textContent).toBe('Running · Orchestrator AVM-7057 · 12 min · 3 queued');
  });
  it('counts several, and what only waits', () => {
    expect(name([run('orchestrator', 'AVM-7057'), run('smoke', 'STG')], 0)).toBe('2 running');
    cleanup();
    expect(name([], 2)).toBe('2 queued');
  });
  it('a regression without a test run says its kind once', () => {
    expect(name([run('regression', '')], 0)).toBe('Running · Regression · 12 min');
    expect(screen.getByRole('button').textContent).toBe('Running · Regression · 12 min');
  });
});
