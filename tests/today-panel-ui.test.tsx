// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayPanel } from '../src/client/components/TodayPanel';
import { LangProvider } from '../src/client/i18n';
import { defaultQaConfig } from '../src/shared/orchestrator';
import type { NextStep, Streak } from '../src/shared/momentum';
import type { JiraTicket } from '../src/shared/types';

/**
 * Contract (v1.29.0, UI): "Your day" shows the runs toward the daily goal, the streak (and when it is
 * the best ever) and one next step whose button does that step: validate the recommended ticket,
 * log a test for a ticket no site validates, or nothing when all is done.
 */
const NOW = Date.parse('2026-12-16T15:00:00');
const ticket: JiraTicket = { key: 'AVM-7061', summary: 'Work order totals ignore overrides', status: 'On Develop', type: 'Story', priority: 'High', created: NOW - 3 * 86_400_000, epic: '', blockedBy: [] };
const site = defaultQaConfig().sites[0]!;
const validate: NextStep = {
  kind: 'validate',
  candidate: { ticket, site, last: null, claim: null, suggested: true, estimate: { minutes: 25, basis: 'similar' }, rank: 2, envBlocked: false, waitsFor: [] },
};

function show(props: { runsToday?: number; goal?: number; streak?: Streak; step?: NextStep; lang?: 'es' | 'en' }) {
  const onOrchestrate = vi.fn<(ticket: JiraTicket) => void>();
  const onTicket = vi.fn<(ticket: JiraTicket) => void>();
  render(
    <LangProvider value={props.lang ?? 'es'}>
      <TodayPanel
        runsToday={props.runsToday ?? 1}
        casesToday={12}
        bugsToday={1}
        goal={props.goal ?? 3}
        streak={props.streak ?? { current: 4, best: 9, today: true }}
        step={props.step ?? validate}
        launching={null}
        now={NOW}
        onOrchestrate={onOrchestrate}
        onTicket={onTicket}
      />
    </LangProvider>,
  );
  return { onOrchestrate, onTicket };
}

describe('Your day (UI)', () => {
  afterEach(cleanup);

  it('shows the goal, the streak and validates the recommended ticket', () => {
    const { onOrchestrate } = show({});
    expect(screen.getByRole('img', { name: 'Meta diaria: 1 de 3' })).toBeTruthy();
    expect(screen.getByText('Te faltan 2 para la meta')).toBeTruthy();
    expect(screen.getByText('días seguidos')).toBeTruthy();
    expect(screen.getByText('Récord: 9 días')).toBeTruthy();
    expect(screen.getByText('Validar AVM-7061 en QA')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Validar/ }));
    expect(onOrchestrate).toHaveBeenCalledWith(ticket);
  });

  it('celebrates the goal met and a record streak', () => {
    show({ runsToday: 3, streak: { current: 9, best: 9, today: true }, lang: 'en' });
    expect(screen.getByText('Daily goal met')).toBeTruthy();
    expect(screen.getByText('Your best ever!')).toBeTruthy();
  });

  it('asks to keep the streak when today has no runs yet', () => {
    show({ runsToday: 0, streak: { current: 4, best: 9, today: false } });
    expect(screen.getByText('Registra algo hoy para mantenerla')).toBeTruthy();
  });

  it('logs a test for a ticket no site validates, and offers nothing when all is done', () => {
    const { onTicket } = show({ step: { kind: 'log', ticket: { ...ticket, status: 'Review' } } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar/ }));
    expect(onTicket).toHaveBeenCalledWith(expect.objectContaining({ key: 'AVM-7061' }));
    cleanup();
    show({ step: { kind: 'clear' } });
    expect(screen.getByText('Todo al día')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
