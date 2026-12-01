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
 * - one click publishes the comment and then each step in order; the first that fails stops it and
 *   says why, and publishing again goes on from there without repeating what was done.
 */

const TESTER = { name: 'Ana Ríos', accountId: '712020:ana' };
const DEV = { displayName: 'Carlos Vega', accountId: '712020:carlos' };

/** Simulated Jira that records every write. */
function fakeJira() {
  const writes: string[] = [];
  const state = {
    status: new Map<string, string>([['AVM-101', 'On QA']]),
    assignee: new Map<string, { displayName: string; accountId: string } | null>([['AVM-101', DEV]]),
    /** Transitions Jira offers by status: [id, name, target status]. */
    offers: {
      'On QA': [['81', 'Pass QA', 'Passed QA'], ['21', 'Back to dev', 'In Progress']],
      'In Progress': [['61', 'Send to QA', 'On QA']],
      'To Do': [['21', 'Start', 'In Progress']],
    } as Record<string, string[][]>,
    next: 300,
    failLinks: false,
    failAssign: false,
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const issue = /^\/rest\/api\/2\/issue\/([^/]+)/.exec(url.pathname)?.[1];
    const key = issue && decodeURIComponent(issue);
    if (url.pathname === '/rest/api/3/search/jql') {
      return Response.json({ issues: [{ key: 'AVM-101', fields: { summary: 'Work order totals', status: { name: 'On QA' }, issuetype: { name: 'Story' } } }] });
    }
    if (method !== 'GET') writes.push(`${method} ${url.pathname} ${JSON.stringify(body ?? {})}`);
    if (method === 'POST' && url.pathname.endsWith('/comment')) return Response.json({ id: '10042' }, { status: 201 });
    if (method === 'POST' && url.pathname === '/rest/api/2/issue') {
      const made = `AVM-${state.next++}`;
      state.status.set(made, 'To Do');
      return Response.json({ key: made }, { status: 201 });
    }
    if (method === 'POST' && url.pathname === '/rest/api/2/issueLink') {
      return state.failLinks ? Response.json({ errorMessages: ['No link issue permission'] }, { status: 400 }) : new Response(null, { status: 201 });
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
      return Response.json({ key, fields: { status: { name: state.status.get(key) ?? '' }, assignee: state.assignee.get(key) ?? null } });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl, writes, state };
}

describe('Steps Claude prepares for Jira', () => {
  const create = { op: 'create', ref: '$tc1', project: 'AVM', issueType: 'Tests', summary: '[TC] AVM-101 Totals' };

  it('keeps those on the ticket, its project and issues made by earlier steps; lists the rest', () => {
    const { steps, skippedSteps } = readJiraSteps(
      [
        { op: 'transition', key: 'AVM-101', to: '81' },
        create,
        { op: 'transition', key: '$tc1', to: 'In Progress' },
        { op: 'assign', key: 'AVM-999', accountId: DEV.accountId }, // Another ticket.
        { ...create, ref: '$tc2', project: 'OPS' }, // Another project.
        { op: 'transition', key: '$tc9', to: 'Done' }, // Never created.
        { ...create, ref: '$tc3', relatesTo: 'AVM-5' }, // Linked elsewhere.
        { ...create }, // Same ref again.
        { op: 'delete', key: 'AVM-101' }, // Not a step the app makes.
        { op: 'create', ref: '$tc4', project: 'AVM', issueType: 'Tests', summary: 'x', fields: { priority: 'High' } }, // Only custom fields.
      ],
      'AVM-101',
    );
    expect(steps.map((s) => (s.op === 'create' ? `create ${s.ref}` : `${s.op} ${s.key}`))).toEqual(['transition AVM-101', 'create $tc1', 'transition $tc1']);
    expect(steps.every((s) => !s.done && s.result === '' && s.error === '')).toBe(true);
    expect(skippedSteps).toHaveLength(7);
    expect(skippedSteps[0]).toMatch(/^#4 \(assign\): changes AVM-999/);
    expect(skippedSteps[1]).toMatch(/^#5 \(create\): creates in project OPS/);
    expect(skippedSteps[2]).toMatch(/^#6 \(transition\): changes \$tc9/);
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
    jira.state.status.set('AVM-101', 'On QA');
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
    expect(comment.steps[1].error).toMatch(/Jira does not offer "Released" on AVM-101 now \(it is in On QA\); it offers: Pass QA → Passed QA, Back to dev → In Progress/);
    expect(comment.steps[2].done).toBe(false);
  });

  it('a transition to the status the ticket is already in does nothing', async () => {
    const { id } = await launch();
    jira.writes.length = 0;
    await report(id, [{ op: 'transition', key: 'AVM-101', to: 'on qa' }]);
    const comment = (await srv.call('POST', `/api/automation/${id}/jira-publish`, {})).body.details.jiraComment;
    expect(comment.steps[0]).toMatchObject({ done: true, result: 'On QA' });
    expect(jira.writes.filter((w) => w.includes('/transitions'))).toEqual([]);
  });
});
