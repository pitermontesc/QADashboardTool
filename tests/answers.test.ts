import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptAnswer, answerChanges, answerDiff, seeAnswers, type AnswersData, type AnswersSeen } from '../src/server/answers';
import { readPerfResult, type PerfOutcome } from '../src/server/perfCheck';
import type { CallChecker } from '../src/server/callCheck';
import type { AnswerShape, PerfCall, PerfSite, Scenario, ScenarioInput } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.47.0): the app's answers change from one version to the next too, and a script that reads a field
 * that is gone fails. Each 1-user check says the shape of each call's answers that went well: each field's path and
 * JSON types, never a value, and the words of the plan that read it. The first shape seen of a call on a site is the
 * accepted one. A later one that differs is listed for the QA: the fields gone, new or with another type, and the
 * ones the script reads. A field under an empty list or a null object is not gone (nothing is known), and null is
 * not a type change. Nothing changes until the QA accepts the new answer; an answer back to the accepted shape
 * leaves the list by itself. Each site keeps its own.
 */
const shape = (extra: AnswerShape = {}): AnswerShape => ({
  $: 'object', '$.items': 'array', '$.items[]': 'object', '$.items[].id': 'number', '$.items[].partNumber': 'string', '$.total': 'number', ...extra,
});
const without = (s: AnswerShape, ...paths: string[]): AnswerShape => Object.fromEntries(Object.entries(s).filter(([p]) => !paths.includes(p)));

describe('what changed in an answer', () => {
  it('lists the fields gone, the new ones and the ones with another type', () => {
    const seen = { ...without(shape(), '$.items[].partNumber'), '$.items[].number': 'string', '$.total': 'string' };
    expect(answerDiff(shape(), seen)).toEqual({
      gone: ['$.items[].partNumber'], added: ['$.items[].number'], retyped: [{ path: '$.total', was: 'number', now: 'string' }],
    });
    expect(answerDiff(shape(), shape())).toEqual({ gone: [], added: [], retyped: [] });
  });

  it('knows nothing of the fields of an empty list or a null object, and null is no type change', () => {
    const empty = without(shape(), '$.items[]', '$.items[].id', '$.items[].partNumber');
    expect(answerDiff(shape(), empty)).toEqual({ gone: [], added: [], retyped: [] });
    const withDriver = shape({ '$.driver': 'object', '$.driver.name': 'string' });
    expect(answerDiff(withDriver, shape({ '$.driver': 'null' }))).toEqual({ gone: [], added: [], retyped: [] });
    expect(answerDiff(shape({ '$.notes': 'string' }), shape({ '$.notes': 'null' }))).toEqual({ gone: [], added: [], retyped: [] });
    // A field gone with its object is said once: the object.
    expect(answerDiff(withDriver, shape()).gone).toEqual(['$.driver']);
  });

  it('counts only type changes when an answer had too many fields to list them all', () => {
    const big = Object.fromEntries([['$', 'object'], ...Array.from({ length: 300 }, (_, i) => [`$.f${i}`, 'number'])]);
    const seen = { ...without(big, '$.f1'), '$.f2': 'string' };
    expect(answerDiff(big, seen)).toEqual({ gone: [], added: [], retyped: [{ path: '$.f2', was: 'number', now: 'string' }] });
  });
});

describe('the answers waiting for the QA', () => {
  const empty: AnswersData = { accepted: [], changed: [] };
  const scenario = (id: string): Scenario => ({
    id, module: 'Parts', title: id, priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [], testData: '', load: '', sla: '',
    coverage: 'scripted', script: `performance/parts/${id}.jmx`, notes: '', lang: 'en', translations: {}, createdAt: 0, updatedAt: 0,
  });
  const seen = (s: AnswerShape, reads: string[] = ['items', 'partNumber']): AnswersSeen => ({ 'GET /api/parts/': { shape: s, reads } });
  const renamed = { ...without(shape(), '$.items[].partNumber'), '$.items[].number': 'string' };

  it('start with the first answer seen, and list one that differs, with the fields the script reads', () => {
    let data = seeAnswers(empty, 'test', 'p1', seen(shape()), 1);
    expect(answerChanges(data, [scenario('p1')])).toEqual([]);
    data = seeAnswers(data, 'test', 'p1', seen(renamed), 2);
    expect(answerChanges(data, [scenario('p1')])).toEqual([{
      scenarioId: 'p1', site: 'test', call: 'GET /api/parts/', at: 2, gone: ['$.items[].partNumber'], added: ['$.items[].number'], retyped: [],
      read: ['$.items[].partNumber'], script: 'performance/parts/p1.jmx',
    }]);
    // The script does not read it: nothing for the script to change.
    expect(answerChanges(seeAnswers(data, 'test', 'p1', seen(renamed, ['id']), 3), [scenario('p1')])[0]?.read).toEqual([]);
  });

  it('leave the list when the answer is back to the accepted shape, or once accepted', () => {
    let data = seeAnswers(seeAnswers(empty, 'test', 'p1', seen(shape()), 1), 'test', 'p1', seen(renamed), 2);
    expect(answerChanges(seeAnswers(data, 'test', 'p1', seen(shape()), 3), [scenario('p1')])).toEqual([]);
    data = acceptAnswer(data, { site: 'test', scenarioId: 'p1', call: 'GET /api/parts/' })!;
    expect(answerChanges(data, [scenario('p1')])).toEqual([]);
    expect(answerChanges(seeAnswers(data, 'test', 'p1', seen(renamed), 4), [scenario('p1')])).toEqual([]);
    expect(answerChanges(seeAnswers(data, 'test', 'p1', seen(shape()), 5), [scenario('p1')])).toHaveLength(1);
    expect(acceptAnswer(data, { site: 'stage', scenarioId: 'p1', call: 'GET /api/parts/' })).toBeNull();
  });

  it('keep each site apart, and leave out scenarios that no longer exist', () => {
    let data = seeAnswers(seeAnswers(empty, 'test', 'p1', seen(shape()), 1), 'stage', 'p1', seen(renamed), 2);
    expect(answerChanges(data, [scenario('p1')])).toEqual([]);
    data = seeAnswers(data, 'stage', 'p1', seen(shape()), 3);
    expect(answerChanges(data, [scenario('p1')]).map((c) => c.site)).toEqual(['stage']);
    expect(answerChanges(data, [scenario('p2')])).toEqual([]);
  });
});

