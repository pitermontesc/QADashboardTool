// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteLoginsCard } from '../src/client/components/SiteLoginsCard';
import { LangProvider } from '../src/client/i18n';
import type { SiteLoginList } from '../src/shared/siteLogin';
import type { Lang, QaSite } from '../src/shared/types';

/**
 * Contract (v1.40.0, UI): when a site's URL changed since its password was saved, the sign-in card
 * says so in the app's language, does not offer to try it, and saves only with the password typed
 * again (changing just the username is not enough).
 */
const site: QaSite = { id: 'qa', name: 'QA', url: 'https://elsewhere.example.com', env: 'QA', jiraStatus: '' };

function show(list: SiteLoginList, lang: Lang = 'en') {
  const sent: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    sent.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return Response.json(method === 'PUT' ? { available: true, logins: [{ site: 'qa', username: 'qa.tester' }] } : list);
  });
  render(<LangProvider value={lang}><SiteLoginsCard sites={[site]} onNotice={() => undefined} onError={() => undefined} /></LangProvider>);
  return sent;
}

describe('Sign-in card (UI)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('asks for the password again when the site URL changed, and does not offer to try it', async () => {
    const sent = show({ available: true, logins: [{ site: 'qa', username: 'qa.tester', urlChanged: true }] });
    expect(await screen.findByRole('note')).toHaveProperty(
      'textContent',
      'The QA URL changed to https://elsewhere.example.com since you saved the password. The app does not use it with the new URL until you type it again.',
    );
    expect(screen.getByRole('button', { name: 'Try' })).toHaveProperty('disabled', true);
    const password = screen.getByLabelText('Password QA');
    expect(password).toHaveProperty('placeholder', 'Type it again');

    fireEvent.change(screen.getByLabelText('Username QA'), { target: { value: 'other.tester' } });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    fireEvent.change(password, { target: { value: 'new-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/site-logins/qa', body: { username: 'other.tester', password: 'new-pass' } }));
    await waitFor(() => expect(screen.queryByRole('note')).toBeNull());
    expect(screen.getByRole('button', { name: 'Try' })).toHaveProperty('disabled', false);
  });

  it('says it in Spanish too, and shows nothing when the URL did not change', async () => {
    show({ available: true, logins: [{ site: 'qa', username: 'qa.tester', urlChanged: true }] }, 'es');
    expect((await screen.findByRole('note')).textContent).toBe(
      'La URL de QA cambió a https://elsewhere.example.com desde que guardaste la contraseña. La app no la usa con la URL nueva hasta que la escribas de nuevo.',
    );
    expect(screen.getByLabelText('Contraseña QA')).toHaveProperty('placeholder', 'Escríbela de nuevo');
    cleanup();
    show({ available: true, logins: [{ site: 'qa', username: 'qa.tester' }] });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try' })).toHaveProperty('disabled', false));
    expect(screen.queryByRole('note')).toBeNull();
  });
});
