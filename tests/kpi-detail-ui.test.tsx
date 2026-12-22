// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { formatDmy, toYmd } from '../src/shared/dates';
import { startServer } from './helpers';

/**
 * Contract (v1.41.0, UI): a click on "Bugs encontrados" or "Casos ejecutados" opens what makes up
 * that number in the period. Bugs: each bug of the reports once (a Jira key found by several runs is
 * one row naming them all), plus the bugs a run counted without a report listing them, adding up to
 * the card. Cases: the runs that recorded cases, with their passed/failed/blocked, adding up to the
 * card. Rehearsals stay out of both, and each row opens its run's report.
 */
describe('What makes up the dashboard numbers (UI)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  const today = toYmd(new Date());
  const bug = (key: string, title: string) => ({ title, severity: 'Major', key, link: key ? `https://example.atlassian.net/browse/${key}` : '', module: 'Work Orders' });
  const smoke = async (site: string, body: unknown) => {
    const { body: run } = await srv.call('POST', '/api/smoke', { site });
    await srv.call('POST', `/api/automation/${run.id}/result`, body);
  };
  beforeAll(async () => {
    srv = await startServer({ launchClaude: async () => ({ pid: null, logFile: '', stop: () => undefined }) });
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    await smoke('qa', {
      verdict: 'NO-GO', summary: 'Smoke on QA', passed: 30, failed: 2, blocked: 0, bugs: 2, minutes: 9,
      details: { modules: [], bugs: [bug('AVM-7144', 'Back keeps the last record'), bug('', 'Search label is cut')] },
    });
    await smoke('stg', {
      verdict: 'NO-GO', summary: 'Smoke on STG', passed: 28, failed: 1, blocked: 3, bugs: 2, minutes: 8,
      details: { modules: [], bugs: [bug('AVM-7144', 'Back keeps the last record'), bug('AVM-7145', 'Raw status in the grid')] },
    });
    await srv.call('POST', '/api/runs', { date: today, typeId: 't0', title: 'Exploratory by hand', result: 'failed', passed: null, failed: null, blocked: null, bugs: 1, minutes: 20 });
    await srv.call('POST', '/api/runs', {
      date: today, typeId: 't1', title: 'Regression rehearsal', result: 'failed', passed: 5, failed: 5, blocked: 0, bugs: 4, minutes: 10, testMode: true,
    });
  });
  afterEach(cleanup);
  afterAll(async () => {
    vi.unstubAllGlobals();
    await srv.close();
  });

  it('"Bugs encontrados" lists each bug once and the bugs counted without detail, as many as the card', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Bugs encontrados: 4\. Ver de qué se compone$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Bugs encontrados' });
    expect(dialog.textContent).toContain('Últimos 30 días · 4 bugs en 3 ejecuciones');

    const rows = within(dialog).getAllByRole('listitem');
    const titles = rows.map((li) => li.textContent ?? '');
    expect(titles.filter((t) => t.includes('Back keeps the last record'))).toHaveLength(1);
    const shared = rows.find((li) => li.textContent?.includes('AVM-7144'))!;
    expect(shared.textContent).toContain(`También en ${formatDmy(today)} · STG`);
    expect(within(shared).getByRole('link', { name: 'Abrir AVM-7144 en Jira' }).getAttribute('href')).toBe('https://example.atlassian.net/browse/AVM-7144');
    expect(titles.some((t) => t.includes('Search label is cut'))).toBe(true);
    expect(titles.some((t) => t.includes('AVM-7145 · Raw status in the grid'))).toBe(true);
    // The run logged by hand counts its bug without a report; the rehearsal is not there.
    const unlisted = within(dialog).getByRole('heading', { name: 'Contados sin detalle' }).parentElement as HTMLElement;
    expect(within(unlisted).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringMatching(/^1 bug.*Exploratory by hand/)]);
    expect(dialog.textContent).not.toContain('Regression rehearsal');

    // Each row opens its run's report on top.
    fireEvent.click(within(shared).getByRole('button', { name: /^Abrir el reporte de/ }));
    expect(await screen.findByRole('dialog', { name: /^Reporte QA · Smoke / })).toBeTruthy();
  });

  it('"Casos ejecutados" lists the runs with cases, adding up to the card', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Casos ejecutados: 64\. Ver de qué se compone$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Casos ejecutados' });
    expect(dialog.textContent).toContain('Últimos 30 días · 64 casos en 2 ejecuciones');
    const body = within(dialog).getAllByRole('row').slice(1);
    expect(body.map((tr) => within(tr).getAllByRole('cell')[6]!.textContent)).toEqual(expect.arrayContaining(['28 / 1 / 3', '30 / 2 / 0']));
    expect(body).toHaveLength(2);
    expect(dialog.textContent).toContain('1 ejecución del período no registró casos.');
    expect(dialog.textContent).not.toContain('Regression rehearsal');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog', { name: 'Casos ejecutados' })).toBeNull();
  });
});