describe("the check's answer shapes", () => {
  const call = (name: string, extra: object = {}) => ({ name, group: false, times: 2, failed: 0, medianMs: 100, maxMs: 120, referenceMs: null, kb: 1, why: '', ...extra });

  it('come apart from the calls, without the sign-in and only where the script said them', () => {
    const out = JSON.stringify({
      ok: true,
      plans: [
        { name: 'login', ok: true, problem: '', calls: [call('GET /api/user-settings/', { shape: { $: 'object' }, reads: [] })] },
        { name: 'part-list', ok: true, problem: '', calls: [
          call('[login] POST /auth/token', { shape: { $: 'object', '$.access_token': 'string' }, reads: ['access_token'] }),
          call('GET /api/parts/', { shape: shape(), reads: ['items'] }),
          call('GET /api/part-types/'),
        ] },
      ],
    });
    const outcome = readPerfResult('part-list', out);
    expect(outcome).toMatchObject({ ok: true, answers: { 'GET /api/parts/': { shape: shape(), reads: ['items'] } } });
    if ('problem' in outcome) throw new Error('not read');
    expect(Object.keys(outcome.answers ?? {})).toEqual(['GET /api/parts/']);
    expect(outcome.calls.map((c) => Object.keys(c))).toEqual([Object.keys(call('')).filter((k) => k !== 'group'), Object.keys(call('')).filter((k) => k !== 'group')]);
  });

  it('are absent with a check.py from before v1.47.0', () => {
    const out = JSON.stringify({ ok: true, plans: [{ name: 'part-list', ok: true, problem: '', calls: [call('GET /api/parts/')] }] });
    expect(readPerfResult('part-list', out)).not.toHaveProperty('answers');
  });
});

describe('answers that changed (API)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let next: AnswersSeen;
  const noCalls: CallChecker = { check: async () => ({ problem: 'no-folder', message: '' }), apply: async () => ({ problem: 'no-folder', message: '' }) };
  const call: PerfCall = { name: 'GET /api/parts/', times: 2, failed: 0, medianMs: 100, maxMs: 120, referenceMs: null, kb: 1, why: '' };
  beforeEach(async () => {
    next = { 'GET /api/parts/': { shape: shape(), reads: ['partNumber'] } };
    srv = await startServer({
      callCheck: noCalls,
      perfCheck: () => ({ done: Promise.resolve<PerfOutcome>({ ok: true, calls: [call], answers: next }), stop: () => undefined }),
    });
  });
  afterEach(() => srv.close());
  const input: ScenarioInput = {
    module: 'Parts', title: 'Open the part list', priority: 'critical', kind: 'read', goal: '', preconditions: '', steps: [], requests: [],
    testData: '', load: '', sla: '', coverage: 'scripted', script: 'performance/parts/part-list.jmx', notes: '', lang: 'en',
  };
  const perf = async () => (await srv.call('GET', '/api/state')).body.perf;
  const checkOn = async (id: string, site: PerfSite) => {
    const before = (await perf()).checks[id]?.finishedAt ?? 0;
    expect((await srv.call('POST', '/api/scenario-checks', { ids: [id], site })).status).toBe(202);
    await vi.waitFor(async () => expect((await perf()).checks[id]?.finishedAt ?? 0).toBeGreaterThan(before));
    await vi.waitFor(async () => expect((await perf()).running).toBeNull());
  };

  it('lists an answer that changed, until the QA accepts it; each site apart', async () => {
    const id = (await srv.call('POST', '/api/scenarios', input)).body.id as string;
    await checkOn(id, 'test');
    expect((await perf()).answers).toEqual([]);
    next = { 'GET /api/parts/': { shape: { ...without(shape(), '$.items[].partNumber'), '$.items[].number': 'string' }, reads: ['partNumber'] } };
    await new Promise((r) => setTimeout(r, 5));
    await checkOn(id, 'test');
    expect((await perf()).answers).toMatchObject([{ scenarioId: id, site: 'test', call: 'GET /api/parts/', gone: ['$.items[].partNumber'], read: ['$.items[].partNumber'] }]);
    // Stage sees it for the first time: its own accepted shape.
    await new Promise((r) => setTimeout(r, 5));
    await checkOn(id, 'stage');
    expect((await perf()).answers).toHaveLength(1);

    expect((await srv.call('POST', '/api/scenario-answers/accept', { scenarioId: id, site: 'stage', call: 'GET /api/parts/' })).status).toBe(404);
    const accepted = await srv.call('POST', '/api/scenario-answers/accept', { scenarioId: id, site: 'test', call: 'GET /api/parts/' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.answers).toEqual([]);
    await new Promise((r) => setTimeout(r, 5));
    await checkOn(id, 'test');
    expect((await perf()).answers).toEqual([]);
  });

  it('refuses an accept that is not one', async () => {
    expect((await srv.call('POST', '/api/scenario-answers/accept', { scenarioId: 'x', site: 'prod', call: 'GET /api/x' })).status).toBe(400);
    expect((await srv.call('POST', '/api/scenario-answers/accept', { scenarioId: 'x', site: 'test', call: '' })).status).toBe(400);
  });
});
