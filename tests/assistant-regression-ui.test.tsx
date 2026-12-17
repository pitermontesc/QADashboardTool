// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantPanel, type ChatMessage } from '../src/client/components/AssistantPanel';
import { LangProvider } from '../src/client/i18n';
import type { AppState, AssistantAction } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract: before confirming a regression proposed by the assistant, its card says that a new test
 * run is created in testomat.io when none is given, whatever Claude wrote in the reply.
 */
describe('Regression proposed by the assistant', () => {
  afterEach(cleanup);

  const show = async (lang: 'es' | 'en', action: AssistantAction, state: 'pending' | 'done' = 'pending') => {
    const srv = await startServer({});
    const { body } = await srv.call('GET', '/api/state');
    await srv.close();
    const messages: ChatMessage[] = [{ role: 'assistant', text: 'OK', actions: [{ action, state }] }];
    const onAction = vi.fn<(a: AssistantAction) => Promise<boolean>>(async () => true);
    render(
      <LangProvider value={lang}>
        <AssistantPanel state={body as AppState} messages={messages} setMessages={() => {}} onClose={() => {}} onAction={onAction} />
      </LangProvider>,
    );
    return onAction;
  };
  const WARNING = { es: /se creará uno nuevo en testomat\.io/, en: /a new one is created in testomat\.io/ };

  it.each(['es', 'en'] as const)('without a test run, warns before confirming and still launches (%s)', async (lang) => {
    const onAction = await show(lang, { type: 'run_regression', run: '' });
    expect(screen.getByText(WARNING[lang])).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: lang === 'es' ? 'Confirmar' : 'Confirm' }));
    expect(onAction).toHaveBeenCalledWith({ type: 'run_regression', run: '' });
  });

  it('does not warn with a test run, for other actions, or once launched', async () => {
    await show('en', { type: 'run_regression', run: '#b333fb92' });
    expect(screen.queryByText(WARNING.en)).toBeNull();
    cleanup();
    await show('en', { type: 'run_smoke', site: 'stg' });
    expect(screen.queryByText(WARNING.en)).toBeNull();
    cleanup();
    await show('en', { type: 'run_regression', run: '' }, 'done');
    expect(screen.queryByText(WARNING.en)).toBeNull();
  });
});
