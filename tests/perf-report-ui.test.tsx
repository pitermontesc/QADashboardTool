// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerfCheckPanel, type PerfIssue, type PerfJira } from '../src/client/components/PerfCheckPanel';
import { LangProvider } from '../src/client/i18n';
import type { Lang, PerfCall, PerfCheck, PerfSite, PerfState, Scenario } from '../src/shared/types';

/**
 * Contract (v1.44.0, UI): a check says on which site it ran. One that found something shows the report for
 * developers: where it was saved, a copy with its format and a page to save. From there the QA creates a
 * Jira issue, after reading and editing what it will say; once created, the check shows its key instead.
 * On Stage, a check that could not run points to Stage's own user and data files.
 */
const scenario = (extra: Partial<Scenario> = {}): Scenario => ({
  id: 's1', createdAt: 0, updatedAt: 0, lang: 'en', translations: {}, module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '',
  steps: [], requests: [], testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', ...extra,
});
const call = (name: string, extra: Partial<PerfCall> = {}): PerfCall => ({ name, times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '', ...extra });
const idle: PerfState = { running: null, waiting: [], round: null, problems: {}, checks: {} };
const withCheck = (calls: PerfCall[], extra: Partial<PerfCheck> = {}): PerfState => ({ ...idle, checks: { s1: { plan: 'part-list', startedAt: 1, finishedAt: 2, ok: true, calls, ...extra } } });
const slow = [call('GET /api/parts/', { maxMs: 2600 }), call('GET /api/me')];
const connected: PerfJira = { project: 'AVM', ticketBase: 'https://example.atlassian.net/browse/', connected: true };

function show(perf: PerfState, opts: { site?: PerfSite; jira?: PerfJira; lang?: Lang; onTicket?: (issue: PerfIssue) => Promise<string> } = {}) {
  const onTicket = vi.fn<(issue: PerfIssue) => Promise<string>>(opts.onTicket ?? (async () => 'AVM-901'));
  render(
    <LangProvider value={opts.lang ?? 'en'}>
      <PerfCheckPanel scenario={scenario()} perf={perf} site={opts.site} jira={opts.jira} onCheck={() => undefined} onStop={async () => undefined} onTicket={onTicket} />
    </LangProvider>,
  );
  return { onTicket };
}
const report = () => screen.queryByRole('group', { name: 'Report for dev' });

describe('the report for developers (UI)', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('says where the check ran', () => {
    show(withCheck(slow, { site: 'stage', where: 'staging.alpinevm.com' }));
    expect(screen.getByTitle('staging.alpinevm.com').textContent).toBe('Stage');
    cleanup();
    // Checks from before v1.44.0 ran on Test.
    show(withCheck(slow));
    expect(screen.getByTitle('test.alpinedatasolutions.com').textContent).toBe('Test');
  });

  it('appears only when the check found something, with where it was saved', () => {
    show(withCheck([call('GET /api/parts/')]));
    expect(report()).toBeNull();
    cleanup();
    show(withCheck(slow, { report: '~/Library/Application Support/QA Dashboard/perf-reports/2026-12-23-1416-part-list.html' }));
    const r = within(report()!);
    expect(r.getByText(/1 over the limit/)).toBeTruthy();
    expect(r.getByText('Saved in ~/Library/Application Support/QA Dashboard/perf-reports/2026-12-23-1416-part-list.html')).toBeTruthy();
  });

  it('copies the report as text for Jira or Slack', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    show(withCheck(slow));
    fireEvent.click(within(report()!).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0]![0]).toMatch(/^\*\*Performance: Open the part list\*\* — 1 over the limit/);
    expect(await within(report()!).findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('creates the Jira issue only after the QA reads and sends it, with what they edited', async () => {
    const { onTicket } = show(withCheck(slow, { site: 'stage' }), { jira: connected });
    fireEvent.click(screen.getByRole('button', { name: 'Create Jira ticket' }));
    expect(onTicket).not.toHaveBeenCalled();
    const form = within(screen.getByRole('form', { name: 'Create Jira ticket' }));
    expect((form.getByLabelText('Project') as HTMLInputElement).value).toBe('AVM');
    expect((form.getByLabelText('Type') as HTMLInputElement).value).toBe('Bug');
    expect((form.getByLabelText('Summary') as HTMLInputElement).value).toBe('[Performance] Open the part list: 1 over the limit (Stage)');
    expect((form.getByLabelText('Description') as HTMLTextAreaElement).value).toContain('Site: Stage (staging.alpinevm.com)');
    fireEvent.change(form.getByLabelText('Summary'), { target: { value: 'Part list is slow on Stage' } });
    fireEvent.click(form.getByRole('button', { name: 'Create in Jira' }));
    await waitFor(() => expect(onTicket).toHaveBeenCalledOnce());
    expect(onTicket.mock.calls[0]![0]).toMatchObject({ project: 'AVM', issueType: 'Bug', summary: 'Part list is slow on Stage' });
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });

  it('keeps the form and says why when Jira refuses it', async () => {
    show(withCheck(slow), { jira: connected, onTicket: async () => { throw new Error('Jira answered 400: issuetype is not valid'); } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Jira ticket' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create in Jira' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Jira answered 400: issuetype is not valid');
    expect(screen.getByRole('form', { name: 'Create Jira ticket' })).toBeTruthy();
  });

  it('cannot create the issue without Jira connected, and shows the issue once it exists', () => {
    show(withCheck(slow), { jira: { ...connected, connected: false } });
    expect(screen.getByRole('button', { name: 'Create Jira ticket' }).hasAttribute('disabled')).toBe(true);
    cleanup();
    show(withCheck(slow, { jira: { key: 'AVM-901', at: 3 } }), { jira: connected });
    expect(screen.queryByRole('button', { name: 'Create Jira ticket' })).toBeNull();
    expect(screen.getByRole('link', { name: 'AVM-901' }).getAttribute('href')).toBe('https://example.atlassian.net/browse/AVM-901');
  });

  it('on Stage, a check that writes names Stage, and one that could not run points to Stage\'s files', () => {
    render(
      <LangProvider value="en">
        <PerfCheckPanel scenario={scenario({ kind: 'write' })} perf={idle} site="stage" onCheck={() => undefined} onStop={async () => undefined} />
      </LangProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Check once with 1 user' }));
    expect(screen.getByRole('alertdialog', { name: 'This check writes on Stage' }).textContent).toContain('staging.alpinevm.com');
    cleanup();
    show({ ...idle, problems: { s1: 'no-users' }, round: { startedAt: 1, ids: ['s1'], site: 'stage' } }, { lang: 'es' });
    expect(screen.getByRole('alert').textContent).toContain('performance/work-orders/users-stage.csv');
  });
});
