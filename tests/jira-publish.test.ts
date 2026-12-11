import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readJiraSteps } from '../src/server/schemas';
import type { ClaudeJob } from '../src/server/claudeRunner';
import { startServer } from './helpers';

/**
 * Contract (v1.24.0): in an unattended run the Jira tool's writes wait for an approval nobody can
 * give, so the orchestrator does every Jira step through the dashboard with the QA's Jira token:
 * - launching it assigns the ticket to the tester (the QA's click is the approval) and tells Claude
 *   who had it before; if Jira fails, the run still starts and Claude is told to prepare the assignment;
 * - Claude prepares the comment and the steps after it (transitions, assignments, new issues such as
 *   the TC board items, which may refer to each other as `$name`), only on its ticket and project;
 *   (v1.25.1) a transition or assignment may go to an issue that already exists, such as the [TC]
 *   items of an earlier run, and is made only if Jira shows it linked to the ticket;
 * - (v1.25.1) on every ticket, Claude is told the [TC] item cycle and who the TC executor is; when the
 *   ticket passes, each [TC] item made by this run or an earlier one of the same ticket goes to On Develop
 *   and to the executor: the dashboard adds those steps if Claude left them out.
 * - one click publishes the comment and then each step in order; the first that fails stops it and
 *   says why, and publishing again goes on from there without repeating what was done.
 */

const TESTER = { name: 'Ana Ríos', accountId: '712020:ana' };
const DEV = { displayName: 'Carlos Vega', accountId: '712020:carlos' };

