import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isEnvironmentBlock, isSessionExpired } from '../src/shared/queue';
import type { Automation } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.23.2): a run BLOCKED because the site's sign-in session (SSO) expired in Chrome pauses
 * its site at once (not after two blocks), saying to sign in and resume. A queued run so blocked goes
 * back first in its site, without using up its retry, since nothing was tested.
 */
const blocked = (summary: string) => ({ verdict: 'BLOCKED' as const, summary });

describe('An expired sign-in session', () => {
  it('is told from other BLOCKED runs by the summary (real ones from runs)', () => {
    for (const summary of [
      'QA smoke BLOCKED (INCOMPLETE, 0/22 areas). The QA sign-in page loads, but the Chrome SSO session has expired and the unattended run has no credentials',
      'BLOCKED (retest 0/7): la sesion SSO de qa.alpinevm.com expiro (Keycloak sin auto-redireccion ~60 s) y la corrida desatendida no tiene credenciales.',
      'La sesión de staging venció: se queda en la página de inicio de sesión.',
    ]) {
      expect(isSessionExpired(blocked(summary)), summary).toBe(true);
      expect(isEnvironmentBlock(blocked(summary)), summary).toBe(true);
    }
    for (const summary of [
      'Could not sign in to staging: SSO returned 502',
      'qa.alpinevm.com timed out',
      'Claude terminó sin reportar el resultado (código de salida 0).',
      'The ticket has no acceptance criteria to test.',
      'Detenida desde QA Dashboard. La sesión SSO había expirado.',
    ]) {
      expect(isSessionExpired(blocked(summary)), summary).toBe(false);
    }
    expect(isSessionExpired({ verdict: 'FAILED', summary: 'The session expired too early (AC 3)' })).toBe(false);
  });

  describe('in the queue', () => {
    const tickets = ['AVM-1', 'AVM-2', 'AVM-3'];
    const jira: typeof fetch = async () =>
      Response.json({
        issues: tickets.map((key, i) => ({
          key, fields: { summary: key, status: { name: 'On Develop' }, issuetype: { name: 'Bug' }, priority: { name: ['Highest', 'High', 'Medium'][i] }, created: new Date().toISOString() },
        })),
      });
    let srv: Awaited<ReturnType<typeof startServer>>;
    beforeAll(async () => {
      srv = await startServer({ fetchImpl: jira, launchClaude: async () => ({ pid: null, logFile: '', stop: () => undefined }) });
      await srv.call('PUT', '/api/jira/config', { site: 'https://example.atlassian.net', email: 'qa@example.com', jql: '', token: 'x' });
      await srv.call('POST', '/api/jira/refresh', {});
    });
    afterAll(() => srv.close());

    const state = async () => (await srv.call('GET', '/api/state')).body;
    const inProgress = async (): Promise<string[]> => (await state()).automations.filter((a: Automation) => a.finishedAt === null).map((a: Automation) => a.target);
    const queued = async (): Promise<string[]> => (await state()).queue.items.map((q: { target: string }) => q.target);
    const finish = async (target: string, verdict: string, summary: string) => {
      const a = (await state()).automations.find((x: Automation) => x.target === target && x.finishedAt === null);
      expect(a, `${target} should be running`).toBeTruthy();
      return srv.call('POST', `/api/automation/${a.id}/result`, { verdict, summary });
    };

    it('pauses the site after one run, with the run back first and its retry kept', async () => {
      await srv.call('POST', '/api/queue', { keys: tickets });
      expect(await inProgress()).toEqual(['AVM-1']);
      await finish('AVM-1', 'BLOCKED', 'La sesion SSO de qa.alpinevm.com expiro y la corrida no tiene credenciales.');

      const { queue } = await state();
      expect(queue.paused.qa).toMatch(/^La sesión de QA expiró en Chrome .*Inicia sesión en https:\/\/test\.alpinedatasolutions\.com .*pulsa Reanudar/);
      expect(await inProgress()).toEqual([]);
      expect(await queued()).toEqual(['AVM-1', 'AVM-2', 'AVM-3']);
      expect(queue.items[0].retries).toBe(0);

      await srv.call('POST', '/api/queue/resume', { site: 'qa' });
      expect(await inProgress()).toEqual(['AVM-1']);
      // Its retry is still there: another kind of environment block sends it to the end once.
      await finish('AVM-1', 'BLOCKED', 'qa.alpinevm.com timed out');
      expect((await state()).queue.paused.qa).toBeUndefined();
      expect(await inProgress()).toEqual(['AVM-2']);
      expect(await queued()).toEqual(['AVM-3', 'AVM-1']);
    });
  });
});
