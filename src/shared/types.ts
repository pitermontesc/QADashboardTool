/** Domain model shared by the server and the UI. */

/** UI languages. */
export const LANGUAGES = ['es', 'en'] as const;
export type Lang = (typeof LANGUAGES)[number];

/** UI theme: `system` follows the OS light or dark mode. */
export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const RESULTS = ['passed', 'failed', 'blocked', 'progress'] as const;
export type Result = (typeof RESULTS)[number];

export interface TestType {
  id: string;
  name: string;
  /** Major suite (Smoke, Regression…): highlighted on the dashboard. */
  major: boolean;
  color: string;
}

export interface TestRunInput {
  /** Local date in YYYY-MM-DD format. */
  date: string;
  typeId: string;
  title: string;
  ticket: string;
  env: string;
  result: Result;
  passed: number | null;
  failed: number | null;
  blocked: number | null;
  bugs: number | null;
  minutes: number | null;
  notes: string;
  /**
   * A rehearsal (a regression in test mode, or one marked by hand): it stays in Runs with its report,
   * but the dashboard's numbers and charts leave it out.
   */
  testMode: boolean;
}

export interface TestRun extends TestRunInput {
  id: string;
  createdAt: number;
}

/** Site under test (QA, STG…): the smoke test runs there, and tickets in its Jira status are validated there. */
export interface QaSite {
  /** Short, stable identifier (qa, stg…); used by the API and the buttons. */
  id: string;
  name: string;
  url: string;
  /** Environment of the test runs recorded for this site. */
  env: string;
  /** Jira status of the tickets tested on this site (On Develop, On Staging…); empty if none. */
  jiraStatus: string;
}

/** Sites, Claude Code skills and test run domains: all configurable in the settings. */
export interface QaConfig {
  sites: QaSite[];
  /** Site the regression runs against. */
  regressionSiteId: string;
  skills: { orchestrator: string; smoke: string; regression: string };
  /** Domains accepted in test run links (testomat.io…). */
  testRunHosts: string[];
  /** Jira status the [TC] items of a ticket go to when it passes, for the TC executor (On Develop). */
  tcStatus: string;
}

export interface Settings {
  types: TestType[];
  envs: string[];
  /** URL the ticket key is appended to in order to link it. */
  ticketBase: string;
  /** Language of the UI and of Claude's reports. */
  language: Lang;
  theme: Theme;
  qa: QaConfig;
  /** Runs a day the "Your day" ring counts toward. */
  dailyGoal: number;
  /** The approvals the tester gave the last time they launched the orchestrator: the dialog starts from them (v1.44.0). */
  launchApprovals: ApprovalDefaults;
  /**
   * The tester has confirmed the approvals once (v1.49.0): from then on ▷ Run launches with them directly
   * and the dialog opens only from the ticket's Options button.
   */
  approvalsConfirmed: boolean;
}

/** Data changes the tester can approve before launching the orchestrator (v1.44.0). */
export const APPROVAL_DATA = ['create', 'receive', 'close', 'massUpload', 'setting'] as const;
export type ApprovalData = (typeof APPROVAL_DATA)[number];

/** What the approvals dialog remembers between launches: never the developer (one per ticket). */
export interface ApprovalDefaults {
  data: ApprovalData[];
  /** Which shop or site setting may be changed (only with `setting`); free text, cleaned before it reaches the prompt. */
  settingNote: string;
  /** Anything else the tester allows; free text, cleaned. */
  other: string;
}

/**
 * The tester's answers to the orchestrator's gate questions, given in the dashboard before launch:
 * an unattended run cannot ask them (v1.44.0).
 */
export interface TesterApprovals extends ApprovalDefaults {
  /** Developer to return the ticket to and to assign PASSED W/F bugs to; null: the previous assignee Jira shows. */
  dev: QaPerson | null;
}

export interface JiraTicket {
  key: string;
  summary: string;
  status: string;
  type: string;
  /** Jira priority name (Highest, High, Medium…); empty if Jira did not send one. */
  priority: string;
  /** When the ticket was created (ms); null if unknown (tickets cached before v1.15.0). */
  created: number | null;
  /** Key of its parent (the epic, usually); empty if none. */
  epic: string;
  /** Keys of the tickets it "is blocked by" in Jira. */
  blockedBy: string[];
}

