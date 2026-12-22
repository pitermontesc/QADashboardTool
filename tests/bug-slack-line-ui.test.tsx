// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import { startServer } from './helpers';

/**
 * Contract (v1.43.0, UI): in a report, each bug with a Jira key has "Copy the Slack notice", which
 * copies the line the orchestrator sends by Slack for a bug it creates:
 * `[KEY] [title] [assignee] - bug found on [where]`, in the app's language. The assignee is whoever
 * Jira has it assigned to now ("Unassigned" if nobody); if Jira cannot be read, the line goes without
 * it and the app says so. Where: the ticket for the orchestrator, the run ("Smoke QA") otherwise. The
 * key is linked to the bug in the HTML copy, so Slack keeps the link. A bug without a key has no button.
 */
describe('Slack notice of a report bug (UI)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let jiraUp = true;
  const jira: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (!jiraUp) return new Response('down', { status: 503 });
    if (url.pathname === '/rest/api/2/issue/AVM-7144') return Response.json({ fields: { assignee: { accountId: '712020:dev', displayName: 'Luis Vega' } } });
    if (url.pathname === '/rest/api/2/issue/AVM-7145') return Response.json({ fields: { assignee: null } });
    // The ticket the orchestrator validates, loaded from the board.
    return Response.json({
      issues: [{ key: 'AVM-6899', fields: { summary: 'Ticket', status: { name: 'On Develop' }, issuetype: { name: 'Story' }, priority: { name: 'Medium' }, created: '2026-11-01T10:00:00.000-0500' } }],
    });
  };
  const copied: { text: string; html: string | null }[] = [];
  const bug = (key: string, title: string) => ({ title, severity: 'Major', key, link: key ? `https://example.atlassian.net/browse/${key}` : '', module: 'Work Orders' });

  beforeAll(async () => {
    srv = await startServer({ fetchImpl: jira, launchClaude: async () => ({ pid: null, logFile: '', stop: () => undefined }) });
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    // The clipboard keeps both versions, as the app's window does.
    class Item {
      constructor(readonly data: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', Item);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async ([item]: Item[]) => copied.push({ text: await item!.data['text/plain']!.text(), html: await item!.data['text/html']!.text() }),
        writeText: async (text: string) => copied.push({ text, html: null }),
      },
    });
    await srv.call('PUT', '/api/jira/config', { site: 'https://example.atlassian.net', email: 'qa@example.com', jql: '', token: 'x' });
    await srv.call('POST', '/api/jira/refresh', {});
    const { body: orch } = await srv.call('POST', '/api/orchestrator/AVM-6899', {});
    await srv.call('POST', `/api/automation/${orch.id}/result`, {
      verdict: 'PASSED W/F', summary: 'Validated', bugs: 3,
      details: { modules: [], bugs: [bug('AVM-7144', 'Back keeps the last record'), bug('AVM-7145', 'Raw <status> in the grid'), bug('', 'Search label is cut')] },
    });
    const { body: smoke } = await srv.call('POST', '/api/smoke', { site: 'qa' });
    await srv.call('POST', `/api/automation/${smoke.id}/result`, {
      verdict: 'NO-GO', summary: 'Smoke on QA', passed: 30, failed: 1, blocked: 0, bugs: 1, minutes: 9,
      details: { modules: [], bugs: [bug('AVM-7146', 'Totals row is wrong')] },
    });
  });
  afterEach(() => {
    cleanup();
    copied.length = 0;
    jiraUp = true;
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await srv.close();
  });

  const openReport = async (name: RegExp) => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Bugs encontrados: 4\. Ver de qué se compone$/ }));
    const list = await screen.findByRole('dialog', { name: 'Bugs encontrados' });
    const row = within(list).getAllByRole('listitem').find((li) => name.test(li.textContent ?? ''))!;
    fireEvent.click(within(row).getByRole('button', { name: /^Abrir el reporte de/ }));
    return screen.findByRole('dialog', { name: /^Reporte QA · / });
  };
  const copy = async (report: HTMLElement, key: string) => {
    fireEvent.click(within(report).getByRole('button', { name: `Copiar el aviso de ${key} para Slack` }));
    return within(report).findByRole('status');
  };

  it('copies the line with the assignee from Jira, the ticket, and the key linked to the bug', async () => {
    const report = await openReport(/AVM-7144/);
    expect((await copy(report, 'AVM-7144')).textContent).toBe('Aviso copiado: pégalo en Slack');
    expect(copied).toEqual([{
      text: '[AVM-7144] [Back keeps the last record] [Luis Vega] - bug encontrado en [AVM-6899]',
      html: '[<a href="https://example.atlassian.net/browse/AVM-7144">AVM-7144</a>] [Back keeps the last record] [Luis Vega] - bug encontrado en [AVM-6899]',
    }]);
    // Nobody assigned: it says so. The title is escaped in the HTML copy.
    await waitFor(() => expect(within(report).queryByRole('button', { name: 'Copiar el aviso de AVM-7145 para Slack' })).toBeTruthy());
    fireEvent.click(within(report).getByRole('button', { name: 'Copiar el aviso de AVM-7145 para Slack' }));
    await waitFor(() => expect(copied).toHaveLength(2));
    expect(copied[1]!.text).toBe('[AVM-7145] [Raw <status> in the grid] [Sin asignar] - bug encontrado en [AVM-6899]');
    expect(copied[1]!.html).toContain('[Raw &lt;status&gt; in the grid]');
    // A bug without a key has nothing to copy.
    const noKey = within(report).getAllByRole('listitem').find((li) => li.textContent?.includes('Search label is cut'))!;
    expect(within(noKey).queryByRole('button', { name: /para Slack/ })).toBeNull();
  });

  it('names the run for a smoke, and copies without the assignee when Jira cannot be read', async () => {
    jiraUp = false;
    const report = await openReport(/AVM-7146/);
    expect((await copy(report, 'AVM-7146')).textContent).toBe('Aviso copiado sin el asignado: no se pudo leer de Jira');
    expect(copied.map((c) => c.text)).toEqual(['[AVM-7146] [Totals row is wrong] - bug encontrado en [Smoke QA]']);
    // Only a Jira key is looked up.
    jiraUp = true;
    expect((await srv.call('GET', '/api/jira/assignee/not-a-key')).body.error).toBe('Datos inválidos: no es una clave de Jira');
  });
});
