// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { startServer } from './helpers';

/**
 * Contract (v1.25.0, UI): a smoke's report opens with what changed since the previous smoke on its
 * site (bundle, each module that changed state, the warnings that stay), and a module with a caveat
 * shows as Advertencia. The first smoke on a site has nothing to compare with.
 */
describe('Changes since the previous smoke (UI)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  const smoke = async (body: unknown) => {
    const { body: run } = await srv.call('POST', '/api/smoke', { site: 'stg' });
    await srv.call('POST', `/api/automation/${run.id}/result`, body);
  };
  beforeAll(async () => {
    srv = await startServer({ launchClaude: async () => ({ pid: null, logFile: '', stop: () => undefined }) });
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    await smoke({
      verdict: 'NO-GO', summary: 'First smoke',
      details: { build: 'main-OLD111.js', modules: [
        { name: '1. Login', status: 'passed' },
        { name: '3. Work Orders', status: 'failed' },
        { name: '6. Reports', status: 'warning' },
        { name: '9. Assets', status: 'warning' },
      ] },
    });
    await smoke({
      verdict: 'GO W/C', summary: 'Second smoke',
      details: { build: 'main-NEW222.js', modules: [
        { name: '1. Login', status: 'passed' },
        { name: '3. Work Orders', status: 'passed' },
        { name: '6. Reports', status: 'passed' },
        { name: '9. Assets', status: 'warning', notes: 'Detail takes 9 s' },
      ] },
    });
  });
  afterEach(cleanup);
  afterAll(async () => {
    vi.unstubAllGlobals();
    await srv.close();
  });

  const openReport = async (summary: string) => {
    render(<App />);
    for (const button of await screen.findAllByRole('button', { name: 'Ver el reporte QA de Smoke STG' })) {
      fireEvent.click(button);
      const dialog = await screen.findByRole('dialog', { name: 'Reporte QA · Smoke STG' });
      if (dialog.textContent?.includes(summary)) return dialog;
      fireEvent.click(within(dialog).getAllByRole('button', { name: 'Cerrar' })[0]!);
    }
    throw new Error(`No report with "${summary}"`);
  };

  it('the newer report lists the new bundle, each change and the warning that stays', async () => {
    const dialog = await openReport('Second smoke');
    const block = within(dialog).getByRole('heading', { name: 'Cambios desde el smoke anterior' }).closest('section') as HTMLElement;
    expect(block.textContent).toContain('(NO-GO) en este sitio.');
    expect(block.textContent).toContain('Bundle nuevo: main-OLD111.js → main-NEW222.js');
    const rows = within(block).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual(['3. Work OrdersFailed→Passed', '6. ReportsAdvertencia→Passed']);
    expect(block.textContent).toContain('Sigue con advertencia: 9. Assets');
    // The module itself shows its caveat, and opens so the note is read.
    const assets = within(dialog).getByText('9. Assets', { selector: '.rep-module-name' }).closest('details') as HTMLDetailsElement;
    expect(assets.open).toBe(true);
    expect(within(assets).getByText('Advertencia')).toBeTruthy();
    expect(assets.textContent).toContain('Detail takes 9 s');
  });

  it('the first smoke on the site has nothing to compare with', async () => {
    const dialog = await openReport('First smoke');
    expect(within(dialog).queryByRole('heading', { name: 'Cambios desde el smoke anterior' })).toBeNull();
  });
});
