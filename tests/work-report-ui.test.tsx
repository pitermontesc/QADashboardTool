// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { WorkReportCard } from '../src/client/components/WorkReportCard';

/**
 * Contract (v1.33.0, UI): with a Jira board the card starts on this sprint and shows the TCs created and
 * executed; without one it offers only weeks and months. A report that fails says so instead of loading forever.
 */
const file = (span: string) => ({
  name: `${span}.html`, period: { span, from: '2026-12-09', to: '2026-12-22' }, label: span === 'sprint' ? 'Sprint 24' : 'semana del 7', empty: false, jiraError: null,
  counts: { tcsCreated: 12, tcsExecuted: 340, tickets: 1, smokes: 0, regressions: 0, bugs: 0, runs: 3 }, html: '', text: '',
});

describe('Work report card', () => {
  let fail = false;
  beforeAll(() => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/work-reports')) return Response.json({ dir: '~/reports', items: [] });
      if (fail) return Response.json({ error: 'Jira no respondió' }, { status: 502 });
      return Response.json(file(new URL(url, 'http://x').searchParams.get('span')!));
    });
  });
  afterEach(() => {
    cleanup();
    fail = false;
  });

  it('starts on this sprint, with the TCs created and executed', async () => {
    render(<WorkReportCard bySprint onNotice={() => {}} onError={() => {}} />);
    expect(screen.getByRole('button', { name: 'Este sprint' }).getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByText(/12 TCs creados · 340 TCs ejecutados · 1 ticket/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Semana pasada' }));
    expect(await screen.findByText('Semana del 7')).toBeTruthy();
  });

  it('without a board, offers no sprints and starts on this week', async () => {
    render(<WorkReportCard bySprint={false} onNotice={() => {}} onError={() => {}} />);
    expect(screen.queryByRole('button', { name: /sprint/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Esta semana' }).getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByText('Semana del 7')).toBeTruthy();
  });

  it('says that the report failed', async () => {
    fail = true;
    const onError = vi.fn<(message: string) => void>();
    render(<WorkReportCard bySprint onNotice={() => {}} onError={onError} />);
    expect(await screen.findByText('No se pudo preparar el informe.')).toBeTruthy();
    expect(onError).toHaveBeenCalledWith('Jira no respondió');
  });
});
