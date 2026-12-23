import { DEFAULT_JQL } from '../shared/defaults.js';
import { addDays, parseYmd, toYmd } from '../shared/dates.js';
import { parseJiraBoardUrl, type JiraBoardRef } from '../shared/jiraBoard.js';
import type { JiraTicket, QaPerson } from '../shared/types.js';
import type { Sprint } from '../shared/workReport.js';
import { HttpError } from './errors.js';
import type { JiraCredentials } from './store.js';
import { markdownToJira } from './jiraMarkup.js';

interface JiraIssue {
  key?: string;
  fields?: {
    summary?: string | null;
    status?: { name?: string } | null;
    issuetype?: { name?: string } | null;
    priority?: { name?: string } | null;
    created?: string | null;
    parent?: { key?: string } | null;
    issuelinks?: Array<{ type?: { name?: string; inward?: string }; inwardIssue?: { key?: string } }> | null;
  };
}

interface JiraSearchResponse {
  issues?: JiraIssue[];
  total?: number;
  errorMessages?: string[];
}

const TIMEOUT_MS = 25_000;
const MAX_TICKETS = 100;
const FIELDS = 'summary,status,issuetype,priority,created,parent,issuelinks';

/** JQL to fetch a board's tickets: its quick filter + the extra JQL, excluding finished ones. */
export function boardJql(board: JiraBoardRef, extraJql: string): string {
  const extra = extraJql.replace(/\s+ORDER\s+BY\s+[\s\S]*$/i, '').trim();
  return [board.filter, extra, 'statusCategory != Done']
    .filter((part) => part !== '')
    .map((part) => `(${part})`)
    .join(' AND ');
}

/**
 * Fetches tickets with the Jira Cloud REST API using email + API token: a board's
 * tickets (Agile API) if there is a board link, or a JQL search otherwise.
 */
export async function fetchJiraTickets(
  creds: JiraCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<JiraTicket[]> {
  if (!/^https?:\/\//i.test(creds.site)) {
    throw new HttpError(400, 'Set up the Jira site (https://your-site.atlassian.net)');
  }
  if (!creds.email || !creds.token) {
    throw new HttpError(400, 'The Jira email or API token is missing');
  }

  const site = creds.site.replace(/\/+$/, '');
  const auth = `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}`;
  const get = (path: string, params: Record<string, string>) =>
    request(fetchImpl, `${site}${path}?${new URLSearchParams(params).toString()}`, auth);

  const board = creds.board ? parseJiraBoardUrl(creds.board) : null;
  if (!board) {
    const body = await get('/rest/api/3/search/jql', {
      jql: creds.jql || DEFAULT_JQL,
      fields: FIELDS,
      maxResults: String(MAX_TICKETS),
    });
    return (body.issues ?? []).map(toTicket);
  }

  // The Agile API pages 50 at most.
  const issues: JiraIssue[] = [];
  const jql = boardJql(board, creds.jql);
  for (;;) {
    const body = await get(`/rest/agile/1.0/board/${board.boardId}/issue`, {
      jql,
      fields: FIELDS,
      startAt: String(issues.length),
      maxResults: String(MAX_TICKETS - issues.length),
    });
    const page = body.issues ?? [];
    issues.push(...page);
    if (page.length === 0 || issues.length >= MAX_TICKETS || issues.length >= (body.total ?? 0)) break;
  }
  return issues.map(toTicket);
}

const basicAuth = (creds: JiraCredentials): string => `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}`;
/** Stops a paged read that never ends; far above a board's sprints or a QA's test cases. */
const MAX_PAGES = 50;

/** The started sprints of the connected board (running and closed), with their dates. */
export async function fetchSprints(creds: JiraCredentials, fetchImpl: typeof fetch = fetch): Promise<Sprint[]> {
  const board = creds.board ? parseJiraBoardUrl(creds.board) : null;
  if (!board || !creds.email || !creds.token) throw new HttpError(409, 'Connect Jira with a board link in Types & settings to report by sprint');
  interface SprintPage {
    values?: Array<{ name?: string; startDate?: string; endDate?: string; completeDate?: string; originBoardId?: number }>;
    isLast?: boolean;
    errorMessages?: string[];
  }
  const sprints: Sprint[] = [];
  let startAt = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const params = new URLSearchParams({ state: 'active,closed', startAt: String(startAt), maxResults: '50' });
    const page = await request<SprintPage>(fetchImpl, `${board.site}/rest/agile/1.0/board/${board.boardId}/sprint?${params.toString()}`, basicAuth(creds));
    const values = page.values ?? [];
    for (const s of values) {
      // A board also lists the sprints of other boards that share its tickets: they are not its own.
      if (s.originBoardId !== undefined && s.originBoardId !== board.boardId) continue;
      const start = toTime(s.startDate);
      const end = toTime(s.endDate) ?? toTime(s.completeDate);
      if (start !== null && end !== null) sprints.push({ name: s.name ?? '', start, end });
    }
    startAt += values.length;
    if (page.isLast !== false || values.length === 0) break;
  }
  return sprints;
}