/** Simulated Jira that records every write. */
function fakeJira() {
  const writes: string[] = [];
  const state = {
    status: new Map<string, string>([['AVM-101', 'On Develop']]),
    assignee: new Map<string, { displayName: string; accountId: string } | null>([['AVM-101', DEV]]),
    /** Transitions Jira offers by status: [id, name, target status]. */
    offers: {
      'On Develop': [['81', 'Pass QA', 'Passed QA'], ['21', 'Back to dev', 'In Progress']],
      'In Progress': [['61', 'Send to QA', 'On Develop']],
      'To Do': [['21', 'Start', 'In Progress']],
    } as Record<string, string[][]>,
    next: 300,
    failLinks: false,
    failAssign: false,
    /** Issues each issue is linked to, either way. */
    links: new Map<string, string[]>(),
  };
  const link = (a: string, b: string) => {
    state.links.set(a, [...(state.links.get(a) ?? []), b]);
    state.links.set(b, [...(state.links.get(b) ?? []), a]);
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const issue = /^\/rest\/api\/2\/issue\/([^/]+)/.exec(url.pathname)?.[1];
    const key = issue && decodeURIComponent(issue);
    if (url.pathname === '/rest/api/3/search/jql') {
      return Response.json({ issues: [{ key: 'AVM-101', fields: { summary: 'Work order totals', status: { name: 'On Develop' }, issuetype: { name: 'Story' } } }] });
    }
    if (method !== 'GET') writes.push(`${method} ${url.pathname} ${JSON.stringify(body ?? {})}`);
    if (method === 'POST' && url.pathname.endsWith('/comment')) return Response.json({ id: '10042' }, { status: 201 });
    if (method === 'POST' && url.pathname === '/rest/api/2/issue') {
      const made = `AVM-${state.next++}`;
      state.status.set(made, 'To Do');
      if (body.fields.assignee) state.assignee.set(made, { displayName: '', accountId: body.fields.assignee.accountId });
      return Response.json({ key: made }, { status: 201 });
    }
    if (method === 'POST' && url.pathname === '/rest/api/2/issueLink') {
      if (state.failLinks) return Response.json({ errorMessages: ['No link issue permission'] }, { status: 400 });
      link(body.inwardIssue.key, body.outwardIssue.key);
      return new Response(null, { status: 201 });
    }
    if (key && url.pathname.endsWith('/assignee')) {
      if (state.failAssign) return Response.json({ errorMessages: ['You cannot assign'] }, { status: 400 });
      state.assignee.set(key, { displayName: '', accountId: body.accountId });
      return new Response(null, { status: 204 });
    }
    if (key && url.pathname.endsWith('/transitions')) {
      const offers = state.offers[state.status.get(key) ?? ''] ?? [];
      if (method === 'GET') return Response.json({ transitions: offers.map(([id, name, to]) => ({ id, name, to: { name: to } })) });
      const chosen = offers.find(([id]) => id === body.transition.id);
      if (!chosen) return Response.json({ errorMessages: ['Transition not valid'] }, { status: 400 });
      state.status.set(key, chosen[2]!);
      return new Response(null, { status: 204 });
    }
    if (key && method === 'PUT') return new Response(null, { status: 204 });
    if (key && method === 'GET') {
      const issuelinks = (state.links.get(key) ?? []).map((other) => ({ type: { name: 'Relates' }, outwardIssue: { key: other } }));
      return Response.json({ key, fields: { status: { name: state.status.get(key) ?? '' }, assignee: state.assignee.get(key) ?? null, issuelinks } });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl, writes, state, link };
}

describe('Steps Claude prepares for Jira', () => {
  const create = { op: 'create', ref: '$tc1', project: 'AVM', issueType: 'Tests', summary: '[TC] AVM-101 Totals' };

  it('keeps those on the ticket, issues made by earlier steps and existing issues of its project; lists the rest', () => {
    const { steps, skippedSteps } = readJiraSteps(
      [
        { op: 'transition', key: 'AVM-101', to: '81' },
        create,
        { op: 'transition', key: '$tc1', to: 'In Progress' },
        { op: 'assign', key: 'OPS-7', accountId: DEV.accountId }, // Another project.
        { ...create, ref: '$tc2', project: 'OPS' }, // Another project.
        { op: 'transition', key: '$tc9', to: 'Done' }, // Never created.
        { ...create, ref: '$tc3', relatesTo: 'AVM-5' }, // Linked elsewhere.
        { ...create }, // Same ref again.
        { op: 'delete', key: 'AVM-101' }, // Not a step the app makes.
        { op: 'create', ref: '$tc4', project: 'AVM', issueType: 'Tests', summary: 'x', fields: { priority: 'High' } }, // Only custom fields.
        // A [TC] item an earlier run created: publishing checks it is linked to the ticket.
        { op: 'transition', key: 'AVM-250', to: 'On Develop' },
        { op: 'assign', key: 'AVM-250', accountId: DEV.accountId },
      ],
      'AVM-101',
    );
    expect(steps.map((s) => (s.op === 'create' ? `create ${s.ref}` : `${s.op} ${s.key}`))).toEqual([
      'transition AVM-101', 'create $tc1', 'transition $tc1', 'transition AVM-250', 'assign AVM-250',
    ]);
    expect(steps.every((s) => !s.done && s.result === '' && s.error === '')).toBe(true);
    expect(skippedSteps).toHaveLength(7);
    expect(skippedSteps[0]).toBe('#4 (assign): changes OPS-7, which is not in project AVM');
    expect(skippedSteps[1]).toMatch(/^#5 \(create\): creates in project OPS/);
    expect(skippedSteps[2]).toBe('#6 (transition): changes $tc9, which no earlier step creates');
    expect(skippedSteps[3]).toMatch(/^#7 \(create\): links to AVM-5/);
    expect(skippedSteps[4]).toMatch(/^#8 \(create\): \$tc1 is already used/);
    expect(skippedSteps[5]).toMatch(/^#9: /);
    expect(skippedSteps[6]).toMatch(/^#10: fields/);
  });
});

describe('The orchestrator does every Jira step through the dashboard', () => {
  const jira = fakeJira();
  const jobs: ClaudeJob[] = [];
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer({
      fetchImpl: jira.fetchImpl,
      launchClaude: async (job) => {
        jobs.push(job);
        return { pid: null, logFile: '', stop: () => undefined };
      },
    });
    writeFileSync(srv.profileFile, JSON.stringify({ tester: TESTER }));
    await srv.call('PUT', '/api/jira/config', { site: 'https://example.atlassian.net', email: 'qa@example.com', jql: '', token: 'x' });
    await srv.call('POST', '/api/jira/refresh', {});
  });
  afterAll(() => srv.close());
  beforeEach(async () => {
    await srv.reset();
    jira.writes.length = 0;
    Object.assign(jira.state, { failLinks: false, failAssign: false, next: 300 });
    jira.state.links.clear();
    writeFileSync(srv.profileFile, JSON.stringify({ tester: TESTER }));
    jira.state.status.set('AVM-101', 'On Develop');
    jira.state.assignee.set('AVM-101', DEV);
  });

  const launch = async () => {
    const { body } = await srv.call('POST', '/api/orchestrator/AVM-101', {});
    return { id: body.id as string, prompt: jobs.at(-1)!.prompt };
  };
  const report = (id: string, steps: unknown[]) =>
    srv.call('POST', `/api/automation/${id}/result`, { verdict: 'PASSED', summary: 'OK', details: { jiraComment: { key: 'AVM-101', body: '**QA Verdict: PASSED**', steps } } });

  it('launching assigns the ticket to the tester and tells Claude who had it, and to prepare the writes', async () => {
    const { prompt } = await launch();
    expect(jira.writes).toEqual([`PUT /rest/api/2/issue/AVM-101/assignee {"accountId":"${TESTER.accountId}"}`]);
    expect(prompt).toContain(`El dashboard asigno AVM-101 al tester, ${TESTER.name} (${TESTER.accountId}), antes de lanzarte`);
    expect(prompt).toContain(`Antes lo tenia ${DEV.displayName} (${DEV.accountId})`);
    expect(prompt).toContain('no las llames');
    expect(prompt).toContain('details.jiraComment.steps');
    expect(prompt).toContain('los issues que ya existen enlazados a AVM-101, como los items [TC] de una corrida anterior');
    expect(prompt).not.toContain("'");
  });

  it('if Jira cannot assign it, the run still starts and Claude prepares the assignment as the first step', async () => {
    jira.state.failAssign = true;
    const { id, prompt } = await launch();
    expect(id).toBeTruthy();
    expect(prompt).toMatch(/El dashboard no pudo asignar AVM-101 al tester \(Jira responded 400: You cannot assign\): pon \{op: assign/);
  });

  it('a ticket already assigned to the tester is not assigned again', async () => {
    jira.state.assignee.set('AVM-101', { displayName: TESTER.name, accountId: TESTER.accountId });
    const { prompt } = await launch();
    expect(jira.writes).toEqual([]);
    expect(prompt).toContain('ya estaba asignado al tester');
  });

  it('one click posts the comment, then every step in order, with new issues referred to by name', async () => {
    const { id } = await launch();
    jira.writes.length = 0;
    await report(id, [
      { op: 'transition', key: 'AVM-101', to: 'Passed QA' },
      { op: 'assign', key: 'AVM-101', accountId: DEV.accountId, name: DEV.displayName },
      {
        op: 'create', ref: '$tc1', project: 'AVM', issueType: 'Tests', summary: '[TC] AVM-101 Totals', description: 'testomat.io TC: https://app.testomat.io/t/1',
        assignee: TESTER.accountId, fields: { customfield_10020: 77 }, relatesTo: 'AVM-101',
      },
      { op: 'transition', key: '$tc1', to: '21' },
    ]);
    const { status, body } = await srv.call('POST', `/api/automation/${id}/jira-publish`, {});
    expect(status).toBe(200);
    expect(jira.writes).toEqual([
      'POST /rest/api/2/issue/AVM-101/comment {"body":"*QA Verdict: PASSED*"}',
      'POST /rest/api/2/issue/AVM-101/transitions {"transition":{"id":"81"}}',
      `PUT /rest/api/2/issue/AVM-101/assignee {"accountId":"${DEV.accountId}"}`,
      `POST /rest/api/2/issue {"fields":{"project":{"key":"AVM"},"issuetype":{"name":"Tests"},"summary":"[TC] AVM-101 Totals","description":"testomat.io TC: https://app.testomat.io/t/1","assignee":{"accountId":"${TESTER.accountId}"},"customfield_10020":77}}`,
      'PUT /rest/api/2/issue/AVM-300 {"fields":{"description":"testomat.io TC: https://app.testomat.io/t/1"}}',
      'POST /rest/api/2/issueLink {"type":{"name":"Relates"},"inwardIssue":{"key":"AVM-300"},"outwardIssue":{"key":"AVM-101"}}',
      'POST /rest/api/2/issue/AVM-300/transitions {"transition":{"id":"21"}}',
    ]);
    const comment = body.details.jiraComment;
    expect(comment.posted).toBe(true);
    expect(comment.steps.map((s: { done: boolean; result: string }) => [s.done, s.result])).toEqual([[true, 'Passed QA'], [true, DEV.displayName], [true, 'AVM-300'], [true, 'In Progress']]);
    expect((await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).status).toBe(409);
  });

  it('stops at the step that fails, says why, and goes on from there without repeating what was done', async () => {
    const { id } = await launch();
    jira.writes.length = 0;
    jira.state.failLinks = true;
    await report(id, [
      { op: 'create', ref: '$tc1', project: 'AVM', issueType: 'Tests', summary: '[TC] AVM-101 Totals', relatesTo: 'AVM-101' },
      { op: 'transition', key: 'AVM-101', to: 'Released' }, // Not offered.
      { op: 'assign', key: 'AVM-101', accountId: DEV.accountId },
    ]);
    let comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
    expect(comment.posted).toBe(true);
    expect(comment.steps[0]).toMatchObject({ done: false, result: 'AVM-300' });
    expect(comment.steps[0].error).toMatch(/No link issue permission/);
    expect(comment.steps.slice(1).every((s: { done: boolean; error: string }) => !s.done && !s.error)).toBe(true);

    jira.state.failLinks = false;
    jira.writes.length = 0;
    comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
    // Not commented or created again: only the link, then the next step, which Jira does not offer.
    expect(jira.writes).toEqual(['POST /rest/api/2/issueLink {"type":{"name":"Relates"},"inwardIssue":{"key":"AVM-300"},"outwardIssue":{"key":"AVM-101"}}']);
    expect(comment.steps[0]).toMatchObject({ done: true, result: 'AVM-300', error: '' });
    expect(comment.steps[1].error).toMatch(/Jira does not offer "Released" on AVM-101 now \(it is in On Develop\); it offers: Pass QA → Passed QA, Back to dev → In Progress/);
    expect(comment.steps[2].done).toBe(false);
  });

  it('a transition to the status the ticket is already in does nothing', async () => {
    const { id } = await launch();
    jira.writes.length = 0;
    await report(id, [{ op: 'transition', key: 'AVM-101', to: 'on develop' }]);
    const comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
    expect(comment.steps[0]).toMatchObject({ done: true, result: 'On Develop' });
    expect(jira.writes.filter((w) => w.includes('/transitions'))).toEqual([]);
  });

  const EXECUTOR = { displayName: 'Paulo Soto', accountId: '712020:paulo' };

  it('a retest moves the [TC] items an earlier run created and assigns them to the TC executor', async () => {
    // The first run (FAILED) created AVM-250 and AVM-251, linked to the ticket.
    for (const tc of ['AVM-250', 'AVM-251']) {
      jira.state.status.set(tc, 'In Progress');
      jira.state.assignee.set(tc, { displayName: TESTER.name, accountId: TESTER.accountId });
      jira.link(tc, 'AVM-101');
    }
    const { id } = await launch();
    jira.writes.length = 0;
    await report(id, [
      { op: 'transition', key: 'AVM-101', to: 'Passed QA' },
      { op: 'transition', key: 'AVM-250', to: 'On Develop' },
      { op: 'assign', key: 'AVM-250', accountId: EXECUTOR.accountId, name: EXECUTOR.displayName },
      { op: 'transition', key: 'AVM-251', to: '61' },
      { op: 'assign', key: 'AVM-251', accountId: EXECUTOR.accountId, name: EXECUTOR.displayName },
    ]);
    const comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
    expect(comment.skippedSteps).toEqual([]);
    expect(comment.steps.map((s: { done: boolean; result: string; error: string }) => [s.done, s.result, s.error])).toEqual([
      [true, 'Passed QA', ''], [true, 'On Develop', ''], [true, EXECUTOR.displayName, ''], [true, 'On Develop', ''], [true, EXECUTOR.displayName, ''],
    ]);
    expect(jira.writes.slice(1)).toEqual([
      'POST /rest/api/2/issue/AVM-101/transitions {"transition":{"id":"81"}}',
      'POST /rest/api/2/issue/AVM-250/transitions {"transition":{"id":"61"}}',
      `PUT /rest/api/2/issue/AVM-250/assignee {"accountId":"${EXECUTOR.accountId}"}`,
      'POST /rest/api/2/issue/AVM-251/transitions {"transition":{"id":"61"}}',
      `PUT /rest/api/2/issue/AVM-251/assignee {"accountId":"${EXECUTOR.accountId}"}`,
    ]);
    expect(jira.state.assignee.get('AVM-250')?.accountId).toBe(EXECUTOR.accountId);
  });

  it('an existing issue not linked to the ticket is not changed: the step fails and says why', async () => {
    jira.state.status.set('AVM-999', 'In Progress');
    const { id } = await launch();
    jira.writes.length = 0;
    await report(id, [
      { op: 'assign', key: 'AVM-999', accountId: EXECUTOR.accountId },
      { op: 'assign', key: 'AVM-101', accountId: DEV.accountId },
    ]);
    const comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
    expect(jira.writes.filter((w) => !w.includes('/comment'))).toEqual([]);
    expect(comment.steps[0]).toMatchObject({ done: false });
    expect(comment.steps[0].error).toBe('AVM-999 no está enlazado a AVM-101: el dashboard solo cambia AVM-101, los issues enlazados a él y los que crean sus pasos');
    expect(comment.steps[1].done).toBe(false);
  });

  describe('[TC] items on any ticket', () => {
    // Each case starts with no earlier runs of AVM-101: their [TC] items would count as an earlier run's.
    beforeEach(async () => {
      for (const a of (await srv.call('GET', '/api/state')).body.automations) await srv.call('DELETE', `/api/automation/${a.id}`);
    });
    const withExecutor = () => writeFileSync(srv.profileFile, JSON.stringify({ tester: TESTER, tcExecutor: { name: EXECUTOR.displayName, accountId: EXECUTOR.accountId } }));
    const tc = (ref: string, title: string) => ({
      op: 'create', ref, project: 'AVM', issueType: 'Tests', summary: `[TC] AVM-101 ${title}`, assignee: TESTER.accountId, relatesTo: 'AVM-101',
    });
    const finish = (id: string, verdict: string, steps: unknown[]) =>
      srv.call('POST', `/api/automation/${id}/result`, { verdict, summary: verdict, details: { jiraComment: { key: 'AVM-101', body: `**QA Verdict: ${verdict}**`, steps } } });
    type Step = { op: string; key?: string; ref?: string; to?: string; accountId?: string; done: boolean; result: string; error: string };
    const describeSteps = (steps: Step[]) => steps.map((s) => (s.op === 'create' ? `create ${s.ref}` : `${s.op} ${s.key} ${s.to ?? s.accountId}`));

    it('Claude is told the cycle and who the TC executor is, or that there is none', async () => {
      withExecutor();
      let { prompt } = await launch();
      expect(prompt).toContain('ITEMS [TC], en todo ticket: cada TC que creas o reutilizas en testomat.io tiene un item [TC] en el board');
      expect(prompt).toContain(`Si el veredicto es PASSED o PASSED W/F, pasa cada item [TC] de AVM-101 (los nuevos y los de una corrida anterior) a On Develop y asignalo al ejecutor de TCs, ${EXECUTOR.displayName} (${EXECUTOR.accountId})`);
      await srv.reset();
      writeFileSync(srv.profileFile, JSON.stringify({ tester: TESTER }));
      ({ prompt } = await launch());
      expect(prompt).toContain('el perfil de QA no tiene ejecutor de TCs');
    });

    it('a ticket that passes first time: the new [TC] items end in On Develop with the executor, even if Claude left that out', async () => {
      withExecutor();
      const { id } = await launch();
      const { body } = await finish(id, 'PASSED', [
        { op: 'transition', key: 'AVM-101', to: 'Passed QA' },
        tc('$tc1', 'Totals'), { op: 'transition', key: '$tc1', to: 'In Progress' },
        tc('$tc2', 'Export'), { op: 'transition', key: '$tc2', to: 'In Progress' },
        { op: 'transition', key: '$tc2', to: 'On Develop' }, { op: 'assign', key: '$tc2', accountId: EXECUTOR.accountId, name: EXECUTOR.displayName },
      ]);
      // $tc2 was handed off by Claude; only $tc1 gets the two steps, at the end.
      expect(describeSteps(body.details.jiraComment.steps).slice(-3)).toEqual([
        `assign $tc2 ${EXECUTOR.accountId}`, 'transition $tc1 On Develop', `assign $tc1 ${EXECUTOR.accountId}`,
      ]);
      const comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
      expect(comment.steps.every((s: Step) => s.done)).toBe(true);
      for (const made of ['AVM-300', 'AVM-301']) {
        expect(jira.state.status.get(made)).toBe('On Develop');
        expect(jira.state.assignee.get(made)?.accountId).toBe(EXECUTOR.accountId);
      }
    });

    it('a retest that passes hands off the [TC] items the failed run created, even if Claude prepared nothing for them', async () => {
      withExecutor();
      const first = await launch();
      await finish(first.id, 'FAILED', [
        { op: 'transition', key: 'AVM-101', to: 'In Progress' },
        tc('$tc1', 'Totals'), { op: 'transition', key: '$tc1', to: 'In Progress' },
      ]);
      const failed = (await srv.call('POST', `/api/automation/${first.id}/jira-publish`, {})).body.details.jiraComment;
      // A failed ticket keeps its items with the tester: nothing is added.
      expect(describeSteps(failed.steps)).toEqual(['transition AVM-101 In Progress', 'create $tc1', 'transition $tc1 In Progress']);
      expect(jira.state.assignee.get('AVM-300')).toMatchObject({ accountId: TESTER.accountId });

      jira.state.status.set('AVM-101', 'On Develop');
      const retest = await launch();
      const { body } = await finish(retest.id, 'PASSED W/F', [{ op: 'transition', key: 'AVM-101', to: 'Passed QA' }]);
      expect(describeSteps(body.details.jiraComment.steps)).toEqual([
        'transition AVM-101 Passed QA', 'transition AVM-300 On Develop', `assign AVM-300 ${EXECUTOR.accountId}`,
      ]);
      const comment = (await srv.call('POST', `/api/automation/${retest.id}/jira-publish`, {})).body.details.jiraComment;
      expect(comment.steps.map((s: Step) => [s.done, s.error])).toEqual([[true, ''], [true, ''], [true, '']]);
      expect(jira.state.status.get('AVM-300')).toBe('On Develop');
      expect(jira.state.assignee.get('AVM-300')?.accountId).toBe(EXECUTOR.accountId);

      // A later pass (e.g. on staging) does not move an item the executor already has.
      jira.state.status.set('AVM-101', 'On Develop');
      const again = await launch();
      const later = (await finish(again.id, 'PASSED', [{ op: 'transition', key: 'AVM-101', to: 'Passed QA' }])).body;
      expect(describeSteps(later.details.jiraComment.steps)).toEqual(['transition AVM-101 Passed QA']);
    });

    it('the [TC] status set in Settings is the one Claude is told and the one the dashboard adds', async () => {
      withExecutor();
      const { body: state } = await srv.call('GET', '/api/state');
      expect(state.settings.qa.tcStatus).toBe('On Develop');
      await srv.call('PUT', '/api/settings', { ...state.settings, qa: { ...state.settings.qa, tcStatus: 'In Test' } });
      try {
        const { id, prompt } = await launch();
        expect(prompt).toContain('a In Test y asignalo al ejecutor de TCs');
        expect(prompt).not.toContain('On Develop y asignalo');
        const { body } = await finish(id, 'PASSED', [tc('$tc1', 'Totals')]);
        expect(describeSteps(body.details.jiraComment.steps)).toEqual(['create $tc1', 'transition $tc1 In Test', `assign $tc1 ${EXECUTOR.accountId}`]);
      } finally {
        await srv.call('PUT', '/api/settings', state.settings);
      }
    });

    it('with no TC executor in the profile, nothing is added', async () => {
      const { id } = await launch();
      const { body } = await finish(id, 'PASSED', [tc('$tc1', 'Totals')]);
      expect(describeSteps(body.details.jiraComment.steps)).toEqual(['create $tc1']);
    });
  });
});
