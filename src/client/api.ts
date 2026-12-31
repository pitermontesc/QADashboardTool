import type {
  ActivityItem, AppState, AssistantReply, AssistantTurn, Automation, Backup, BackupList, JiraConfigInput, JiraState, Lang, QaPerson, QaProfile, QaTester, QueueItem, TeamView, ReportBugEdit, SetupState, Settings, TestRun, TestRunInput,
  ApprovalDefaults, SlackState, TesterApprovals, Verdict,
  CallFilesOutcome, HttpMethod, PerfLive, PerfSite, PerfState, Scenario, ScenarioInput, ScenariosState,
} from '../shared/types';
import type { ReportSpan, SavedReportList, WorkReportFile } from '../shared/workReport';
import type { SiteLoginList, SiteLoginResult } from '../shared/siteLogin';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      // Every change is sent as JSON, even a DELETE with no body: the server refuses other content types.
      headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(
      document.documentElement.lang === 'en'
        ? 'Could not reach the local app (is it still open?)'
        : 'No se pudo conectar con la app local (¿sigue abierta?)',
    );
  }
  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `Error ${response.status}`);
  return payload as T;
}

/** Answer to a launch: the run, or its place in its site's queue if the site was busy. */
export type LaunchResult = Automation | { queued: QueueItem; position: number };
// `position` is only in the queued answer (an Automation has a `queued` field of its own).
export const isQueued = (result: LaunchResult): result is { queued: QueueItem; position: number } => 'position' in result;