/**
 * When each [TC] item the connected user created was created (ms), for local days `from` to `to`.
 * Jira reads JQL days in the user's Jira time zone, so a day more is asked on each side; the caller
 * keeps the ones of its period.
 */
export async function fetchTcsCreated(creds: JiraCredentials, from: string, to: string, fetchImpl: typeof fetch = fetch): Promise<number[]> {
  const jql = `issuetype = Tests AND reporter = currentUser() AND created >= "${toYmd(addDays(parseYmd(from), -1))}" AND created < "${toYmd(addDays(parseYmd(to), 2))}" ORDER BY created ASC`;
  const created: number[] = [];
  let nextPageToken = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const params = new URLSearchParams({ jql, fields: 'summary,created', maxResults: '100', ...(nextPageToken && { nextPageToken }) });
    const page = await request<JiraSearchResponse & { nextPageToken?: string }>(fetchImpl, `${creds.site.replace(/\/+$/, '')}/rest/api/3/search/jql?${params.toString()}`, basicAuth(creds));
    for (const issue of page.issues ?? []) {
      const at = toTime(issue.fields?.created);
      if (at !== null && /^\s*\[TC\]/i.test(issue.fields?.summary ?? '')) created.push(at);
    }
    nextPageToken = page.nextPageToken ?? '';
    if (!nextPageToken) break;
  }
  return created;
}

async function request<T extends { errorMessages?: string[] } = JiraSearchResponse>(
  fetchImpl: typeof fetch,
  url: string,
  auth: string,
  notFound = 'Jira could not find the board (check the link and that you have access)',
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { Authorization: auth, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, 'Could not connect to Jira (check the site and your connection)');
  }

  if (response.status === 401 || response.status === 403) {
    throw new HttpError(502, 'Jira rejected the credentials (check the email and API token)');
  }
  const body = (await response.json().catch(() => ({}))) as T;
  if (response.status === 404) throw new HttpError(502, notFound);
  if (!response.ok) {
    const detail = body.errorMessages?.join('; ');
    throw new HttpError(502, `Jira responded ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return body;
}

const toTicket = (issue: JiraIssue): JiraTicket => ({
  key: issue.key ?? '',
  summary: issue.fields?.summary ?? '',
  status: issue.fields?.status?.name ?? '',
  type: issue.fields?.issuetype?.name ?? '',
  priority: issue.fields?.priority?.name ?? '',
  created: toTime(issue.fields?.created),
  epic: issue.fields?.parent?.key ?? '',
  // A link with an inward issue on a "Blocks" type means this ticket "is blocked by" that one.
  blockedBy: (issue.fields?.issuelinks ?? [])
    .filter((l) => l.inwardIssue?.key && (l.type?.name === 'Blocks' || /blocked by/i.test(l.type?.inward ?? '')))
    .map((l) => l.inwardIssue!.key!),
});

/** Jira date ("2026-11-20T10:31:00.000-0500") in ms; null if missing or unreadable. */
function toTime(value: string | null | undefined): number | null {
  if (!value) return null;
  // Jira writes the offset without a colon (-0500), which some engines do not parse.
  const time = Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(time) ? null : time;
}

/**
 * Posts a comment on a ticket with the REST API v2 (accepts wiki markup) and returns
 * the link to the comment. Uses the same email + API token as the ticket list.
 */
export async function postJiraComment(
  creds: JiraCredentials,
  key: string,
  markdown: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!/^https?:\/\//i.test(creds.site) || !creds.email || !creds.token) {
    throw new HttpError(400, 'Set up Jira (site, email and API token) in Types & settings to post comments');
  }
  const site = creds.site.replace(/\/+$/, '');
  const auth = `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}`;
  let response: Response;
  try {
    response = await fetchImpl(`${site}/rest/api/2/issue/${encodeURIComponent(key)}/comment`, {
      method: 'POST',
      headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: markdownToJira(markdown) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, 'Could not connect to Jira (check the site and your connection)');
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(502, 'Jira rejected the credentials (check the email and API token)');
  }
  const body = (await response.json().catch(() => ({}))) as { id?: string; errorMessages?: string[]; errors?: Record<string, string> };
  if (response.status === 404) throw new HttpError(502, `Jira did not find ticket ${key} (or you have no access)`);
  if (!response.ok) {
    const detail = [...(body.errorMessages ?? []), ...Object.values(body.errors ?? {})].join('; ');
    throw new HttpError(502, `Jira responded ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return `${site}/browse/${encodeURIComponent(key)}${body.id ? `?focusedCommentId=${body.id}` : ''}`;
}