/** Jira state visible to the UI: never includes the token. */
export interface JiraState {
  site: string;
  email: string;
  /** Jira board link; when set, tickets come from that board. */
  board: string;
  jql: string;
  hasToken: boolean;
  tickets: JiraTicket[];
  fetchedAt: number | null;
  /**
   * none: site, email or token missing · pending: configured but not tested yet ·
   * connected: the last query worked · error: the last query failed (see `error`).
   */
  connection: JiraConnection;
  error: string | null;
}

export type JiraConnection = 'none' | 'pending' | 'connected' | 'error';

export interface JiraConfigInput {
  site: string;
  email: string;
  board: string;
  jql: string;
  /** Empty or omitted = keep the saved token. */
  token?: string;
}

export type AutomationKind = 'smoke' | 'regression' | 'orchestrator';
/** GO / NO-GO for smoke and regression; PASSED… / BLOCKED for the ticket orchestrator. */
/** GO W/C: GO WITH CAVEATS, no failure but warnings or skipped areas to review before the release. */
export const VERDICTS = ['GO', 'GO W/C', 'NO-GO', 'PASSED', 'PASSED W/F', 'FAILED', 'BLOCKED'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const STEP_STATUSES = ['passed', 'failed', 'blocked', 'skipped'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export interface ReportStep {
  name: string;
  status: StepStatus;
  notes: string;
}

/** Tested area (Login, Work Orders…) with its steps. */
export interface ReportModule {
  name: string;
  status: StepStatus;
  /** It passed, but with a caveat to review (a smoke's GO W/C areas). */
  warning: boolean;
  minutes: number | null;
  notes: string;
  steps: ReportStep[];
}

export interface ReportBug {
  title: string;
  severity: string;
  /** Jira key of the bug, if one was created. */
  key: string;
  link: string;
  module: string;
}

/** A bug as edited from the report: `from` is its position in the list shown before editing (null if it is new). */
export interface ReportBugEdit extends ReportBug {
  from: number | null;
}

/**
 * A Jira change prepared by Claude and made by the app with the QA's Jira token when they publish.
 * `key` is a ticket key or `$name`, the issue a previous `create` step made.
 */
export type JiraStep = (
  | { op: 'transition'; key: string; to: string }
  | { op: 'assign'; key: string; accountId: string; name: string }
  | {
      op: 'create';
      ref: string;
      project: string;
      issueType: string;
      summary: string;
      description: string;
      assignee: string;
      fields: Record<string, string | number>;
      /** Ticket (or `$name`) the new issue is linked to, with `linkType`; empty for none. */
      relatesTo: string;
      linkType: string;
    }
) & {
  done: boolean;
  /** The status it ended in (transition), or the key of the new issue (create). */
  result: string;
  /** Why it failed the last time; empty if it did not. */
  error: string;
};

/** QA comment for Jira that Claude prepares; the app posts it in one click if Claude could not. */
export interface JiraComment {
  /** Ticket the comment belongs to (e.g. AVM-6926). */
  key: string;
  /** Markdown text, as written by the skill. */
  body: string;
  posted: boolean;
  /** Link to the comment posted from the app. */
  url: string;
  /** Dismissed from the app (for example, because another comment was already posted by hand): it is not posted. */
  dismissed: boolean;
  /** Jira changes Claude prepared to follow the comment, in order; the app makes them when the QA publishes. */
  steps: JiraStep[];
  /** Steps in the report that could not be read or point outside this ticket: they are not made. */
  skippedSteps: string[];
}

/** What the app does, in order, to create a prepared PASSED W/F bug. */
export const BUG_STEPS = ['create', 'description', 'link', 'gif', 'check', 'slack'] as const;
export type BugStep = (typeof BUG_STEPS)[number];
export interface BugStepState {
  status: 'done' | 'failed' | 'skipped';
  /** Why it failed or was skipped (Jira's or Slack's message), or what it found. */
  note: string;
}

/**
 * A bug for a PASSED W/F finding that the orchestrator re-reproduced and prepared but could not create
 * (unattended run): the tester picks and creates it from the report (v1.44.0).
 */
export interface PreparedBug {
  /** Finding id in the QA comment (F-2). */
  finding: string;
  /** Re-reproduction verdict: CONFIRMED (2/2), INTERMITTENT (1/3). */
  repro: string;
  summary: string;
  assigneeAccountId: string;
  assigneeName: string;
  /** Markdown, in the avm-bug-reporter format. */
  descriptionMd: string;
  /** The reproduction GIF's file name in ~/Downloads; empty if none. */
  gifFile: string;
  /** The ticket it was found on. */
  sourceKey: string;
  /** Key of the bug once Jira made it: it is never created twice. */
  key: string;
  /** How each step went; a step not listed is still to do. */
  steps: Partial<Record<BugStep, BugStepState>>;
}

/** Detailed QA report Claude sends when it finishes: modules, steps and bugs. */
export interface AutomationDetails {
  /** Version or build tested, if visible on the site. */
  build: string;
  modules: ReportModule[];
  bugs: ReportBug[];
  /** Observations, risks, or what was left untested. */
  notes: string;
  jiraComment: JiraComment | null;
  /** PASSED W/F bugs the orchestrator prepared for the tester to create (v1.44.0; missing in reports from older apps, a teammate's included). */
  preparedBugs?: PreparedBug[];
}

/** Summary and report translated to another language (the Jira comment is not translated). */
export interface ReportTranslation {
  summary: string;
  details: AutomationDetails | null;
}

/** Run launched with Claude Code from the app (smoke, regression or orchestrator); Claude reports the result when it finishes. */
export interface Automation {
  id: string;
  kind: AutomationKind;
  /** What is tested: "QA", "STG", the testomat.io test run, or the ticket key. */
  target: string;
  /** Test run record title, without the verdict. */
  title: string;
  env: string;
  startedAt: number;
  finishedAt: number | null;
  verdict: Verdict | null;
  summary: string;
  link: string;
  /** Detailed report; null if Claude only sent the summary. */
  details: AutomationDetails | null;
  /** Test run record that mirrors it: "In progress" when launched, with the verdict when finished. */
  runId: string | null;
  /** Background Claude Code process while it runs (used to stop it). */
  pid: number | null;
  /** Run log (Claude Code stream-json). */
  logFile: string;
  /** Language Claude wrote the summary and report in. */
  lang: Lang;
  /** Translations of the summary and report, made when the app is viewed in another language. */
  translations: Partial<Record<Lang, ReportTranslation>>;
  /** Test mode: Claude only reads Jira and testomat.io; it creates, marks and posts nothing there. */
  dryRun: boolean;
  /** Orchestrator with full coverage: every agent of the skill runs, whatever the ticket size. */
  fullCoverage: boolean;
  /**
   * Id of the QA site it runs on: its lane, where runs go one at a time. Empty in runs from before
   * v1.15.0 (their lane is worked out from the kind, target and environment).
   */
  site: string;
  /** Jira issue type of an orchestrator run's ticket (Bug, Story…), for duration estimates; empty if unknown. */
  ticketType: string;
  /** Set when the run came from the queue: its batch ("Validate all" click or single launch) and automatic retries so far. */
  queued: { batch: string; retries: number } | null;
  /** Orchestrator: what the tester approved before launch, with the developer the app resolved; null if launched without the dialog (missing before v1.44.0). */
  approvals?: TesterApprovals | null;
}

/** A run waiting for its site's lane to be free. */
export interface QueueItem {
  id: string;
  kind: AutomationKind;
  /** Ticket key, site name (smoke) or test run link (regression), as in Automation.target. */
  target: string;
  /** Lane: id of the QA site it runs on. */
  site: string;
  dryRun: boolean;
  /** Orchestrator with full coverage (see Automation.fullCoverage). */
  fullCoverage: boolean;
  addedAt: number;
  /** Runs queued together ("Validate all" or one launch): a summary is shown when the whole batch is done. */
  batch: string;
  /** Automatic retries so far (a run BLOCKED by the environment is retried once). */
  retries: number;
  /** Orchestrator: the tester's approvals, given when it was queued (v1.44.0). */
  approvals?: TesterApprovals | null;
}

/** Summary of a finished batch of queued runs. */
export interface QueueBatchDone {
  batch: string;
  at: number;
  /** Final verdict of each run (the last attempt), by verdict. */
  verdicts: Partial<Record<Verdict, number>>;
  /** From the first start to the last end. */
  minutes: number;
}

/** A queued run that was dropped when its turn came (e.g. the ticket left its Jira status). */
export interface QueueSkip {
  id: string;
  kind: AutomationKind;
  target: string;
  reason: string;
  at: number;
}

export interface QueueState {
  /** In order: within each lane, the first one starts when the lane is free. */
  items: QueueItem[];
  /** Lanes that stopped because a run could not start (site id → error); "Resume" clears it. */
  paused: Record<string, string>;
  /** Last runs dropped from the queue, newest first. */
  skipped: QueueSkip[];
  /** Last finished batches, newest first. */
  finished: QueueBatchDone[];
}

/** One step of Claude's progress, read from its log. */
export interface ActivityItem {
  kind: 'start' | 'text' | 'tool' | 'result' | 'error';
  text: string;
}

/** What the assistant proposes to do; the app only runs it if the user confirms. */
export type AssistantAction =
  | { type: 'run_smoke'; site: string }
  | { type: 'run_regression'; run: string }
  | { type: 'run_orchestrator'; key: string }
  | { type: 'create_run'; run: TestRunInput }
  | { type: 'post_jira_comment'; automationId: string }
  | { type: 'open_report'; automationId: string };

export interface AssistantTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantReply {
  reply: string;
  actions: AssistantAction[];
}

/** A person in the QA profile: their Jira name and accountId. */
export interface QaPerson {
  name: string;
  accountId: string;
}

/** The tester in the QA profile: a Jira person, with their Slack member ID if they gave it. */
export interface QaTester extends QaPerson {
  /** Slack member ID (`U0123ABCD45`): the orchestrator sends the tester a one-line Slack notice per bug it creates. */
  slackUserId?: string;
}

/**
 * The QA profile the AVM skills read (`~/.config/avm-qa/profile.json`): who runs them, to assign
 * tickets and sign reports, and who runs the TCs once a ticket passes QA.
 */
export interface QaProfile {
  /** Where it is, with the home folder as `~`. */
  file: string;
  exists: boolean;
  /** The file exists but is not JSON the app can read. */
  unreadable: boolean;
  tester: QaTester | null;
  tcExecutor: QaPerson | null;
}

/** A QA in the team view: their runs and reports, as their app shared them in the team folder. */
export interface TeamMember {
  /** Stable id of that person's app (not their email or Jira account). */
  id: string;
  name: string;
  /** Version of the app that wrote the file. */
  app: string;
  /** When their app last wrote it. */
  updatedAt: number;
  /** The file in the team folder. */
  file: string;
  /** This Mac's own data. */
  me: boolean;
  types: TestType[];
  runs: TestRun[];
  automations: Automation[];
  /** Runs waiting in their queue (files from before v1.23.0 have none). */
  queue: TeamQueueItem[];
}

/** What the team sees of a queued run: what and where, not the batch or retries. */
export type TeamQueueItem = Pick<QueueItem, 'kind' | 'target' | 'site' | 'addedAt'>;

/**
 * A teammate's work on a ticket: they are validating it now, it waits in their queue, or their
 * last run on a site tested it (a BLOCKED one tested nothing and is not a claim).
 */
export interface TicketClaim {
  key: string;
  state: 'running' | 'queued' | 'validated';
  /** The teammate's name. */
  by: string;
  /** Started (running), queued (queued) or finished (validated). */
  at: number;
  /** Validated only. */
  verdict: Verdict | null;
  /** Site id and environment of the run on the teammate's Mac (empty for runs from before v1.15.0). */
  site: string;
  env: string;
}

/** The team view: where it is shared, and what this app sees there. */
export interface TeamState {
  /** The synced folder the team shares; empty when this app is not in a team. */
  folder: string;
  /** The name the team sees for this app's data. */
  name: string;
  /** This app's file in the folder (empty until the first write). */
  ownFile: string;
  /** When this app last wrote its file. */
  writtenAt: number | null;
  /** When the folder was last read. */
  readAt: number | null;
  /** The folder could not be read or written (missing, not synced, no permission). */
  error: string | null;
  /** What teammates are doing on tickets, to avoid validating one twice (empty when not in a team). */
  claims: TicketClaim[];
}

/** GET /api/team: the state, everyone's data (this Mac's first) and files that could not be read. */
export interface TeamView extends TeamState {
  members: TeamMember[];
  problems: { file: string; error: string }[];
}

/** A published version of the app (a GitHub release). */
export interface ReleaseInfo {
  version: string;
  /** The release page. */
  url: string;
  publishedAt: number | null;
  /** What changed, as written in the release (plain text). */
  notes: string;
  /** The installers: a .dmg and a .zip per Mac architecture. */
  downloads: { name: string; url: string; arch: 'arm64' | 'x64'; kind: 'dmg' | 'zip' }[];
}

/** Whether a newer version of the app is published. */
export interface UpdateState {
  current: string;
  /** This Mac's architecture: which installer to offer. */
  arch: string;
  latest: ReleaseInfo | null;
  /** `latest` is newer than `current`. */
  available: boolean;
  checkedAt: number | null;
  /** The last check failed (no connection, GitHub down); the app keeps working. */
  error: string | null;
}

/** Something this Mac needs for runs with Claude. */
export type SetupCheckId = 'claude' | 'login' | 'skills' | 'plugin' | 'chrome' | 'profile' | 'jira' | 'jmeter';
/** `invalid`: the QA profile exists but lacks the tester's name or accountId, or the plugin is older than the app needs. `unknown`: it could not be checked. */
export type SetupStatus = 'ok' | 'missing' | 'invalid' | 'unknown';

export interface SetupCheck {
  id: SetupCheckId;
  status: SetupStatus;
  /** Missing, it stops runs with Claude from launching; the others are only advice. */
  required: boolean;
  /** What was found: Claude's version, the tester's name, the Jira site, the skills that are missing. */
  detail: string;
}

/** One configured skill, and whether Claude Code has it. */
export interface SkillCheck {
  kind: AutomationKind;
  name: string;
  status: SetupStatus;
  /** The app changed the name to the one Claude Code has (for example, with the plugin's prefix). */
  renamedFrom?: string;
}

/** Whether this Mac is ready for runs with Claude Code, and what to fix if not. */
export interface SetupState {
  checkedAt: number;
  /** No required check is missing: runs with Claude can launch. */
  ready: boolean;
  checks: SetupCheck[];
  skills: SkillCheck[];
}

export const SCENARIO_PRIORITIES = ['critical', 'high', 'medium'] as const;
/** How much a scenario matters for the app's users: critical first. */
export type ScenarioPriority = (typeof SCENARIO_PRIORITIES)[number];
export const SCENARIO_COVERAGE = ['none', 'in-progress', 'scripted'] as const;
/** Whether a performance script covers it: none yet, being written, or done. */
export type ScenarioCoverage = (typeof SCENARIO_COVERAGE)[number];
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** One API call a scenario makes, as a performance script needs it. */
export interface ScenarioRequest {
  method: HttpMethod;
  /** Path with its variables in braces: /api/work-order-details/{workOrderId}. */
  path: string;
  /** Parameters, body or anything the script needs to know. */
  notes: string;
  /** What it took when it was measured (ms, KB); null if not measured. */
  baselineMs: number | null;
  sizeKb: number | null;
  /** Seen in the app's traffic; false when it is still to be captured (write flows). */
  captured: boolean;
}

/** A critical or main flow of the app under test, written so any QA can follow it and script it. */
export interface ScenarioInput {
  /** Module of the app under test (Work Orders, Reports…). */
  module: string;
  title: string;
  priority: ScenarioPriority;
  /** Reads data only, or creates or changes it. */
  kind: 'read' | 'write';
  /** Why it matters. */
  goal: string;
  preconditions: string;
  /** What the user does, one step per item. */
  steps: string[];
  requests: ScenarioRequest[];
  testData: string;
  /** Expected load: users, iterations, think time. */
  load: string;
  /** Target response time, for example "p95 < 2 s". */
  sla: string;
  coverage: ScenarioCoverage;
  /** Where the script is (path or link); empty while there is none. */
  script: string;
  notes: string;
  /** Language the texts are written in; the server takes the app's language when it is missing. */
  lang?: Lang;
}

/** The texts of a scenario a QA reads: what is translated when the app is in the other language. */
export interface ScenarioText {
  title: string;
  goal: string;
  preconditions: string;
  steps: string[];
  testData: string;
  load: string;
  sla: string;
  notes: string;
  /** The notes of each API call, in the order of `requests`. */
  requestNotes: string[];
}

export interface Scenario extends ScenarioInput {
  id: string;
  createdAt: number;
  updatedAt: number;
  lang: Lang;
  /** Its texts in the other language, made with Claude when the app is viewed in it (v1.32.0). */
  translations: Partial<Record<Lang, ScenarioText>>;
}

/** A review of the scenarios against the app (every two weeks). */
export interface ScenarioReview {
  at: number;
  /** Who did it (the team name of this app; empty if none). */
  by: string;
  notes: string;
}

export interface ScenariosState {
  items: Scenario[];
  /** Modules of the app under test the scenarios must cover, for the coverage map. */
  modules: string[];
  /** Newest first. */
  reviews: ScenarioReview[];
}

/** Why a 1-user check did not check the scenario. */
export type PerfProblem =
  | 'no-folder' | 'no-python' | 'no-jmeter' | 'no-users' | 'bad-users' | 'no-data' | 'unknown-plan'
  /** Sign-in failed, so the plan was not run: retrying a wrong password could lock the test user. */
  | 'sign-in' | 'timeout' | 'failed'
  /** The script writes and the scripts do not run it from the app yet: what it does cannot be undone, and the team has not agreed to it. */
  | 'blocked'
  /** The script closes work orders, which is never done on Test: it runs only on Stage (v1.44.1). */
  | 'stage-only'
  /** The script writes, but its scenario is a read one: it was not run, because nobody confirmed that it writes. */
  | 'writes';

/** One API call of a 1-user check. */
export interface PerfCall {
  /** "GET /api/parts/{partId}", as in the plan. */
  name: string;
  times: number;
  failed: number;
  medianMs: number;
  maxMs: number;
  /** What it took when the scenario was captured; null if it was not measured. */
  referenceMs: number | null;
  kb: number;
  /** What the first failed answer said; empty if none failed. */
  why: string;
  /** The HTTP codes it answered with ("200", "500"…), when the check says them (v1.44.0). */
  codes?: string[];
}

/** Where a 1-user check runs: Test (test.alpinedatasolutions.com) or Stage (staging.alpinevm.com) (v1.44.0). */
export type PerfSite = 'test' | 'stage';
export const PERF_SITES: readonly PerfSite[] = ['test', 'stage'];

/** The last 1-user check of a scenario (v1.35.0). */
export interface PerfCheck {
  /** Plan that was run, from the scenario's script: a check of another plan no longer counts. */
  plan: string;
  startedAt: number;
  finishedAt: number;
  ok: boolean;
  calls: PerfCall[];
  /** Where it ran; checks from before v1.44.0 ran on test. */
  site?: PerfSite;
  /** The host the check says it ran against. */
  where?: string;
  /** Its JMeter results, inside performance/ (checks/2026-12-23-141600). */
  folder?: string;
  /** The report for developers the app saved because the check found something, as the user reads the path. */
  report?: string;
  /** The Jira issue created from this check to report it. */
  jira?: { key: string; at: number };
}

/**
 * What the checks of the current round are doing, line by line, by scenario (v1.45.0). Kept only in memory, for
 * the round in progress or the last one; each scenario keeps its last lines.
 */
export interface PerfLive {
  /** When the round began: a new round starts a new list. */
  roundStartedAt: number | null;
  scenarios: PerfLiveScenario[];
}

export interface PerfLiveScenario {
  scenarioId: string;
  startedAt: number;
  /** null while it runs. */
  finishedAt: number | null;
  /** Earlier lines left out to keep the last ones. */
  dropped: number;
  lines: { at: number; text: string }[];
}

/** A call of a scenario that the app one site runs no longer makes, as `tools/callcheck.py` found it (v1.46.0). */
export interface CallMissing {
  scenarioId: string;
  method: HttpMethod;
  path: string;
  /** The words of its path the app's code no longer has (close-preview). */
  words: string[];
  /** Paths of the same service that look most like it, with its variable names. */
  suggestions: string[];
}

/** The last check of one site's app: which version (its main-*.js) and when. */
export interface CallSiteCheck {
  bundle: string;
  checkedAt: number;
  /** Why the last try could not read the site; the result before it stays. */
  error?: string;
}

/** A call no longer in the app of one site or both, for the QA to confirm what to do. */
export interface CallChange {
  scenarioId: string;
  method: HttpMethod;
  path: string;
  /** The sites whose app no longer makes it. */
  sites: PerfSite[];
  words: string[];
  suggestions: string[];
}

/** What changed in performance/ once a QA confirmed a call: the plans rebuilt, the ones to change by hand (v1.46.0). */
export type CallFilesOutcome =
  | { rebuilt: string[]; byHand: string[]; notInFiles: number; errors: string[] }
  | { problem: 'no-folder' | 'no-script' | 'no-python' | 'no-site' | 'failed'; message: string };

/** Whether the scenarios' calls are still in the app each site runs (v1.46.0). */
export interface CallsState {
  running: boolean;
  /** Why it cannot check: no performance/ folder (or one without tools/callcheck.py), or no python3. */
  problem: 'no-folder' | 'no-script' | 'no-python' | null;
  sites: Partial<Record<PerfSite, CallSiteCheck>>;
  /** Without the ones a QA kept. */
  changes: CallChange[];
  /** How many a QA kept: they come back when the sites missing them change. */
  kept: number;
}

/**
 * The shape of a call's answer as a 1-user check saw it: each field's path (`$.items[].id`) and its JSON types
 * (`number`, `string|null`…), never a value. A key that is not a name (an id, a date) is written `*` (v1.47.0).
 */
export type AnswerShape = Record<string, string>;

/** A field whose JSON type changed: it was a number and now comes as a string, for example. */
export interface AnswerRetyped {
  path: string;
  was: string;
  now: string;
}

/**
 * An answer of a scenario's call that no longer has the shape the QA accepted, on one site, for the QA to confirm
 * (v1.47.0). Fields that come empty (an empty list, a null object) count as unknown, not gone.
 */
export interface AnswerChange {
  scenarioId: string;
  site: PerfSite;
  /** The call as the plan names it: "GET /api/assets/{assetId}". */
  call: string;
  /** The check that saw it. */
  at: number;
  gone: string[];
  added: string[];
  retyped: AnswerRetyped[];
  /** Of the gone or retyped fields, the ones the scenario's script reads: the check likely fails until it changes. */
  read: string[];
  /** The script that reads them, inside performance/ (assets/asset-detail.jmx). */
  script: string;
}

export interface PerfState {
  running: { scenarioId: string; startedAt: number; site?: PerfSite } | null;
  /** Scenarios waiting for their turn: they are checked one at a time. */
  waiting: string[];
  /** The current round, or the last one: every scenario in it, in order, without the stopped ones. */
  round: { startedAt: number; ids: string[]; site?: PerfSite } | null;
  /** Checks that could not run, by scenario id, until the next round. */
  problems: Record<string, PerfProblem>;
  /** By scenario id. */
  checks: Record<string, PerfCheck>;
  /** Whether the scenarios' calls are still in each site's app (v1.46.0). */
  calls?: CallsState;
  /** Answers that no longer have the shape the QA accepted (v1.47.0). */
  answers?: AnswerChange[];
}

export interface AppState {
  settings: Settings;
  runs: TestRun[];
  jira: JiraState;
  automations: Automation[];
  /** Runs waiting for their site's lane. */
  queue: QueueState;
  /** Reports currently being translated to the app language. */
  translating: number;
  /** Demo mode: sample data and simulated Jira/Claude. */
  demo: boolean;
  /** What this Mac has for runs with Claude; null until the first check finishes. */
  setup: SetupState | null;
  /** Updates: null in the demo and before the first check is asked for. */
  update: UpdateState | null;
  /** The team folder this app shares in. */
  team: TeamState;
  /** Critical scenarios of the app under test, for performance scripts. */
  scenarios: ScenariosState;
  /** 1-user checks of the scenarios' performance scripts. */
  perf: PerfState;
  /** The Slack webhook for bug notices: whether there is one, never the URL itself (v1.44.0). */
  slack: SlackState;
}

/** What the UI sees of the Slack Incoming Webhook: never its URL. */
export interface SlackState {
  configured: boolean;
  /** The webhook's last characters, to tell which one is saved (…a1B2). */
  hint: string;
}

export interface Backup extends Settings {
  runs: TestRun[];
  /** QA reports; backups from before v1.14.0 do not have them (importing one keeps the current reports). */
  automations?: Automation[];
}

/** Why an automatic copy of the data file was taken. */
export type BackupReason = 'daily' | 'before-import' | 'before-restore' | 'manual';

/** An automatic copy of the data file, in `backups/` next to it. */
export interface BackupInfo {
  name: string;
  /** When the copy was taken. */
  at: number;
  reason: BackupReason;
  size: number;
  runs: number;
  reports: number;
}

export interface BackupList {
  dir: string;
  /** Newest first. */
  items: BackupInfo[];
  /** The copy just made by "Back up now". */
  created?: string;
}