export const api = {
  getState: () => request<AppState>('GET', '/api/state'),
  createRun: (input: TestRunInput) => request<TestRun>('POST', '/api/runs', input),
  updateRun: (id: string, input: TestRunInput) => request<TestRun>('PUT', `/api/runs/${encodeURIComponent(id)}`, input),
  deleteRun: (id: string) => request<void>('DELETE', `/api/runs/${encodeURIComponent(id)}`),
  createScenario: (input: ScenarioInput) => request<Scenario>('POST', '/api/scenarios', input),
  updateScenario: (id: string, input: ScenarioInput) => request<Scenario>('PUT', `/api/scenarios/${encodeURIComponent(id)}`, input),
  deleteScenario: (id: string) => request<void>('DELETE', `/api/scenarios/${encodeURIComponent(id)}`),
  /** `writes`: the QA confirmed that the one scenario asked for may write on the site. */
  checkScenarios: (ids: string[], site: PerfSite, writes = false) =>
    request<PerfState>('POST', '/api/scenario-checks', writes ? { ids, site, writes: true } : { ids, site }),
  /** Reports a scenario's last check as a new Jira issue. */
  createPerfTicket: (id: string, issue: { project: string; issueType: string; summary: string; description: string }) =>
    request<{ key: string; perf: PerfState }>('POST', `/api/scenario-checks/${encodeURIComponent(id)}/jira`, issue),
  /** What the checks of the round are saying, by scenario. */
  perfLive: () => request<PerfLive>('GET', '/api/scenario-checks/live'),
  /** One scenario's check, or all of them. */
  stopScenarioChecks: (id?: string) => request<PerfState>('DELETE', `/api/scenario-checks${id ? `/${encodeURIComponent(id)}` : ''}`),
  /** Checks now whether the scenarios' calls are still in each site's app. */
  checkCalls: () => request<PerfState>('POST', '/api/scenario-calls/check', {}),
  /** What the QA confirmed for a call the app no longer makes: the path that replaces it, or null to remove it. */
  applyCall: (call: { scenarioId: string; method: HttpMethod; path: string }, to: string | null) =>
    request<{ scenario: Scenario; files: CallFilesOutcome; perf: PerfState }>('POST', '/api/scenario-calls/apply', { ...call, to }),
  /** Keeps a call as it is, until the sites missing it change. */
  keepCall: (call: { scenarioId: string; method: HttpMethod; path: string }) => request<PerfState>('POST', '/api/scenario-calls/keep', call),
  /** Shows again every call kept. */
  showKeptCalls: () => request<PerfState>('DELETE', '/api/scenario-calls/kept'),
  /** The new shape of a call's answer on a site becomes the one the next checks compare with (v1.47.0). */
  acceptAnswer: (answer: { scenarioId: string; site: PerfSite; call: string }) => request<PerfState>('POST', '/api/scenario-answers/accept', answer),
  saveScenarioModules: (modules: string[]) => request<ScenariosState>('PUT', '/api/scenario-modules', { modules }),
  reviewScenarios: (notes: string) => request<ScenariosState>('POST', '/api/scenario-reviews', { notes }),
  importScenarios: (items: ScenarioInput[], modules: string[], mode: 'merge' | 'replace') =>
    request<{ added: number; updated: number; state: ScenariosState }>('POST', '/api/scenario-import', { items, modules, mode }),
  saveSettings: (settings: Settings) => request<Settings>('PUT', '/api/settings', settings),
  importBackup: (backup: Backup) => request<AppState>('POST', '/api/import', backup),
  listBackups: () => request<BackupList>('GET', '/api/backups'),
  backupNow: () => request<BackupList>('POST', '/api/backups', {}),
  workReport: (span: ReportSpan, back: number, lang: Lang) =>
    request<WorkReportFile>('GET', `/api/work-report?span=${span}&back=${back}&lang=${lang}`),
  savedReports: () => request<SavedReportList>('GET', '/api/work-reports'),
  siteLogins: () => request<SiteLoginList>('GET', '/api/site-logins'),
  saveSiteLogin: (site: string, username: string, password: string) =>
    request<SiteLoginList>('PUT', `/api/site-logins/${encodeURIComponent(site)}`, { username, password: password || undefined }),
  deleteSiteLogin: (site: string) => request<SiteLoginList>('DELETE', `/api/site-logins/${encodeURIComponent(site)}`),
  testSiteLogin: (site: string) => request<SiteLoginResult>('POST', `/api/site-logins/${encodeURIComponent(site)}/test`, {}),
  restoreBackup: (name: string) => request<AppState>('POST', `/api/backups/${encodeURIComponent(name)}/restore`, {}),
  getLog: () => request<{ file: string; lines: string[] }>('GET', '/api/log'),
  saveJiraConfig: (config: JiraConfigInput) => request<JiraState>('PUT', '/api/jira/config', config),
  /** `approvals`: what the tester approved in the dialog; without it the run goes as before (the assistant). */
  /** `'saved'`: the approvals the tester confirmed before; the launch fills the developer from Jira. */
  runOrchestrator: (key: string, fullCoverage = false, approvals: TesterApprovals | 'saved' | null = null) =>
    request<LaunchResult>('POST', `/api/orchestrator/${encodeURIComponent(key)}`, {
      ...(fullCoverage && { fullCoverage }),
      ...(approvals === 'saved' ? { saved: true } : approvals && { approvals }),
    }),
  ticketDeveloper: (key: string) =>
    request<{ dev: QaPerson | null; source: 'assignee' | 'changelog' | 'none' }>('GET', `/api/jira/developer/${encodeURIComponent(key)}`),
  runRegression: (run: string, dryRun = false) => request<LaunchResult>('POST', '/api/regression', { run, dryRun }),
  runSmoke: (site: string) => request<LaunchResult>('POST', '/api/smoke', { site }),
  queueTickets: (keys: string[], approvals: ApprovalDefaults | null = null) => request<AppState>('POST', '/api/queue', approvals ? { keys, approvals } : { keys }),
  removeQueued: (id: string) => request<AppState>('DELETE', `/api/queue/${encodeURIComponent(id)}`),
  moveQueued: (id: string, direction: 'up' | 'down') => request<AppState>('POST', `/api/queue/${encodeURIComponent(id)}/move`, { direction }),
  resumeLane: (site: string) => request<AppState>('POST', '/api/queue/resume', { site }),
  getActivity: (id: string) => request<{ items: ActivityItem[]; logFile: string }>('GET', `/api/automation/${encodeURIComponent(id)}/activity`),
  translateAutomation: (id: string, lang: Lang) => request<Automation>('POST', `/api/automation/${encodeURIComponent(id)}/translate`, { lang }),
  postJiraComment: (id: string, body: string) => request<Automation>('POST', `/api/automation/${encodeURIComponent(id)}/jira-comment`, { body }),
  dismissJiraComment: (id: string, dismissed: boolean) =>
    request<Automation>('POST', `/api/automation/${encodeURIComponent(id)}/jira-comment/dismiss`, { dismissed }),
  reviseVerdict: (id: string, verdict: Verdict, dev: QaPerson | null, body: string) =>
    request<Automation>('PUT', `/api/automation/${encodeURIComponent(id)}/verdict`, { verdict, dev, body }),
  createPreparedBugs: (id: string, bugs: { index: number; summary: string; assignee: QaPerson }[]) =>
    request<Automation>('POST', `/api/automation/${encodeURIComponent(id)}/prepared-bugs`, { bugs }),
  saveSlackWebhook: (webhook: string) => request<SlackState>('PUT', '/api/slack', { webhook }),
  testSlack: () => request<{ ok: true }>('POST', '/api/slack/test', {}),
  updateReportBugs: (id: string, lang: Lang, bugs: ReportBugEdit[]) =>
    request<Automation>('PUT', `/api/automation/${encodeURIComponent(id)}/bugs`, { lang, bugs }),
  askAssistant: (messages: AssistantTurn[]) => request<AssistantReply>('POST', '/api/assistant', { messages }),
  stopAutomation: (id: string) => request<Automation>('POST', `/api/automation/${encodeURIComponent(id)}/stop`, {}),
  deleteAutomation: (id: string) => request<void>('DELETE', `/api/automation/${encodeURIComponent(id)}`),
  refreshJira: () => request<JiraState>('POST', '/api/jira/refresh', {}),
  checkSetup: () => request<AppState>('POST', '/api/setup/check', {}),
  checkUpdates: () => request<AppState>('POST', '/api/updates/check', {}),
  getTeam: () => request<TeamView>('GET', '/api/team'),
  teamFolders: () => request<{ suggestions: string[] }>('GET', '/api/team/folders'),
  joinTeam: (folder: string, name: string) => request<TeamView>('PUT', '/api/team', { folder, name }),
  leaveTeam: () => request<TeamView>('DELETE', '/api/team'),
  getProfile: () => request<QaProfile>('GET', '/api/profile'),
  saveProfile: (profile: { tester: QaTester; tcExecutor: QaPerson | null }) =>
    request<{ profile: QaProfile; setup: SetupState | null }>('PUT', '/api/profile', profile),
  jiraMyself: () => request<QaPerson>('GET', '/api/jira/myself'),
  jiraAssignee: (key: string) => request<{ assignee: QaPerson | null }>('GET', `/api/jira/assignee/${encodeURIComponent(key)}`),
  searchJiraUsers: (query: string) => request<QaPerson[]>('GET', `/api/jira/users?query=${encodeURIComponent(query)}`),
};
