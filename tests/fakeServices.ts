/** Simulated Jira and Slack for the tests of v1.44.0 (approvals, PASSED W/F bugs, Slack line). */
export const TESTER = { name: 'Ana Ríos', accountId: '712020:ana' };
export const DEV = { displayName: 'Rafael Moraes', accountId: '712020:rafael' };
export const OTHER = { name: 'Jason McMillan', accountId: '712020:jason' };

/** Simulated Jira and Slack that record every write. */
export function fakeServices() {
  const writes: string[] = [];
  const slack: string[] = [];
  const state = {
    assignee: new Map<string, { displayName: string; accountId: string } | null>([['AVM-101', DEV]]),
    status: new Map<string, string>([['AVM-101', 'On Develop']]),
    changelog: [] as Array<{ created: string; items: Array<{ field: string; from: string; fromString: string; to: string }> }>,
    next: 500,
    attachments: new Map<string, string[]>(),
    links: new Map<string, string[]>(),
    failLink: false,
    slackStatus: 200,
    sprints: [{ id: 77, name: 'AVM Sprint 40', originBoardId: 9 }] as Array<{ id: number; name: string; originBoardId: number }>,
    lastAttachment: { token: '', name: '', size: 0 },
    users: [] as Array<{ displayName: string; accountId: string; accountType: string; active: boolean }>,
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (url.hostname === 'hooks.slack.com') {
      slack.push(JSON.parse(String(init?.body)).text);
      return new Response(state.slackStatus === 200 ? 'ok' : 'invalid_payload', { status: state.slackStatus });
    }
    const isForm = init?.body instanceof FormData;
    const body = init?.body && !isForm ? JSON.parse(String(init.body)) : undefined;
    if (url.pathname === '/rest/api/3/search/jql') {
      return Response.json({ issues: [{ key: 'AVM-101', fields: { summary: 'Work order totals', status: { name: 'On Develop' }, issuetype: { name: 'Story' } } }] });
    }
    if (url.pathname === '/rest/api/3/user/search') return Response.json(state.users);
    if (url.pathname === '/rest/agile/1.0/board/9/sprint') return Response.json({ values: state.sprints });
    if (url.pathname.startsWith('/rest/agile/1.0/board/9/issue')) {
      return Response.json({ total: 1, issues: [{ key: 'AVM-101', fields: { summary: 'Work order totals', status: { name: 'On Develop' }, issuetype: { name: 'Story' } } }] });
    }
    const attach = /^\/rest\/api\/3\/issue\/([^/]+)\/attachments$/.exec(url.pathname);
    if (attach && method === 'POST') {
      const file = (init!.body as FormData).get('file') as File;
      state.lastAttachment = { token: new Headers(init!.headers).get('X-Atlassian-Token') ?? '', name: file.name, size: file.size };
      writes.push(`POST attachment ${attach[1]} ${file.name}`);
      state.attachments.set(attach[1]!, [...(state.attachments.get(attach[1]!) ?? []), file.name]);
      return Response.json([{ filename: file.name }]);
    }
    const key = /^\/rest\/api\/2\/issue\/([^/]+)/.exec(url.pathname)?.[1];
    if (method !== 'GET') writes.push(`${method} ${url.pathname} ${JSON.stringify(body ?? {})}`);
    if (method === 'POST' && url.pathname === '/rest/api/2/issue') {
      const made = `AVM-${state.next++}`;
      state.assignee.set(made, body.fields.assignee ? { displayName: '', accountId: body.fields.assignee.accountId } : null);
      return Response.json({ key: made }, { status: 201 });
    }
    if (method === 'POST' && url.pathname === '/rest/api/2/issueLink') {
      if (state.failLink) return Response.json({ errorMessages: ['No link issue permission'] }, { status: 400 });
      const [a, b] = [body.inwardIssue.key, body.outwardIssue.key];
      state.links.set(a, [...(state.links.get(a) ?? []), b]);
      return new Response(null, { status: 201 });
    }
    if (key && url.pathname.endsWith('/assignee')) {
      state.assignee.set(key, { displayName: '', accountId: body.accountId });
      return new Response(null, { status: 204 });
    }
    if (key && url.pathname.endsWith('/comment')) return Response.json({ id: '1' }, { status: 201 });
    if (key && url.pathname.endsWith('/transitions')) {
      if (method === 'GET') return Response.json({ transitions: [{ id: '81', name: 'Pass QA', to: { name: 'Passed QA' } }, { id: '21', name: 'Back', to: { name: 'In Progress' } }] });
      return new Response(null, { status: 204 });
    }
    if (key && method === 'PUT') return new Response(null, { status: 204 });
    if (key && method === 'GET') {
      return Response.json({
        key,
        fields: {
          summary: 'x', status: { name: state.status.get(key) ?? 'To Do' }, assignee: state.assignee.get(key) ?? null,
          issuelinks: (state.links.get(key) ?? []).map((k) => ({ outwardIssue: { key: k } })),
          attachment: (state.attachments.get(key) ?? []).map((filename) => ({ filename })),
          customfield_10020: [{ id: 77 }],
        },
        changelog: { histories: state.changelog },
      });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl, writes, slack, state };
}

