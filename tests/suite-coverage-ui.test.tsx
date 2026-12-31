// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { PerfMajor } from '../src/client/components/PerfCard';
import { SuiteCoverageDialog } from '../src/client/components/SuiteCoverageDialog';
import { LangProvider } from '../src/client/i18n';
import { REGRESSION_SECTIONS, SUITE_COVERAGE, suiteKind } from '../src/shared/suiteCoverage';
import type { Bi } from '../src/shared/smokeCoverage';
import type { PerfState, Scenario } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.50.0, UI): like the Smoke card, the Regression, Functional and Performance cards say in one line
 * what the suite is, and "What it covers" opens what it runs, how, its verdicts and what it does not cover
 * (Regression: the 18 sections it opens first; Functional: the agents and how many work by ticket size;
 * Performance: how many scenarios only read and how many write). Each button is named after its dialog, and
 * everything is in the app's language.
 */
describe('What the regression, functional and performance suites cover', () => {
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

  /** Stars Functional too (by default only Smoke and Regression are highlighted), in the given language. */
  const highlight = async (language: 'es' | 'en') => {
    const { settings } = (await srv.call('GET', '/api/state')).body;
    const types = settings.types.map((t: { name: string; major: boolean }) => ({ ...t, major: t.major || /funcional|functional/i.test(t.name) }));
    await srv.call('PUT', '/api/settings', { ...settings, language, types });
  };

  it('every text has both languages, and the cards find their suite by name', () => {
    const texts: Bi[] = Object.values(SUITE_COVERAGE).flatMap((c) => [
      c.title, c.about,
      ...c.sections.flatMap((s) => [s.title, ...(s.items ?? []), ...(s.rows ?? []).flat(), ...(s.head ?? []), ...(s.hint ? [s.hint] : [])]),
    ]);
    expect(texts.every((b) => b.es.trim() !== '' && b.en.trim() !== '')).toBe(true);
    expect(REGRESSION_SECTIONS).toHaveLength(18);
    expect(['Regression', 'Regresión', 'Functional', 'Funcional', 'Performance', 'Smoke', 'API'].map(suiteKind))
      .toEqual(['regression', 'regression', 'functional', 'functional', 'performance', null, null]);
  });

  it('the Regression and Functional cards describe their suite and open what it covers', async () => {
    await highlight('es');
    render(<App />);
    expect(await screen.findByText('Más de 1000 TCs de testomat.io · en STG · puede necesitar varias sesiones')).toBeTruthy();
    expect(screen.getByText('Un ticket a la vez · sus criterios y lo que lo rodea · QA o STG según su estado')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Qué cubre la regresión' }));
    let dialog = await screen.findByRole('dialog', { name: 'Qué cubre la regresión' });
    for (const section of ['Work Orders', 'Part Requisitions', 'Fuels']) expect(within(dialog).getByText(section)).toBeTruthy();
    expect(within(dialog).getByText('Al menos un bug Blocker o Critical, aunque la corrida no haya terminado.')).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Lo que no cubre' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));

    fireEvent.click(screen.getByRole('button', { name: 'Qué cubre Funcional' }));
    dialog = await screen.findByRole('dialog', { name: 'Qué cubre Funcional' });
    expect(within(dialog).getByText('S · hasta 5 criterios, una pantalla')).toBeTruthy();
    expect(within(dialog).getByText('Revisa otra vez las áreas junto al cambio.')).toBeTruthy();
    expect(within(dialog).getByText('PASSED W/F')).toBeTruthy();
  });

  it('in English, the dialogs have no Spanish left', async () => {
    await highlight('en');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'What the regression covers' }));
    let dialog = await screen.findByRole('dialog', { name: 'What the regression covers' });
    expect(dialog.textContent).toContain('one suite at a time');
    expect(dialog.textContent).not.toMatch(/Qué|Lo que|corre|suites que/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'What Functional covers' }));
    dialog = await screen.findByRole('dialog', { name: 'What Functional covers' });
    expect(dialog.textContent).toContain('Scoping first');
    expect(dialog.textContent).not.toMatch(/Qué|Lo que|criterios|agentes/);
  });

  it('Performance counts the scenarios that only read and those that write', () => {
    render(<LangProvider value="en"><SuiteCoverageDialog kind="performance" scenarios={{ read: 27, write: 4 }} onClose={() => undefined} /></LangProvider>);
    const dialog = screen.getByRole('dialog', { name: 'What Performance covers' });
    expect(within(dialog).getByText('31 critical scenarios · 1 user · Test and Stage')).toBeTruthy();
    expect(dialog.textContent).toContain('31 critical scenarios: 27 only read, and Check all runs them one after another; 4 write data');
    expect(dialog.textContent).toContain('it times the API calls');
  });

  it('the highlighted Performance card has the line and the button', () => {
    const scenario = (id: string): Scenario => ({
      id, createdAt: 0, updatedAt: 0, lang: 'en', translations: {}, module: 'Parts', title: id, priority: 'critical', kind: 'read', goal: '', preconditions: '',
      steps: [], requests: [], testData: '', load: '', sla: '', coverage: 'scripted', script: `performance/x/${id}.jmx`, notes: '',
    });
    const perf: PerfState = { running: null, waiting: [], round: null, problems: {}, checks: {} };
    const onCoverage = vi.fn<() => void>();
    render(
      <LangProvider value="es">
        <PerfMajor type={{ id: 't9', name: 'Performance', major: true, color: '#6d28d9' }} last={undefined} items={[scenario('a'), scenario('b')]} perf={perf} onCheck={vi.fn<(ids: string[]) => void>()} onOpen={vi.fn<(focus: object) => void>()} onCoverage={onCoverage} />
      </LangProvider>,
    );
    expect(screen.getByText('2 escenarios críticos · 1 usuario · Test y Stage')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Qué cubre Performance' }));
    expect(onCoverage).toHaveBeenCalledOnce();
  });
});
