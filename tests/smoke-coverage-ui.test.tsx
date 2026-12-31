// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { NO_GO_PRIORITIES, SMOKE_AREAS } from '../src/shared/smokeCoverage';
import { startServer } from './helpers';

/**
 * Contract (v1.48.0, UI): the Smoke card says what the smoke is (22 areas, happy path only, creates no data) and
 * "What it covers" opens the 22 areas grouped by priority, saying which failures make the run NO-GO (areas 1-11)
 * and which only GO W/C (12-22), what the smoke does not cover, and QA next to STG with each site's configured URL.
 * All in the app's language.
 */
describe('What the smoke covers', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer();
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  });
  afterEach(async () => {
    cleanup();
    await srv.reset();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await srv.close();
  });

  it('the areas are the skill\'s 22, numbered in order, and only Core and Critical (1-11) decide NO-GO', () => {
    expect(SMOKE_AREAS.map((a) => a.n)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    expect(SMOKE_AREAS.filter((a) => NO_GO_PRIORITIES.includes(a.priority)).map((a) => a.n)).toEqual(Array.from({ length: 11 }, (_, i) => i + 1));
    expect(SMOKE_AREAS.filter((a) => a.fast).map((a) => a.name)).toEqual(['Login + Dashboard', 'Navigation', 'Work Orders', 'Reports', 'Assets']);
  });

  it('the Smoke card describes the smoke and opens its coverage', async () => {
    render(<App />);
    expect(await screen.findByText('22 áreas · solo camino feliz · no crea datos')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Qué cubre el smoke' }));
    const dialog = await screen.findByRole('dialog', { name: 'Qué cubre el smoke' });
    const view = within(dialog);
    for (const area of SMOKE_AREAS) expect(view.getByText(`${area.n}. ${area.name}`)).toBeTruthy();
    expect(view.getAllByText('Si falla: NO-GO')).toHaveLength(2);
    expect(view.getAllByText('Si falla: GO W/C')).toHaveLength(2);
    expect(view.getByText('Lo que no cubre')).toBeTruthy();
    expect(view.getByText('Permisos por rol: corre con un solo usuario')).toBeTruthy();
    expect(view.getByText('https://test.alpinedatasolutions.com')).toBeTruthy();
    expect(view.getByText('https://staging.alpinevm.com')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog', { name: 'Qué cubre el smoke' })).toBeNull();
  });

  it('in English, everything is in English', async () => {
    const { body: state } = await srv.call('GET', '/api/state');
    await srv.call('PUT', '/api/settings', { ...state.settings, language: 'en' });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'What the smoke covers' }));
    const view = within(await screen.findByRole('dialog', { name: 'What the smoke covers' }));
    expect(view.getByText('22 areas · happy path only · creates no data · about 15 min')).toBeTruthy();
    expect(view.getByText('What it does not cover')).toBeTruthy();
    expect(view.getByText('Ticket validation can go ahead on this build')).toBeTruthy();
    expect(view.queryByText(/áreas|Núcleo|Lo que no cubre/)).toBeNull();
  });
});
