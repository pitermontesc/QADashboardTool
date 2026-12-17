// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RegressionDialog } from '../src/client/components/RegressionDialog';
import { LangProvider } from '../src/client/i18n';
import { defaultQaConfig } from '../src/shared/orchestrator';

/**
 * Contract: before launching, the regression dialog says what happens in testomat.io. Without a test
 * run a new one is created; in test mode none is; with a link or ID, that one is used.
 */
describe('Run regression dialog', () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  });
  afterEach(cleanup);

  const open = (lang: 'es' | 'en') => {
    const onLaunch = vi.fn<(run: string, dryRun: boolean) => Promise<boolean>>(async () => true);
    render(<LangProvider value={lang}><RegressionDialog qa={defaultQaConfig()} onLaunch={onLaunch} onClose={() => {}} /></LangProvider>);
    return onLaunch;
  };

  it.each([
    ['es', /se creará uno nuevo en testomat\.io/, /no crea ninguno/, /Se usará este test run/, /Pega el link/],
    ['en', /a new one is created in testomat\.io/, /creates none/, /This test run will be used/, /Paste the test run link/],
  ] as const)('says what each choice does (%s)', (lang, creates, createsNone, uses, invalid) => {
    open(lang);
    const run = screen.getByRole('textbox');
    const testMode = screen.getByRole('checkbox');
    const onlyShows = (shown: RegExp) => {
      for (const text of [creates, createsNone, uses, invalid]) expect(screen.queryAllByText(text)).toHaveLength(text === shown ? 1 : 0);
    };

    onlyShows(creates);
    fireEvent.click(testMode);
    onlyShows(createsNone);
    fireEvent.change(run, { target: { value: '#b333fb92' } });
    onlyShows(uses);
    fireEvent.click(testMode);
    onlyShows(uses);
    fireEvent.change(run, { target: { value: 'https://example.com/launch/b333fb92' } });
    onlyShows(invalid);
    fireEvent.change(run, { target: { value: '   ' } });
    onlyShows(creates);
  });

  it('still launches without a test run', () => {
    const onLaunch = open('en');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(onLaunch).toHaveBeenCalledWith('', false);
  });
});
