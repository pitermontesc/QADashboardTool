import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Store } from '../src/server/store';
import { automationDetailsSchema, storedAutomationSchema } from '../src/server/schemas';
import { previousSmoke, smokeChanges } from '../src/shared/smokeChanges';
import type { Automation, AutomationDetails, ReportModule } from '../src/shared/types';
import type { ClaudeJob } from '../src/server/claudeRunner';
import { startServer } from './helpers';

/**
 * Contract (v1.25.0): a module that works but has a caveat is reported as status "warning" and kept
 * as passed with `warning: true`; reports from before (passed, notes opening with WARN) read the same
 * way. Each smoke is compared with the previous smoke on the same site that has modules: its bundle,
 * the modules whose state changed, appeared or went away, and the ones still with a warning.
 */
const module = (name: string, status: string, extra: Record<string, unknown> = {}) => ({ name, status, ...extra });
const parseModules = (modules: unknown[]): ReportModule[] => automationDetailsSchema.parse({ modules }).modules;

describe('A module with a caveat', () => {
  it('is read from "warning" and its spellings as passed with a warning', () => {
    const read = parseModules([
      module('Assets', 'warning'),
      module('Parts', 'Passed with warnings'),
      module('Reports', 'WARN'),
      module('Login', 'passed'),
      module('Admin', 'failed', { warning: true }),
    ]);
    expect(read.map((m) => [m.name, m.status, m.warning])).toEqual([
      ['Assets', 'passed', true],
      ['Parts', 'passed', true],
      ['Reports', 'passed', true],
      ['Login', 'passed', false],
      // A failed module is failed: no caveat on top.
      ['Admin', 'failed', false],
    ]);
  });

  it('in a report from before v1.25.0 is the passed module whose notes open with WARN', () => {
    const stored = storedAutomationSchema.parse({
      id: 'x', kind: 'smoke', target: 'STG', title: 'Smoke', env: 'STG', startedAt: 1, finishedAt: 2, verdict: 'GO W/C', summary: '',
      details: {
        build: '', notes: '', bugs: [], jiraComment: null,
        modules: [
          module('9. Assets', 'passed', { notes: 'WARN: el detalle tarda 9 s' }),
          module('3. Work Orders', 'passed', { notes: 'WARN (cosmetico, pre-existente): icono desalineado' }),
          module('2. Navegacion', 'passed', { notes: 'Los 21 items abren; no warnings' }),
          // Saved by v1.25.0 with no caveat: its notes do not turn it into one.
          module('5. Reports', 'passed', { warning: false, notes: 'WARN: revisado y descartado a mano' }),
        ],
      },
      runId: null, pid: null, logFile: '', lang: 'es',
    });
    expect(stored.details!.modules.map((m) => m.warning)).toEqual([true, true, false, false]);
  });

  it('in a data file from before v1.25.0 reads the same when the app opens, in the report and its translation', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'qa-warn-')), 'qa-tests.json');
    const old = (notes: string) => ({ name: '9. Assets', status: 'passed', minutes: 1, notes, steps: [] });
    writeFileSync(file, JSON.stringify({
      settings: { language: 'es' }, runs: [],
      automations: [{
        id: 'a1', kind: 'smoke', target: 'STG', env: 'STG', title: 'Smoke STG', startedAt: 1, finishedAt: 2, verdict: 'GO W/C', summary: '', link: '',
        details: { build: '', notes: '', bugs: [], jiraComment: null, modules: [old('WARN: detalle lento'), { ...old('Todo bien'), name: '10. Parts' }] },
        runId: null, pid: null, logFile: '', lang: 'es', dryRun: false, site: 'stg',
        // The translation's notes lost the WARN tag: the original decides.
        translations: { en: { summary: '', details: { build: '', notes: '', bugs: [], jiraComment: null, modules: [old('Slow detail'), { ...old('All good'), name: '10. Parts' }] } } },
      }],
    }));
    const [a] = new Store(file).getState().automations;
    expect(a!.details!.modules.map((m) => m.warning)).toEqual([true, false]);
    expect(a!.translations.en!.details!.modules.map((m) => m.warning)).toEqual([true, false]);
  });

  it('is asked of Claude, and a smoke that reports one keeps it', async () => {
    const jobs: ClaudeJob[] = [];
    const srv = await startServer({
      launchClaude: async (job) => {
        jobs.push(job);
        return { pid: null, logFile: '', stop: () => undefined };
      },
    });
    try {
      const { body: smoke } = await srv.call('POST', '/api/smoke', { site: 'stg' });
      expect(jobs[0]!.prompt).toContain('un modulo que funciona pero tiene un aviso que revisar (un WARN) es warning, nunca passed');
      const { status, body } = await srv.call('POST', `/api/automation/${smoke.id}/result`, {
        verdict: 'GO W/C', summary: 'GO WITH CAVEATS',
        details: { build: 'main-B.js', modules: [module('Assets', 'warning', { notes: 'Slow detail' }), module('Parts', 'passed')] },
      });
      expect(status).toBe(200);
      expect(body.details.modules.map((m: ReportModule) => [m.status, m.warning])).toEqual([['passed', true], ['passed', false]]);
    } finally {
      await srv.close();
    }
  });
});

