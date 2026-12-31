// @vitest-environment jsdom
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/client/App';
import type { ClaudeJob } from '../src/server/claudeRunner';
import { readyFacts } from '../src/server/setup';
import { DEV, OTHER, TESTER, fakeServices } from './fakeServices';
import { startServer } from './helpers';

/**
 * Contract (v1.44.0, UI): ▷ Run QA orchestrator and Full open the approvals dialog first (data changes,
 * developer from Jira, editable); the report lets the tester change the verdict and the developer before
 * publishing, and pick, edit and create the prepared PASSED W/F bugs; Settings has the Slack webhook;
 * Set up this Mac warns about an old avm-qa-skills. v1.49.0: the dialog comes first only until the tester
 * confirms the approvals once; then ▷ Run launches with the saved ones and ⚙ opens the dialog.
 */
describe('Parity with the chat, in the app', () => {
  const services = fakeServices();
  const jobs: ClaudeJob[] = [];
  const downloadsDir = mkdtempSync(path.join(tmpdir(), 'qa-ui-downloads-'));
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer({
      fetchImpl: services.fetchImpl,
      downloadsDir,
      probeSetup: async () => ({ ...readyFacts(['avm-qa-skills:avm-qa-orchestrator', 'avm-qa-skills:avm-smoke-tester', 'avm-qa-skills:avm-regression-runner']), qaPlugin: { installed: true, version: '2.4.0' } }),
      launchClaude: async (job) => {
        jobs.push(job);
        return { pid: null, logFile: '', stop: () => undefined };
      },
    });
    await srv.call('PUT', '/api/jira/config', { site: 'https://alpinedatasolutions.atlassian.net', email: 'qa@example.com', board: 'https://alpinedatasolutions.atlassian.net/jira/software/c/projects/AVM/boards/9', jql: '', token: 'x' });
    await srv.call('POST', '/api/jira/refresh', {});
    await srv.call('POST', '/api/setup/check', {});
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => realFetch(new URL(url, srv.base), init));
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  });
  beforeEach(async () => {
    // Each test starts before the tester ever confirmed the approvals.
    const { settings } = (await srv.call('GET', '/api/state')).body;
    await srv.call('PUT', '/api/settings', { ...settings, approvalsConfirmed: false });
    writeFileSync(srv.profileFile, JSON.stringify({ tester: TESTER }));
    services.state.assignee.set('AVM-101', DEV);
    services.writes.length = 0;
    services.slack.length = 0;
  });
  afterEach(async () => {
    cleanup();
    await srv.reset();
    for (const a of (await srv.call('GET', '/api/state')).body.automations) await srv.call('DELETE', `/api/automation/${a.id}`);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await srv.close();
  });

  const card = async (key: string) => {
    await screen.findAllByText(key);
    return [...document.querySelectorAll<HTMLElement>('.tk')].find((el) => el.textContent!.includes(key))!;
  };
  const running = async () => (await srv.call('GET', '/api/state')).body.automations.filter((a: { finishedAt: number | null }) => a.finishedAt === null);

  it('the run button asks for the approvals first, with the developer from Jira, and Cancel launches nothing', async () => {
    render(<App />);
    fireEvent.click(within(await card('AVM-101')).getByRole('button', { name: 'Ejecutar orquestador QA' }));
    let dialog = await screen.findByRole('dialog', { name: 'Antes de lanzar el orquestador en AVM-101' });
    expect(await within(dialog).findByText(DEV.displayName)).toBeTruthy();
    expect(within(dialog).getByText(/Su asignado actual en Jira/)).toBeTruthy();
    // The plugin is older than 2.5.0: the dialog says so.
    expect(within(dialog).getByRole('note').textContent).toMatch(/avm-qa-skills es 2\.4\.0/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await running()).toEqual([]);

    fireEvent.click(within(await card('AVM-101')).getByRole('button', { name: 'Ejecutar orquestador QA' }));
    dialog = await screen.findByRole('dialog', { name: 'Antes de lanzar el orquestador en AVM-101' });
    await within(dialog).findByText(DEV.displayName);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Cerrar WOs y POs PIT/ }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Cambiar un ajuste de shop/ }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Qué ajuste (opcional)' }), { target: { value: "Require Reason; 'Soar'" } });
    // Another developer, from Jira's people search.
    const picker = within(dialog).getByRole('group', { name: 'Devolver el ticket a' });
    fireEvent.click(within(picker).getByRole('button', { name: 'Cambiar' }));
    const search = within(picker).getByRole('textbox', { name: /Buscar en Jira por nombre/ });
    fireEvent.change(search, { target: { value: 'Jason' } });
    services.state.users = [{ displayName: OTHER.name, accountId: OTHER.accountId, accountType: 'atlassian', active: true }];
    fireEvent.click(within(picker).getByRole('button', { name: 'Buscar' }));
    fireEvent.click(await within(picker).findByRole('button', { name: `Elegir a ${OTHER.name}` }));
    expect(within(dialog).getByText(/close PIT work orders/)).toBeTruthy(); // The preview shows the clause.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lanzar' }));
    await expect.poll(async () => (await running()).map((a: { target: string }) => a.target)).toEqual(['AVM-101']);
    const prompt = jobs.at(-1)!.prompt;
    expect(prompt).toContain('settings=[change one shop or site setting in ONE shop and restore it right after (verify the restored value after a reload): Require Reason Soar]');
    expect(prompt).toContain(`dev=${OTHER.name} (${OTHER.accountId})`);
    expect((await srv.call('GET', '/api/state')).body.settings.launchApprovals.data).toEqual(['create', 'close', 'setting']);
  });

  it('once confirmed, ▷ Run launches with the saved approvals and the developer from Jira; ⚙ opens the dialog to change them', async () => {
    const { settings } = (await srv.call('GET', '/api/state')).body;
    await srv.call('PUT', '/api/settings', { ...settings, approvalsConfirmed: true, launchApprovals: { data: ['create', 'close'], settingNote: '', other: '' } });
    render(<App />);
    const run = within(await card('AVM-101')).getByRole('button', { name: 'Ejecutar orquestador QA' });
    expect(run.getAttribute('title')).toMatch(/^Corre Claude Code en segundo plano con tus aprobaciones guardadas/);

    // ⚙: the dialog, from the saved choices, with full coverage to tick; Cancel launches nothing.
    fireEvent.click(within(await card('AVM-101')).getByRole('button', { name: 'Opciones de lanzamiento de AVM-101' }));
    const dialog = await screen.findByRole('dialog', { name: 'Antes de lanzar el orquestador en AVM-101' });
    expect(within(dialog).getByRole<HTMLInputElement>('checkbox', { name: /Cerrar WOs y POs PIT/ }).checked).toBe(true);
    expect(await within(dialog).findByText(DEV.displayName)).toBeTruthy();
    expect(within(dialog).queryByText(DEV.accountId)).toBeNull(); // The accountId is only in the tooltip.
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Cobertura completa/ }));
    expect(within(dialog).getByRole('heading', { name: 'Antes de lanzar la cobertura completa en AVM-101' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await running()).toEqual([]);

    // ▷ Run: no dialog; the prompt carries the saved approvals and the ticket's assignee as developer.
    fireEvent.click(within(await card('AVM-101')).getByRole('button', { name: 'Ejecutar orquestador QA' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await expect.poll(async () => (await running()).map((a: { target: string }) => a.target)).toEqual(['AVM-101']);
    const prompt = jobs.at(-1)!.prompt;
    expect(prompt).toContain('TESTER APPROVALS');
    expect(prompt).toMatch(/data=\[create PIT-prefixed test data[^\]]*close PIT work orders/);
    expect(prompt).toContain(`dev=${DEV.displayName} (${DEV.accountId})`);
    expect(prompt).not.toContain('FULL COVERAGE');
  });

  it('the report lets the tester change the verdict and the developer, then create the picked bugs', async () => {
    writeFileSync(path.join(downloadsDir, 'AVM-101-F1.gif'), 'GIF89a');
    await srv.call('PUT', '/api/slack', { webhook: 'https://hooks.slack.com/services/T1/B1/xyz' });
    const { body: run } = await srv.call('POST', '/api/orchestrator/AVM-101', { approvals: { data: ['create'] } });
    await srv.call('POST', `/api/automation/${run.id}/result`, {
      verdict: 'PASSED W/F', summary: 'One finding',
      details: {
        jiraComment: { key: 'AVM-101', body: '**QA Verdict: ⚠️ PASSED W/F (6/6 AC)**', steps: [{ op: 'transition', key: 'AVM-101', to: '81' }, { op: 'assign', key: 'AVM-101', accountId: DEV.accountId, name: DEV.displayName }] },
        preparedBugs: [
          { finding: 'F-1', repro: 'CONFIRMED (2/2)', summary: '[WO] Total off', descriptionMd: 'Steps', gifFile: 'AVM-101-F1.gif', sourceKey: 'AVM-101' },
          { finding: 'F-2', repro: 'INTERMITTENT (1/3)', summary: '[PO] Label cut', descriptionMd: 'Steps', gifFile: '', sourceKey: 'AVM-101' },
        ],
      },
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver el reporte QA de Orquestador AVM-101' }));
    const dialog = await screen.findByRole('dialog', { name: /Reporte QA/ });

    // Verdict: the comment's line and the steps change.
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Veredicto' }), { target: { value: 'FAILED' } });
    await waitFor(() => expect((within(dialog).getByRole('textbox', { name: 'Comentario de QA para AVM-101' }) as HTMLTextAreaElement).value).toBe('**QA Verdict: ❌ FAILED (6/6 AC)**'));
    expect(within(dialog).getByText('Pasar AVM-101 a 21')).toBeTruthy();

    // Bugs: leave F-2 out, edit F-1's title, create after confirming.
    expect(within(dialog).getByRole('heading', { name: /Bugs a crear \(PASSED W\/F\)/ })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Crear «[PO] Label cut»' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Título 1' }), { target: { value: '[WO: Lines] Total off by one' } });
    const create = within(dialog).getByRole('button', { name: 'Crear 1 bug en Jira' });
    fireEvent.click(create);
    fireEvent.click(within(dialog).getByRole('button', { name: '¿Crearlos en Jira?' }));
    expect(await within(dialog).findByText('AVM-500')).toBeTruthy();
    expect(within(dialog).getByText('Slack: hecho')).toBeTruthy();
    expect(services.slack).toEqual([`[<https://alpinedatasolutions.atlassian.net/browse/AVM-500|AVM-500>] [[WO: Lines] Total off by one] [${DEV.displayName}] - bug found on [AVM-101]`]);
    // Nothing left to do until F-2 is picked: it can still be created later.
    expect(within(dialog).queryByRole('button', { name: /Crear .* en Jira/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Crear «[PO] Label cut»' }));
    expect(within(dialog).getByRole('button', { name: 'Crear 1 bug en Jira' })).toBeTruthy();
  });

  it('Settings: the Slack webhook goes in, never out, and an old plugin is a warning', async () => {
    await srv.call('PUT', '/api/slack', { webhook: '' });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Tipos y ajustes/ }));
    const url = await screen.findByLabelText('URL del webhook');
    const save = () => within(url.closest('form')!).getByRole('button', { name: 'Guardar' });
    fireEvent.change(url, { target: { value: 'https://example.com/hook' } });
    expect(screen.getByText('Tiene que ser https://hooks.slack.com/services/…')).toBeTruthy();
    expect(save()).toHaveProperty('disabled', true);
    fireEvent.change(url, { target: { value: 'https://hooks.slack.com/services/T9/B9/topsecret42' } });
    fireEvent.click(save());
    await waitFor(() => expect(url.getAttribute('placeholder')).toBe('•••••••• guardado (…et42) — escribe para cambiarlo'));
    expect((url as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar prueba' }));
    await waitFor(() => expect(services.slack.at(-1)).toMatch(/^QA Dashboard/));

    // Set up this Mac: the old plugin is a warning, with the fix.
    expect(screen.getByText(/Tienes la 2\.4\.0 y la app necesita la 2\.5\.0/)).toBeTruthy();
  });
});