/** Site and Basic auth for the saved connection; refuses if it is incomplete. */
function connection(creds: JiraCredentials): { site: string; auth: string } {
  if (!/^https?:\/\//i.test(creds.site) || !creds.email || !creds.token) {
    throw new HttpError(400, 'Connect Jira (site, email and API token) in Types & settings first');
  }
  return { site: creds.site.replace(/\/+$/, ''), auth: `Basic ${Buffer.from(`${creds.email}:${creds.token}`).toString('base64')}` };
}

interface JiraUser {
  accountId?: string;
  displayName?: string;
  accountType?: string;
  active?: boolean;
  errorMessages?: string[];
}

/** The person the API token belongs to: their name and accountId, for the QA profile. */
export async function fetchJiraMyself(creds: JiraCredentials, fetchImpl: typeof fetch = fetch): Promise<QaPerson> {
  const { site, auth } = connection(creds);
  const me = await request<JiraUser>(fetchImpl, `${site}/rest/api/3/myself`, auth, 'Jira did not find your user');
  if (!me.accountId) throw new HttpError(502, 'Jira did not return your accountId');
  return { name: me.displayName?.trim() || creds.email, accountId: me.accountId };
}

/** People whose name or email matches, for the TC executor: active Atlassian accounts only (no apps or bots). */
export async function searchJiraUsers(creds: JiraCredentials, query: string, fetchImpl: typeof fetch = fetch): Promise<QaPerson[]> {
  const { site, auth } = connection(creds);
  const params = new URLSearchParams({ query, maxResults: '10' });
  const users = await request<JiraUser[] & { errorMessages?: string[] }>(fetchImpl, `${site}/rest/api/3/user/search?${params.toString()}`, auth, 'Jira did not find users');
  return (Array.isArray(users) ? users : [])
    .filter((u) => u.accountId && u.accountType === 'atlassian' && u.active !== false)
    .map((u) => ({ name: u.displayName?.trim() || u.accountId!, accountId: u.accountId! }));
}

// ── Writes the QA publishes from a run's report (the orchestrator prepares them) ─────────────────

