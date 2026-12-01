import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storedAutomationSchema } from '../src/server/schemas';
import { Store } from '../src/server/store';
import type { Automation } from '../src/shared/types';
import type { ClaudeJob } from '../src/server/claudeRunner';
import { startServer } from './helpers';

/**
 * Contract (v1.24.1): smoke and regression have the verdict GO W/C (GO WITH CAVEATS: nothing failed,
 * but warnings or skipped areas need a look before the release). It counts as passed, shows as a
 * warning, and Claude is told never to send it as GO. Runs saved before as GO whose summary says
 * GO WITH CAVEATS become GO W/C. A verdict an older app does not know does not make a teammate's
 * file unreadable.
 */
describe('GO W/C', () => {
  const jobs: ClaudeJob[] = [];
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer({
      launchClaude: async (job) => {
        jobs.push(job);
        return { pid: null, logFile: '', stop: () => undefined };
      },
    });
  });
  afterAll(() => srv.close());
  const finish = async (body: unknown) => {
    const run = (await srv.call('GET', '/api/state')).body.automations.find((a: Automation) => a.finishedAt === null);
    return srv.call('POST', `/api/automation/${run.id}/result`, body);
  };

  it('a smoke reports it, as written by the skill, and its record counts as passed', async () => {
    await srv.call('POST', '/api/smoke', { site: 'stg' });
    expect(jobs.at(-1)!.prompt).toContain('GO, GO W/C, NO-GO o BLOCKED');
    expect(jobs.at(-1)!.prompt).toContain('GO W/C es GO WITH CAVEATS');
    const { status, body } = await finish({ verdict: 'go with caveats', summary: 'GO WITH CAVEATS: 22/22 areas, 4 warnings' });
    expect(status).toBe(200);
    expect(body.verdict).toBe('GO W/C');
    const record = (await srv.call('GET', '/api/state')).body.runs.find((r: { id: string }) => r.id === body.runId);
    expect(record).toMatchObject({ result: 'passed', title: 'Smoke STG con Claude · GO W/C' });
    expect(record.notes).toMatch(/^Veredicto GO W\/C\./);
  });

  it('a regression may report it; the orchestrator may not', async () => {
    await srv.call('POST', '/api/regression', { run: '#b333fb92' });
    expect((await finish({ verdict: 'GO W/C', summary: 'Majors only' })).body.verdict).toBe('GO W/C');
    await srv.reset();
  });
});

describe('Runs saved before GO W/C', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'qa-caveats-')), 'qa-tests.json');
  const smoke = (id: string, summary: string, runId: string) => ({
    id, kind: 'smoke', target: 'STG', env: 'STG', title: 'Smoke STG con Claude', startedAt: 1, finishedAt: 2, verdict: 'GO', summary, link: '',
    details: null, runId, pid: null, logFile: '', lang: 'es', translations: {}, dryRun: false, site: 'stg',
  });
  const record = (id: string, title: string, notes: string) => ({
    id, createdAt: 2, date: '2026-11-25', typeId: 't0', title, ticket: '', env: 'STG', result: 'passed', passed: 22, failed: 0, blocked: 0, bugs: 0, minutes: 9, notes,
  });
  beforeAll(() => {
    writeFileSync(file, JSON.stringify({
      settings: { language: 'es' },
      automations: [
        smoke('a1', 'Smoke STG (Full, 22 areas): GO WITH CAVEATS (enviado como GO). 22/22 areas funcionan', 'r1'),
        smoke('a2', 'Smoke STG: GO, 8 de 8 areas pasan.', 'r2'),
        smoke('a3', 'GO WITH CAVEATS: 3 warnings', 'r3'),
      ],
      runs: [
        record('r1', 'Smoke STG con Claude · GO', 'Veredicto GO.\nSmoke STG (Full, 22 areas): GO WITH CAVEATS (enviado como GO). 22/22 areas funcionan'),
        record('r2', 'Smoke STG con Claude · GO', 'Veredicto GO.\nSmoke STG: GO, 8 de 8 areas pasan.'),
        record('r3', 'Mi smoke de release', 'Revisado a mano'), // Edited by the user.
      ],
    }));
  });

  it('become GO W/C when their summary says GO WITH CAVEATS, with their records, unless edited by hand', () => {
    const { automations, runs } = new Store(file).getState();
    expect(automations.map((a) => a.verdict)).toEqual(['GO W/C', 'GO', 'GO W/C']);
    const byId = new Map(runs.map((r) => [r.id, r]));
    expect(byId.get('r1')).toMatchObject({ title: 'Smoke STG con Claude · GO W/C', result: 'passed' });
    expect(byId.get('r1')!.notes).toMatch(/^Veredicto GO W\/C\.\n/);
    expect(byId.get('r2')).toMatchObject({ title: 'Smoke STG con Claude · GO', notes: 'Veredicto GO.\nSmoke STG: GO, 8 de 8 areas pasan.' });
    expect(byId.get('r3')).toMatchObject({ title: 'Mi smoke de release', notes: 'Revisado a mano' });
  });
});

describe('A verdict this version does not know', () => {
  it('is read as none, so a teammate on a newer app is not an unreadable file', () => {
    const parsed = storedAutomationSchema.safeParse({
      id: 'x', kind: 'smoke', target: 'QA', title: 'Smoke', env: 'QA', startedAt: 1, finishedAt: 2, verdict: 'GO MAYBE', summary: '', details: null, runId: null, pid: null, logFile: '', lang: 'es',
    });
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data!.verdict).toBeNull();
  });
});
