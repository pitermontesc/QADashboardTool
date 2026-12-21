import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PerfOutcome } from '../src/server/perfCheck';
import type { ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract: the app says when it starts and stops having work in progress, so that the desktop app keeps
 * the Mac awake meanwhile (a sleep cancelled a whole Check all on 2026-12-21). It says it once per change,
 * and says it again when the work ends, also when the work was a line of performance checks.
 */
const scenario = (title: string, plan: string): ScenarioInput => ({
  module: 'Parts', title, priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
  testData: '', load: '', sla: '', coverage: 'scripted', script: `performance/x/${plan}.jmx`, notes: '',
});
const good: PerfOutcome = { ok: true, calls: [{ name: 'GET /api/parts/', times: 8, failed: 0, medianMs: 150, maxMs: 200, referenceMs: 160, kb: 2, why: '' }] };

describe('keeping the Mac awake', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => close?.());

  it('is busy from the first check to the end of the last one in line, and says each change once', async () => {
    const changes: boolean[] = [];
    let finish: (outcome: PerfOutcome) => void = () => {};
    const srv = await startServer({
      busyCheckMs: 10,
      onBusyChange: (busy) => changes.push(busy),
      perfCheck: () => ({ done: new Promise((resolve) => (finish = resolve)), stop: () => finish({ problem: 'failed' }) }),
    });
    close = srv.close;
    const a = (await srv.call('POST', '/api/scenarios', scenario('A', 'plan-a'))).body.id;
    const b = (await srv.call('POST', '/api/scenarios', scenario('B', 'plan-b'))).body.id;

    await new Promise((r) => setTimeout(r, 50));
    expect(changes).toEqual([]);

    await srv.call('POST', '/api/scenario-checks', { ids: [a, b] });
    await vi.waitFor(() => expect(changes).toEqual([true]));
    finish(good);
    // The second one still runs: no change yet.
    await vi.waitFor(async () => expect((await srv.call('GET', '/api/state')).body.perf.running?.scenarioId).toBe(b));
    await new Promise((r) => setTimeout(r, 50));
    expect(changes).toEqual([true]);
    finish(good);
    await vi.waitFor(() => expect(changes).toEqual([true, false]));
  });
});