/** One Jira write with the saved connection; Jira's own message on failure. 204 answers `{}`. */
async function write<T>(creds: JiraCredentials, fetchImpl: typeof fetch, method: 'GET' | 'POST' | 'PUT', pathname: string, body?: unknown): Promise<T> {
  const { site, auth } = connection(creds);
  let response: Response;
  try {
    response = await fetchImpl(`${site}${pathname}`, {
      method,
      headers: { Authorization: auth, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, 'Could not connect to Jira (check the site and your connection)');
  }
  if (response.status === 401) throw new HttpError(502, 'Jira rejected the credentials (check the email and API token)');
  const text = await response.text().catch(() => '');
  let data: { errorMessages?: string[]; errors?: Record<string, string> } = {};
  try {
    data = text ? (JSON.parse(text) as typeof data) : {};
  } catch {
    // Not JSON: only the status says something.
  }
  if (!response.ok) {
    const detail = [...(data.errorMessages ?? []), ...Object.entries(data.errors ?? {}).map(([field, why]) => `${field}: ${why}`)].join('; ');
    if (response.status === 403) throw new HttpError(502, `Jira does not let you do that${detail ? `: ${detail}` : ''}`);
    if (response.status === 404) throw new HttpError(502, `Jira did not find it (or you have no access)${detail ? `: ${detail}` : ''}`);
    throw new HttpError(502, `Jira responded ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return data as T;
}

const issuePath = (key: string): string => `/rest/api/2/issue/${encodeURIComponent(key)}`;

/** Who the ticket is assigned to now; null if nobody. */
export async function fetchAssignee(creds: JiraCredentials, key: string, fetchImpl: typeof fetch = fetch): Promise<QaPerson | null> {
  const issue = await write<{ fields?: { assignee?: { accountId?: string; displayName?: string } | null } }>(creds, fetchImpl, 'GET', `${issuePath(key)}?fields=assignee`);
  const a = issue.fields?.assignee;
  return a?.accountId ? { accountId: a.accountId, name: a.displayName?.trim() || a.accountId } : null;
}

/** Whether `key` is linked to `ticket` (an issue link either way) or is one of its sub-tasks. */
export async function isLinkedTo(creds: JiraCredentials, key: string, ticket: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  type Link = { inwardIssue?: { key?: string }; outwardIssue?: { key?: string } };
  const issue = await write<{ fields?: { parent?: { key?: string } | null; issuelinks?: Link[] | null } }>(
    creds, fetchImpl, 'GET', `${issuePath(key)}?fields=issuelinks,parent`,
  );
  const fields = issue.fields;
  return fields?.parent?.key === ticket || (fields?.issuelinks ?? []).some((l) => l.inwardIssue?.key === ticket || l.outwardIssue?.key === ticket);
}

export async function assignIssue(creds: JiraCredentials, key: string, accountId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await write(creds, fetchImpl, 'PUT', `${issuePath(key)}/assignee`, { accountId });
}

/**
 * Moves the ticket with the transition whose id or name, or whose target status, is `to`. If the
 * ticket is already in that status, nothing is done (a retry after a timeout that went through).
 * Returns the status it ends in.
 */
export async function transitionIssue(creds: JiraCredentials, key: string, to: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const same = (a: string | undefined, b: string): boolean => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();
  const issue = await write<{ fields?: { status?: { name?: string } } }>(creds, fetchImpl, 'GET', `${issuePath(key)}?fields=status`);
  const current = issue.fields?.status?.name ?? '';
  if (same(current, to)) return current;
  const { transitions = [] } = await write<{ transitions?: Array<{ id?: string; name?: string; to?: { name?: string } }> }>(
    creds, fetchImpl, 'GET', `${issuePath(key)}/transitions`,
  );
  const match = transitions.find((t) => t.id === to.trim()) ?? transitions.find((t) => same(t.name, to) || same(t.to?.name, to));
  if (!match?.id) {
    const offered = transitions.map((t) => `${t.name ?? t.id}${t.to?.name ? ` → ${t.to.name}` : ''}`).join(', ');
    // If the id was a transition that already happened, the status says so.
    throw new HttpError(409, `Jira does not offer "${to}" on ${key} now (it is in ${current || 'an unknown status'})${offered ? `; it offers: ${offered}` : ''}`);
  }
  await write(creds, fetchImpl, 'POST', `${issuePath(key)}/transitions`, { transition: { id: match.id } });
  return match.to?.name ?? match.name ?? to;
}

export interface NewIssue {
  project: string;
  issueType: string;
  summary: string;
  description: string;
  assignee: string;
  /** Extra fields by id (customfield_…), e.g. the sprint. */
  fields: Record<string, string | number>;
}

/** Creates an issue and returns its key. */
export async function createIssue(creds: JiraCredentials, issue: NewIssue, fetchImpl: typeof fetch = fetch): Promise<string> {
  const created = await write<{ key?: string }>(creds, fetchImpl, 'POST', '/rest/api/2/issue', {
    fields: {
      project: { key: issue.project },
      issuetype: { name: issue.issueType },
      summary: issue.summary,
      ...(issue.description ? { description: markdownToJira(issue.description) } : {}),
      ...(issue.assignee ? { assignee: { accountId: issue.assignee } } : {}),
      ...issue.fields,
    },
  });
  if (!created.key) throw new HttpError(502, 'Jira did not return the key of the new issue');
  return created.key;
}

/** Sets the description again: on some boards an automation overwrites it when the issue is created. */
export async function setDescription(creds: JiraCredentials, key: string, markdown: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await write(creds, fetchImpl, 'PUT', issuePath(key), { fields: { description: markdownToJira(markdown) } });
}

/** Links two issues ("Relates": `from` relates to `to`). */
export async function linkIssues(creds: JiraCredentials, type: string, from: string, to: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await write(creds, fetchImpl, 'POST', '/rest/api/2/issueLink', { type: { name: type }, inwardIssue: { key: from }, outwardIssue: { key: to } });
}

/** The active sprint of the connected board, for a new bug's sprint field (customfield_10020); null if it has none. */
export async function activeSprint(creds: JiraCredentials, fetchImpl: typeof fetch = fetch): Promise<{ id: number; name: string } | null> {
  const board = creds.board ? parseJiraBoardUrl(creds.board) : null;
  if (!board) return null;
  const page = await write<{ values?: Array<{ id?: number; name?: string; originBoardId?: number }> }>(
    creds, fetchImpl, 'GET', `/rest/agile/1.0/board/${board.boardId}/sprint?state=active`,
  );
  const sprint = (page.values ?? []).find((s) => typeof s.id === 'number' && (s.originBoardId === undefined || s.originBoardId === board.boardId))
    ?? (page.values ?? []).find((s) => typeof s.id === 'number');
  return sprint ? { id: sprint.id!, name: sprint.name ?? '' } : null;
}

/** Attachment names an issue has. */
export async function attachmentNames(creds: JiraCredentials, key: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const issue = await write<{ fields?: { attachment?: Array<{ filename?: string }> | null } }>(creds, fetchImpl, 'GET', `${issuePath(key)}?fields=attachment`);
  return (issue.fields?.attachment ?? []).flatMap((a) => (a.filename ? [a.filename] : []));
}

/** Attaches a file (multipart, as the REST API v3 asks, with the XSRF check off). */
export async function attachFile(creds: JiraCredentials, key: string, name: string, data: Uint8Array<ArrayBuffer>, type: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const { site, auth } = connection(creds);
  const form = new FormData();
  form.append('file', new Blob([data], { type }), name);
  let response: Response;
  try {
    response = await fetchImpl(`${site}/rest/api/3/issue/${encodeURIComponent(key)}/attachments`, {
      method: 'POST',
      headers: { Authorization: auth, Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new HttpError(502, 'Could not connect to Jira (check the site and your connection)');
  }
  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { errorMessage?: string; errorMessages?: string[] };
  const detail = [body.errorMessage, ...(body.errorMessages ?? [])].filter(Boolean).join('; ');
  if (response.status === 401) throw new HttpError(502, 'Jira rejected the credentials (check the email and API token)');
  throw new HttpError(502, `Jira responded ${response.status}${detail ? `: ${detail}` : ''}`);
}

/** A created issue as Jira has it now: to check the bug before announcing it. */
export interface IssueReadBack {
  summary: string;
  assignee: string;
  linked: string[];
  attachments: string[];
  sprint: boolean;
}

export async function readBackIssue(creds: JiraCredentials, key: string, fetchImpl: typeof fetch = fetch): Promise<IssueReadBack> {
  type Link = { inwardIssue?: { key?: string }; outwardIssue?: { key?: string } };
  const issue = await write<{
    fields?: {
      summary?: string; assignee?: { accountId?: string } | null; issuelinks?: Link[] | null;
      attachment?: Array<{ filename?: string }> | null; customfield_10020?: unknown;
    };
  }>(creds, fetchImpl, 'GET', `${issuePath(key)}?fields=summary,assignee,issuelinks,attachment,customfield_10020`);
  const f = issue.fields ?? {};
  return {
    summary: f.summary ?? '',
    assignee: f.assignee?.accountId ?? '',
    linked: (f.issuelinks ?? []).flatMap((l) => [l.inwardIssue?.key, l.outwardIssue?.key].filter((k): k is string => !!k)),
    attachments: (f.attachment ?? []).flatMap((a) => (a.filename ? [a.filename] : [])),
    sprint: Array.isArray(f.customfield_10020) ? f.customfield_10020.length > 0 : f.customfield_10020 != null,
  };
}

/**
 * Who to give the ticket back to, before the dashboard assigns it to the tester: its assignee now, or,
 * if it is already the tester's, the person it was taken from (the latest change of assignee to them).
 */
export async function ticketDeveloper(creds: JiraCredentials, key: string, tester: string, fetchImpl: typeof fetch = fetch): Promise<{ dev: QaPerson | null; source: 'assignee' | 'changelog' | 'none' }> {
  type Item = { field?: string; fieldId?: string; from?: string | null; fromString?: string | null; to?: string | null };
  const issue = await write<{ fields?: { assignee?: { accountId?: string; displayName?: string } | null }; changelog?: { histories?: Array<{ created?: string; items?: Item[] }> } }>(
    creds, fetchImpl, 'GET', `${issuePath(key)}?fields=assignee&expand=changelog`,
  );
  const now = issue.fields?.assignee;
  if (now?.accountId && now.accountId !== tester) return { dev: { accountId: now.accountId, name: now.displayName?.trim() || now.accountId }, source: 'assignee' };
  const changes = (issue.changelog?.histories ?? [])
    .flatMap((h) => (h.items ?? []).filter((i) => (i.fieldId ?? i.field) === 'assignee').map((i) => ({ at: toTime(h.created) ?? 0, ...i })))
    .filter((i) => i.to === tester && i.from && i.from !== tester)
    .sort((a, b) => b.at - a.at);
  const last = changes[0];
  return last?.from ? { dev: { accountId: last.from, name: last.fromString?.trim() || last.from }, source: 'changelog' } : { dev: null, source: 'none' };
}
