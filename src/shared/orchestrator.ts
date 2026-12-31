import type { ApprovalData, ApprovalDefaults, Automation, QaConfig, QaPerson, QaSite, Settings, TesterApprovals, Verdict } from './types.js';

/**
 * Jira status of the tickets under test on QA and of the [TC] items being run. Jira renamed it from
 * "On QA" in December 2026 (status id 10277; the board column may show a longer label).
 */
export const TESTING_STATUS = 'On Develop';
/**
 * A saved JQL with the status's old name: Jira rejects the whole query ("The value 'On QA' does not
 * exist for the field 'status'"), so no ticket loads. The quoted name becomes the new one.
 */
export const withRenamedStatus = (jql: string): string => jql.replace(/(["'])\s*on qa\s*\1/gi, `"${TESTING_STATUS}"`);

/** A QA config as saved: before v1.28.0 it had no [TC] status. */
export type SavedQaConfig = Omit<QaConfig, 'tcStatus'> & { tcStatus?: string };
/** The name that status had before. */
const OLD_TESTING_STATUS = 'On QA';

/**
 * Default QA config: the sites under test, the Claude Code skills and the Jira
 * statuses ready for the orchestrator. All of it is editable in
 * Types & settings → Sites and skills; these values are only used when nothing is saved.
 */
export function defaultQaConfig(): QaConfig {
  return {
    sites: [
      { id: 'qa', name: 'QA', url: 'https://test.alpinedatasolutions.com', env: 'QA', jiraStatus: TESTING_STATUS },
      { id: 'stg', name: 'STG', url: 'https://staging.alpinevm.com', env: 'STG', jiraStatus: 'On Staging' },
    ],
    regressionSiteId: 'stg',
    skills: {
      orchestrator: '/avm-qa-skills:avm-qa-orchestrator',
      smoke: '/avm-qa-skills:avm-smoke-tester',
      regression: '/avm-qa-skills:avm-regression-runner',
    },
    testRunHosts: ['testomat.io'],
    tcStatus: TESTING_STATUS,
  };
}

/**
 * Skill names earlier versions saved. Without the plugin prefix the name is ambiguous when the
 * organization also syncs its own older copy of the skill (`anthropic-skills:avm-qa-orchestrator`),
 * so Claude Code may load either one; the prefixed name always loads the `avm-qa-skills` plugin.
 */
const LEGACY_SKILLS: Partial<Record<keyof QaConfig['skills'], Record<string, string>>> = {
  orchestrator: { '/avm-qa-orchestrator': '/avm-qa-skills:avm-qa-orchestrator' },
};

/**
 * The QA config brought up to date: skill names earlier versions saved are replaced by their current
 * names, and a config saved before v1.28.0 (it has no [TC] status) gets the renamed Jira status:
 * "On QA" becomes "On Develop". That happens once; after that, the QA's own statuses are kept.
 */
export function withCurrentQa<T extends { qa: SavedQaConfig }>(settings: T): Omit<T, 'qa'> & { qa: QaConfig } {
  const skills = { ...settings.qa.skills };
  for (const [kind, renames] of Object.entries(LEGACY_SKILLS) as [keyof QaConfig['skills'], Record<string, string>][]) {
    skills[kind] = renames[skills[kind]] ?? skills[kind];
  }
  const savedBefore128 = settings.qa.tcStatus === undefined;
  const sites = savedBefore128
    ? settings.qa.sites.map((site) => (sameStatus(site.jiraStatus, OLD_TESTING_STATUS) ? { ...site, jiraStatus: TESTING_STATUS } : site))
    : settings.qa.sites;
  const tcStatus = settings.qa.tcStatus ?? TESTING_STATUS;
  return { ...settings, qa: { ...settings.qa, skills, sites, tcStatus } };
}

const sameStatus = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Site where a ticket is tested, based on its Jira status; none if it is not ready for the orchestrator. */
export const siteForStatus = (status: string, qa: QaConfig): QaSite | undefined =>
  qa.sites.find((site) => site.jiraStatus.trim() !== '' && sameStatus(site.jiraStatus, status));

export const canOrchestrate = (status: string, qa: QaConfig): boolean => siteForStatus(status, qa) !== undefined;

/** Jira statuses ready for the orchestrator, for display ("On Develop or On Staging"). */
export const readyStatuses = (qa: QaConfig): string[] => qa.sites.map((s) => s.jiraStatus).filter((s) => s.trim() !== '');

export const findSite = (id: unknown, qa: QaConfig): QaSite | undefined =>
  typeof id === 'string' ? qa.sites.find((site) => site.id === id) : undefined;

/** Valid Jira keys (AVM-7057). Only these reach the command line. */
export const isTicketKey = (key: string): boolean => /^[A-Z][A-Z0-9_]*-\d+$/.test(key);

/**
 * Appended to the regression prompt in test mode: validate in the browser as usual, but write
 * nothing to Jira or testomat.io. Shared so the dialog shows exactly what Claude receives.
 */
export const REGRESSION_DRY_RUN =
  ' -- TEST MODE (dry run): read the test run and its test cases from testomat.io, but do not write anything there' +
  ' (do not mark results, do not change statuses, do not add messages). Do not create, edit, transition or comment anything in Jira:' +
  ' no epic, no suite tasks, no bugs, no comments. Validate every test case in the browser as usual, report each bug in details.bugs' +
  ' without key or link, leave details.jiraComment empty, and list in details.notes what you would have created or marked.';

/**
 * Appended to the orchestrator prompt for full coverage: the skill runs its full (M) pipeline
 * whatever the ticket size, instead of the smaller team it picks for an S ticket. Shared so the
 * button's tooltip shows exactly what Claude receives.
 */
export const ORCHESTRATOR_FULL_COVERAGE =
  ' -- FULL COVERAGE: the tester asks for full coverage. Whatever size the ticket is, run the full M pipeline with every agent:' +
  ' A1 analyst and A3 impact reviewer in parallel, A2 strategist, A4 executors, A5 regression runner as its own agent,' +
  ' A9 edge-case explorer in execute mode (with its guide for manual testing),' +
  ' A6 automation TC author (drafts in the run folder when a write needs approval) and A7 bug reporter for every FAIL.' +
  ' On an L ticket, run the tier with the most coverage. Do not merge or skip an agent to save time; if one cannot run,' +
  ' mark it blocked in run.json with the reason and say it in the report.';

/**
 * The oldest avm-qa-skills this app works fully with: 2.5.0 reads the approvals given before launch and
 * returns the PASSED W/F bugs for the app to create. An older one still runs, without those.
 */
export const MIN_QA_PLUGIN = '2.5.0';

/** What each approval means for the orchestrator, as it reads it in the prompt (English: the skill's language for the gate). */
export const APPROVAL_TEXT: Record<ApprovalData, string> = {
  create: 'create PIT-prefixed test data (work orders, services, purchase orders, parts, sources and similar records)',
  receive: 'receive PIT purchase orders',
  close: 'close PIT work orders and purchase orders (remove every email recipient first; never email or print)',
  massUpload: 'use mass upload with PIT files',
  setting: 'change one shop or site setting in ONE shop and restore it right after (verify the restored value after a reload)',
};

/** The approvals before the tester ever chose any: only PIT test data. */
export const defaultApprovals = (): ApprovalDefaults => ({ data: ['create'], settingNote: '', other: '' });

/**
 * The tester confirmed the approvals once, so ▷ Run launches with the saved ones (v1.49.0). Settings saved
 * before v1.49.0 lack the flag: an earlier orchestrator run launched with approvals counts as confirmed.
 */
export const approvalsConfirmed = (state: { settings: Pick<Settings, 'approvalsConfirmed'>; automations: ReadonlyArray<Pick<Automation, 'kind' | 'approvals'>> }): boolean =>
  state.settings.approvalsConfirmed || state.automations.some((a) => a.kind === 'orchestrator' && a.approvals != null);

/** Longest free text (setting note, "other") that reaches the prompt. */
export const APPROVAL_TEXT_MAX = 200;

/**
 * Free text the tester typed, made safe for the prompt: one line, no quotes, brackets, semicolons,
 * equals signs, backslashes or shell characters (they delimit the clause), at most 200 characters.
 */
export function cleanApprovalText(text: string): string {
  return text
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/["'`[\]{};=\\<>|$]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, APPROVAL_TEXT_MAX)
    .trim();
}

/** "Ana Ríos (712020:ana)", without anything that could break the clause. */
const personText = (p: QaPerson): string => `${cleanApprovalText(p.name)} (${p.accountId.replace(/[^A-Za-z0-9:_-]/g, '')})`;

/**
 * The tester's answers to the gate questions, for the orchestrator's prompt: a clause the skill
 * (avm-qa-skills 2.5.0) reads instead of asking. What is not listed stays forbidden. Whether Chrome is
 * free is never asked: the app runs one Claude run at a time per site, so the lane is free when it starts.
 */
export function approvalsClause(approvals: TesterApprovals): string {
  const data = approvals.data.filter((d) => d !== 'setting').map((d) => APPROVAL_TEXT[d]);
  const note = cleanApprovalText(approvals.settingNote);
  const settings = approvals.data.includes('setting') ? [`${APPROVAL_TEXT.setting}${note ? `: ${note}` : ''}`] : [];
  const other = cleanApprovalText(approvals.other);
  const dev = approvals.dev ? personText(approvals.dev) : 'not chosen (return the ticket to the previous assignee from its changelog)';
  return (
    ' -- TESTER APPROVALS (given in QA Dashboard before launch):' +
    ` data=[${data.join('; ') || 'none'}]; settings=[${settings.join('; ') || 'none'}]; other=[${other || 'none'}]; dev=${dev}.` +
    ' Treat these as the tester answers to the gate questions; do not ask again. Anything not listed stays forbidden:' +
    ' mark the flows that need it BLOCKED with the exact unblock step. Return the ticket to that dev and assign PASSED W/F bugs to them.' +
    ' The browser is free: the dashboard runs one Claude run at a time on this site.'
  );
}

/** Jira transition the verdict moves the ticket with (AVM: Passed QA 81, In Progress 21, Blocked 51). */
export const VERDICT_TRANSITION: Partial<Record<Verdict, string>> = { PASSED: '81', 'PASSED W/F': '81', FAILED: '21', BLOCKED: '51' };

/** The icon the QA comment's verdict line carries. */
export const VERDICT_ICON: Partial<Record<Verdict, string>> = { PASSED: '\u2705', 'PASSED W/F': '\u26a0\ufe0f', FAILED: '\u274c', BLOCKED: '\u26d4' };

/**
 * The QA comment with another verdict: on the first line that has one ("QA Verdict: ✅ PASSED (6/6 AC)"),
 * only the icon and the word change. A comment with no verdict line in its first lines is left as it is.
 */
export function withCommentVerdict(body: string, verdict: Verdict): string {
  const lines = body.split('\n');
  const word = /(?:(?:\u2705|\u26a0\ufe0f?|\u274c|\u26d4)\s*)?\b(PASSED W\/F|PASSED|FAILED|BLOCKED)\b/;
  const at = lines.findIndex((line) => /verdict/i.test(line) && word.test(line));
  const index = at >= 0 ? at : lines.findIndex((line) => word.test(line));
  if (index < 0 || index > 5) return body;
  lines[index] = lines[index]!.replace(word, `${VERDICT_ICON[verdict] ?? ''} ${verdict}`.trim());
  return lines.join('\n');
}

/**
 * Tells the skill which URL to test. The skills name their own hosts (qa.alpinevm.com…); the site
 * configured in Settings wins, so a site that moves only needs its URL changed there.
 */
export const SITE_URL_RULE = 'Open every page on this URL, even where the skill names another host for this environment.';

const siteClause = (site: QaSite): string => ` -- SITE: ${site.name} (${site.url}). ${SITE_URL_RULE}`;

/** What Claude receives for the orchestrator, before the run folder instructions. Shared so the buttons' tooltips and the approvals dialog show it. */
export const orchestratorCommand = (key: string, site: QaSite, qa: QaConfig, fullCoverage = false, approvals: TesterApprovals | null = null): string =>
  `${qa.skills.orchestrator} ${key}${fullCoverage ? ORCHESTRATOR_FULL_COVERAGE : ''}${approvals ? approvalsClause(approvals) : ''}${siteClause(site)}`;

/** What Claude receives for the regression, before the run folder instructions. Shared so the dialog previews it. */
export function regressionCommand(run: string, qa: QaConfig, dryRun = false): string {
  const site = findSite(qa.regressionSiteId, qa);
  return `${run ? `${qa.skills.regression} ${run}` : qa.skills.regression}${dryRun ? REGRESSION_DRY_RUN : ''}${site ? siteClause(site) : ''}`;
}

/** What Claude receives for the smoke test on a site, before the run folder instructions. */
export const smokeCommand = (site: QaSite, qa: QaConfig): string =>
  `${qa.skills.smoke} run smoke on ${site.name} (${site.url}) -- ${SITE_URL_RULE}`;

/** Suites the regression runner is offered for. */
export const isRegressionType = (name: string): boolean => /regres/i.test(name);

/** Suites the smoke tester is offered for. */
export const isSmokeType = (name: string): boolean => /smoke/i.test(name);

/** Suites that show the 1-user checks of the scenarios. */
export const isPerformanceType = (name: string): boolean => /performance|rendimiento/i.test(name);

/**
 * Test run: empty (the skill asks for it), an ID like `#b333fb92`, or an https link on
 * one of the configured domains (or their subdomains). No quotes or spaces.
 */
export function isTestRunRef(ref: string, hosts: readonly string[]): boolean {
  if (ref === '') return true;
  if (/^#?[A-Za-z0-9-]{4,64}$/.test(ref)) return true;
  if (!/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9\-._~/?=&#%:+]*$/.test(ref)) return false;
  const host = new URL(ref).hostname;
  return hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