const smoke = (id: string, startedAt: number, extra: Partial<Automation> = {}): Automation => ({
  id, kind: 'smoke', target: 'STG', title: 'Smoke STG', env: 'STG', startedAt, finishedAt: startedAt + 10, verdict: 'GO', summary: '', link: '',
  details: { build: '', notes: '', bugs: [], jiraComment: null, modules: [{ name: 'Login', status: 'passed', warning: false, minutes: null, notes: '', steps: [] }] },
  runId: null, pid: null, logFile: '', lang: 'es', translations: {}, dryRun: false, fullCoverage: false, site: 'stg', ticketType: '', queued: null,
  ...extra,
});

describe('The previous smoke', () => {
  const current = smoke('now', 1000);

  it('is the latest one on the same site that finished having tested something, before this one started', () => {
    const runs = [
      smoke('old', 100),
      smoke('prev', 500),
      smoke('blocked', 800, { verdict: 'BLOCKED', details: null }),
      // BLOCKED with its areas listed as skipped: it tested nothing.
      smoke('skippedAll', 850, { verdict: 'BLOCKED', details: { build: '', notes: '', bugs: [], jiraComment: null, modules: [
        { name: 'Login', status: 'blocked', warning: false, minutes: null, notes: '', steps: [] },
        { name: 'Reports', status: 'skipped', warning: false, minutes: null, notes: '', steps: [] },
      ] } }),
      smoke('qa', 900, { site: 'qa', target: 'QA' }),
      smoke('running', 950, { finishedAt: null }),
      smoke('later', 2000),
      { ...smoke('orch', 990), kind: 'orchestrator' as const },
      current,
    ];
    expect(previousSmoke(current, runs)?.id).toBe('prev');
  });

  it('matches runs from before sites by their target, and there is none for the first smoke', () => {
    expect(previousSmoke(current, [smoke('legacy', 400, { site: '' }), current])?.id).toBe('legacy');
    expect(previousSmoke(current, [smoke('legacyQA', 400, { site: '', target: 'QA' }), current])).toBeNull();
    expect(previousSmoke({ ...current, kind: 'regression' }, [smoke('prev', 500)])).toBeNull();
  });
});

describe('Changes since the previous smoke', () => {
  const details = (build: string, modules: unknown[]): AutomationDetails => automationDetailsSchema.parse({ build, modules }) as AutomationDetails;
  const before = details('no especificado (bundle main-3CRSBYLP.js)', [
    module('1. Login + Dashboard', 'passed', { notes: 'WARN: SSO tardo 90 s' }),
    module('2. Navigation', 'passed'),
    module('3. Work Orders', 'failed'),
    module('6. Reports', 'warning'),
    module('9. Assets', 'warning'),
    module('Tools', 'passed'),
  ]);
  const after = details('bundle main-GVZUW3QC.js', [
    module('1. Login + Dashboard', 'warning'),
    module('2. Navegación', 'passed'),
    module('3. Work Orders', 'passed'),
    module('6. Reports', 'passed'),
    module('9. Assets', 'warning'),
    module('10. Parts', 'warning'),
  ]);
  const previous = smoke('prev', 500);

  it('names the bundle of each, the modules whose state changed, appeared or went away, and the caveats that stay', () => {
    const changes = smokeChanges(after, before, previous);
    expect(changes.previous).toBe(previous);
    expect(changes.build).toEqual({ before: 'main-3CRSBYLP.js', after: 'main-GVZUW3QC.js' });
    expect(changes.changed).toEqual([
      { name: '3. Work Orders', before: 'failed', after: 'passed' },
      { name: '6. Reports', before: 'warning', after: 'passed' },
      { name: '10. Parts', before: null, after: 'warning' },
      { name: 'Tools', before: 'passed', after: null },
    ]);
    // "Navigation" and "Navegación" are module 2 both times: no change.
    expect(changes.stillWarning).toEqual(['1. Login + Dashboard', '9. Assets']);
  });

  it('is empty when nothing changed, and keeps a build that names no bundle as written', () => {
    const same = details('v1.7.1', [module('Login', 'passed')]);
    expect(smokeChanges(same, same, previous)).toMatchObject({ build: { before: 'v1.7.1', after: 'v1.7.1' }, changed: [], stillWarning: [] });
  });
});

describe('Changes since the previous smoke, through the app', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer({ launchClaude: async () => ({ pid: null, logFile: '', stop: () => undefined }) });
  });
  afterAll(() => srv.close());

  it('the assistant sees which modules have a caveat', async () => {
    const { body: run } = await srv.call('POST', '/api/smoke', { site: 'stg' });
    await srv.call('POST', `/api/automation/${run.id}/result`, {
      verdict: 'GO W/C', summary: 'GO WITH CAVEATS', details: { modules: [module('Assets', 'warning', { notes: 'Detail takes 9 s' }), module('Parts', 'passed')] },
    });
    const { assistantContext } = await import('../src/server/assistant');
    const context = assistantContext((await srv.call('GET', '/api/state')).body);
    const report = context.claudeRuns.find((r: { automationId: string }) => r.automationId === run.id)!;
    expect(report.modules.map((m: { name: string; status: string; warning?: string }) => [m.name, m.status, m.warning])).toEqual([
      ['Assets', 'warning', 'Detail takes 9 s'],
      ['Parts', 'passed', undefined],
    ]);
  });
});
