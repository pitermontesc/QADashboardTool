import { parseJiraBoardUrl } from '../shared/jiraBoard.js';
import { z } from 'zod';
import { APPROVAL_DATA, BUG_STEPS, HTTP_METHODS, LANGUAGES, PERF_SITES, RESULTS, SCENARIO_COVERAGE, SCENARIO_PRIORITIES, STEP_STATUSES, THEMES, VERDICTS, type JiraStep } from '../shared/types.js';
import { cleanApprovalText, defaultApprovals, defaultQaConfig } from '../shared/orchestrator.js';
import { DEFAULT_DAILY_GOAL } from '../shared/defaults.js';

const count = z.number().int().min(0).nullable().default(null);

/*
 * What Claude reports is accepted more leniently than the form: a rejected report forces
 * Claude to fix and resend it, or it is lost. Numbers may come as text ("7"), long texts
 * are clipped and long lists are shortened.
 */
/** "7", " 2 ", "12.4" → number; "" → no value; any other text is kept so it fails. */
const numberFromText = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : value;
};
const reportedCount = z.preprocess(numberFromText, z.number().int().min(0).nullable()).default(null);
/** Minutes reported by Claude: decimals are accepted and rounded (anything that took time counts as 1 min). */
const reportedMinutes = z
  .preprocess(
    numberFromText,
    z
      .number()
      .min(0)
      .transform((v) => (v === 0 ? 0 : Math.max(1, Math.round(v))))
      .nullable(),
  )
  .default(null);
/** Text from Claude: anything over the limit is clipped with "…" instead of rejecting the report. */
const clip = (max: number) => (value: string): string => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const clipped = (max: number) => z.string().trim().transform(clip(max)).default('');
const clippedName = (max: number) => z.string().trim().min(1).transform(clip(max));
/** List from Claude: items over the limit are dropped instead of rejecting the report. */
const capped = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(item)
    .transform((items) => items.slice(0, max))
    .default([]);
const httpUrlOrEmpty = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Must start with http:// or https://');

/** A YYYY-MM-DD that exists in the calendar (not 2026-02-30: Date would roll it over to March 2). */
const isRealDate = (value: string): boolean => {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

const text = (max: number) => z.string().trim().max(max).default('');

export const scenarioInputSchema = z.object({
  module: z.string().trim().min(1, 'The scenario needs a module').max(80),
  title: z.string().trim().min(1, 'The scenario needs a title').max(200),
  priority: z.enum(SCENARIO_PRIORITIES),
  kind: z.enum(['read', 'write']),
  goal: text(2000),
  preconditions: text(2000),
  steps: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
  requests: z
    .array(
      z.object({
        method: z.enum(HTTP_METHODS),
        path: z.string().trim().min(1, 'Each API call needs a path').max(300),
        notes: text(1000),
        baselineMs: z.number().int().min(0).max(3_600_000).nullable().default(null),
        sizeKb: z.number().min(0).max(10_000_000).nullable().default(null),
        captured: z.boolean().default(true),
      }),
    )
    .max(100)
    .default([]),
  testData: text(2000),
  load: text(500),
  sla: text(200),
  coverage: z.enum(SCENARIO_COVERAGE).default('none'),
  script: text(500),
  notes: text(4000),
  lang: z.enum(LANGUAGES).optional(),
});

/** A scenario's texts as Claude translated them: same shape, every text present. */
export const scenarioTextSchema = z.object({
  title: z.string().trim().min(1).max(200),
  goal: z.string().trim().max(2000),
  preconditions: z.string().trim().max(2000),
  steps: z.array(z.string().trim().min(1).max(500)).max(50),
  testData: z.string().trim().max(2000),
  load: z.string().trim().max(500),
  sla: z.string().trim().max(200),
  notes: z.string().trim().max(4000),
  requestNotes: z.array(z.string().trim().max(1000)).max(100),
});

export const scenarioModulesSchema = z.object({ modules: z.array(z.string().trim().max(80)).max(200) });
/** `writes`: the QA confirmed that the one scenario asked for may write on the test environment. */
export const scenarioChecksSchema = z.object({
  ids: z.array(z.string().min(1).max(100)).min(1).max(200),
  writes: z.literal(true).optional(),
  site: z.enum(PERF_SITES).default('test'),
});
/** A Jira issue to report what a scenario's last check found. */
export const perfTicketSchema = z.object({
  project: z.string().trim().regex(/^[A-Z][A-Z0-9_]{0,19}$/, 'not a Jira project key'),
  issueType: z.string().trim().min(1).max(60),
  summary: z.string().trim().min(1, 'The issue needs a summary').max(255),
  description: z.string().trim().max(30_000),
});
/** A call no longer in a site's app, as the QA picks it (v1.46.0). */
export const scenarioCallSchema = z.object({
  scenarioId: z.string().min(1).max(100),
  method: z.enum(HTTP_METHODS),
  path: z.string().trim().min(1).max(300),
});
/** What the QA confirmed for it: the path that replaces it, or null to remove it from the scenario. */
export const scenarioCallApplySchema = scenarioCallSchema.extend({
  to: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/api\/[^\s?#]*$/, 'The new path starts with /api/ and has no spaces, ? or #')
    .refine((p) => !p.split('/').includes('..'), 'The new path cannot have ..')
    .nullable(),
});
export const scenarioReviewSchema = z.object({ notes: text(2000) });
export const scenarioImportSchema = z.object({
  items: z.array(scenarioInputSchema).max(1000),
  modules: z.array(z.string().trim().max(80)).max(200).default([]),
  mode: z.enum(['merge', 'replace']).default('merge'),
});

/** An answer of a scenario's call whose new shape the QA accepts, on one site (v1.47.0). */
export const scenarioAnswerSchema = z.object({
  scenarioId: z.string().min(1).max(100),
  site: z.enum(PERF_SITES),
  call: z.string().min(1).max(400),
});

export const runInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date').refine(isRealDate, 'Invalid date'),
  typeId: z.string().min(1),
  title: z.string().trim().min(1, 'Title is required').max(300),
  ticket: z.string().trim().max(60).default(''),
  env: z.string().trim().max(60).default(''),
  result: z.enum(RESULTS),
  passed: count,
  failed: count,
  blocked: count,
  bugs: count,
  minutes: count,
  notes: z.string().trim().max(5000).default(''),
  testMode: z.boolean().default(false),
});

export const runSchema = runInputSchema.extend({
  id: z.string().min(1),
  createdAt: z.number().default(0),
});

/**
 * Sites and skills: they reach the Claude Code prompt as an argument (no shell), but
 * are validated anyway so only well-formed names, URLs and skill commands get through.
 */
const qaSiteSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,19}$/, 'The site id only allows lowercase letters, numbers and hyphens (e.g. stg)'),
  name: z.string().trim().min(1, 'The site needs a name').max(20).regex(/^[\p{L}\p{N} ._-]+$/u, 'The site name only allows letters, numbers, spaces, dots and hyphens'),
  url: z.string().trim().max(200).regex(/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9\-._~/]*)?$/, 'The site URL must be http(s)://domain'),
  env: z.string().trim().min(1, 'The site needs an environment').max(40),
  jiraStatus: z.string().trim().max(40).default(''),
});
const skillSchema = z.string().trim().regex(/^\/[A-Za-z0-9][A-Za-z0-9:._-]{0,99}$/, 'A skill starts with / and only allows letters, numbers, “:”, “.”, “_” and “-”');
const qaConfigSchema = z
  .object({
    sites: z.array(qaSiteSchema).min(1, 'There must be at least one site').max(10),
    regressionSiteId: z.string(),
    skills: z.object({ orchestrator: skillSchema, smoke: skillSchema, regression: skillSchema }),
    testRunHosts: z
      .array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'Invalid test run domain (e.g. testomat.io)'))
      .max(10)
      .default([]),
    tcStatus: z.string().trim().min(1, 'The [TC] items need a Jira status').max(40).optional(), // Missing in settings saved before v1.28.0: withCurrentQa fills it.
  })
  .refine((qa) => new Set(qa.sites.map((s) => s.id)).size === qa.sites.length, 'Several sites have the same id')
  .refine((qa) => {
    const statuses = qa.sites.map((s) => s.jiraStatus.toLowerCase()).filter(Boolean);
    return new Set(statuses).size === statuses.length;
  }, 'Two sites cannot use the same Jira status')
  .refine((qa) => qa.sites.some((s) => s.id === qa.regressionSiteId), 'The regression site must be one of the sites');

/** Jira Cloud accountIds look like "712020:7439f202-…" or a 24-character hex id. */
export const accountIdSchema = z.string().trim().regex(/^[A-Za-z0-9:_-]{6,128}$/, 'not a Jira accountId');
export const personSchema = z.object({ name: z.string().trim().min(1).max(120), accountId: accountIdSchema });

/** Free text that reaches the orchestrator's prompt: cleaned (no quotes, brackets, semicolons…), never refused for it. */
const approvalText = z.string().max(2000).default('').transform(cleanApprovalText);
/** What the approvals dialog remembers (settings). */
export const approvalDefaultsSchema = z.object({
  data: z.array(z.enum(APPROVAL_DATA)).max(APPROVAL_DATA.length).default([]).transform((d) => APPROVAL_DATA.filter((x) => d.includes(x))),
  settingNote: approvalText,
  other: approvalText,
});
/** The tester's approvals sent with a launch (v1.44.0). */
export const testerApprovalsSchema = approvalDefaultsSchema.extend({ dev: personSchema.nullable().default(null) });

export const settingsSchema = z.object({
  types: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().trim().min(1).max(80),
        major: z.boolean().default(false),
        color: z.string().regex(/^#[0-9a-f]{3,8}$/i, 'Invalid color'),
      }),
    )
    .min(1, 'At least one test type must remain')
    .refine((types) => new Set(types.map((t) => t.id)).size === types.length, 'There are repeated test types'),
  envs: z.array(z.string().trim().min(1).max(40)).default([]),
  ticketBase: httpUrlOrEmpty.default(''),
  language: z.enum(LANGUAGES).default('es'),
  theme: z.enum(THEMES).default('system'),
  qa: qaConfigSchema.default(defaultQaConfig),
  // Missing in settings saved before v1.29.0.
  dailyGoal: z.number().int().min(1, 'The daily goal is at least 1 run').max(50, 'The daily goal is at most 50 runs').default(DEFAULT_DAILY_GOAL),
  // Missing in settings saved before v1.44.0.
  launchApprovals: approvalDefaultsSchema.default(defaultApprovals),
  // Missing in settings saved before v1.49.0: the app then looks for an earlier launch with approvals.
  approvalsConfirmed: z.boolean().default(false),
});

export const backupSchema = settingsSchema
  // Runs from before v1.17.0 have no `testMode`: the import works it out from their reports.
  .extend({ runs: z.array(runSchema.extend({ testMode: z.boolean().optional() })), automations: z.lazy(() => z.array(storedAutomationSchema)).optional() })
  .refine((b) => b.runs.every((r) => b.types.some((t) => t.id === r.typeId)), 'The backup has runs of test types that do not exist')
  .refine((b) => new Set(b.runs.map((r) => r.id)).size === b.runs.length, 'The backup has two runs with the same id');

export const jiraConfigSchema = z.object({
  // https only: the Jira API token goes in every request.
  site: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === '' || /^https:\/\//i.test(v), 'The Jira site must start with https://'),
  email: z.string().trim().max(200),
  board: z
    .string()
    .trim()
    .max(4000)
    .refine((v) => v === '' || parseJiraBoardUrl(v) !== null, 'Not a Jira board link (…/boards/<number>)')
    .default(''),
  jql: z.string().trim().max(2000),
  token: z.string().trim().max(500).optional(),
});

/** "no go" → "NO-GO", "go with caveats" → "GO W/C", "passed with findings" → "PASSED W/F", "incomplete" → "BLOCKED". */
function normalizeVerdict(raw: string): string {
  const v = raw.toUpperCase().replace(/[\s_]+/g, ' ').trim();
  if (/^NO[ -]?GO$/.test(v)) return 'NO-GO';
  if (/^PASSED (W\/F|WITH FINDINGS)$/.test(v)) return 'PASSED W/F';
  if (/^GO (W\/C|WITH CAVEATS|CON (ADVERTENCIAS|SALVEDADES|AVISOS))$/.test(v)) return 'GO W/C';
  if (/^(INCOMPLETE|INCOMPLETO|NOT TESTED|SKIPPED)$/.test(v)) return 'BLOCKED';
  return v;
}

/** "warning", "passed with warnings", "GO W/C"…: it works, with a caveat. Stored as passed plus `warning`. */
const WARNING_STATUS = /^(warn|warning|warnings|caveat|caveats|pass(ed)? (with|w\/) (warnings?|caveats?)|go w\/c|go with caveats)$/;
/** Notes that open with a warning tag, as the smoke skill writes them ("WARN: …", "WARN (cosmetic): …"). */
const WARNING_NOTES = /^\s*(warn(ing)?|advertencia|aviso)\b/i;

/** Whether a saved module has a caveat: its flag, or for one saved before v1.25.0, passed with notes that open with WARN. */
export const savedWarning = (m: { status: string; notes: string; warning?: boolean }): boolean =>
  m.warning ?? (m.status === 'passed' && WARNING_NOTES.test(m.notes));

/**
 * A module's status, with `warning` set when it passed with a caveat: reported as status "warning",
 * or (reports from before v1.25.0) as passed with notes that open with WARN.
 */
const withWarning = (raw: unknown): unknown => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const m = raw as { status?: unknown; notes?: unknown; warning?: unknown };
  const status = typeof m.status === 'string' ? m.status.toLowerCase().replace(/[\s_-]+/g, ' ').trim() : '';
  if (WARNING_STATUS.test(status)) return { ...m, warning: true };
  if (m.warning === undefined && typeof m.notes === 'string' && WARNING_NOTES.test(m.notes)) return { ...m, warning: true };
  return m;
};

/** "PASS", "OK", "FAIL", "not tested"… → passed / failed / blocked / skipped. */
function normalizeStepStatus(raw: string): string {
  const v = raw.toLowerCase().replace(/[\s_-]+/g, ' ').trim();
  if (/^(pass|passed|ok|go|success)$/.test(v) || WARNING_STATUS.test(v)) return 'passed';
  if (/^(fail|failed|error|no go|ko)$/.test(v)) return 'failed';
  if (/^(skip|skipped|not tested|not run|n\/a|na)$/.test(v)) return 'skipped';
  if (/^(block|blocked|incomplete)$/.test(v)) return 'blocked';
  return v;
}

const stepStatus = z
  .string()
  .trim()
  .transform(normalizeStepStatus)
  .pipe(z.enum(STEP_STATUSES, `The status must be one of: ${STEP_STATUSES.join(', ')}`));
/** A ticket key, or `$name`: the issue an earlier `create` step made. */
const stepKey = z.string().trim().regex(/^([A-Z][A-Z0-9]+-\d+|\$[A-Za-z0-9_-]{1,30})$/, 'a ticket key (AVM-123) or $name of an earlier create step');
const stepState = { done: z.boolean().default(false), result: z.string().max(300).default(''), error: z.string().max(1000).default('') };
const jiraStepSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('transition'), key: stepKey, to: z.string().trim().min(1).max(100), ...stepState }),
  z.object({ op: z.literal('assign'), key: stepKey, accountId: z.string().trim().min(1).max(128), name: z.string().trim().max(200).default(''), ...stepState }),
  z.object({
    op: z.literal('create'),
    ref: z.string().trim().regex(/^\$[A-Za-z0-9_-]{1,30}$/, '$name, to refer to the new issue in later steps'),
    project: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]+$/),
    issueType: z.string().trim().min(1).max(60),
    summary: z.string().trim().min(1).max(255),
    description: z.string().max(30000).default(''),
    assignee: z.string().trim().max(128).default(''),
    fields: z.record(z.string().regex(/^customfield_\d+$/, 'only custom fields (customfield_…)'), z.union([z.string().max(500), z.number()])).default({}),
    relatesTo: z.union([stepKey, z.literal('')]).default(''),
    linkType: z.string().trim().min(1).max(60).default('Relates'),
    ...stepState,
  }),
]);

/**
 * The Jira changes Claude prepared, kept only if they stay on the comment's ticket, its project and
 * the issues made by earlier steps: the QA publishes them with one click, so nothing else may ride along.
 * A transition or assignment may also go to an issue that already exists in the ticket's project (the
 * [TC] items of an earlier run): publishing makes it only if Jira shows that issue linked to the ticket.
 * One that cannot be read or goes elsewhere is listed in `skippedSteps`, never made.
 */
export function readJiraSteps(raw: unknown[], ticket: string, skipped: string[] = []): { steps: JiraStep[]; skippedSteps: string[] } {
  const project = ticket.replace(/-\d+$/, '');
  const steps: JiraStep[] = [];
  const skippedSteps = [...skipped];
  const refs = new Set<string>();
  raw.forEach((item, i) => {
    const parsed = jiraStepSchema.safeParse(item);
    const label = `#${i + 1}`;
    if (!parsed.success) {
      skippedSteps.push(`${label}: ${parsed.error.issues.map((e) => `${e.path.join('.') || 'step'} ${e.message}`).join('; ')}`.slice(0, 500));
      return;
    }
    const step = parsed.data;
    const known = (key: string): boolean => key === ticket || refs.has(key);
    const problem =
      step.op === 'create'
        ? refs.has(step.ref)
          ? `${step.ref} is already used by an earlier step`
          : step.project !== project
            ? `creates in project ${step.project}, not ${project}`
            : step.relatesTo && !known(step.relatesTo)
              ? `links to ${step.relatesTo}, which is not ${ticket} or an issue made by an earlier step`
              : ''
        : known(step.key) || (!step.key.startsWith('$') && step.key.replace(/-\d+$/, '') === project)
          ? ''
          : step.key.startsWith('$')
            ? `changes ${step.key}, which no earlier step creates`
            : `changes ${step.key}, which is not in project ${project}`;
    if (problem) {
      skippedSteps.push(`${label} (${step.op}): ${problem}`.slice(0, 500));
      return;
    }
    if (step.op === 'create') refs.add(step.ref);
    steps.push(step);
  });
  return { steps, skippedSteps };
}

/** A GIF Claude names: only a file name in ~/Downloads (no folders), anything else is dropped. */
const gifName = z
  .string()
  .trim()
  .default('')
  .transform((v) => (/^[\w.() -]{1,150}\.gif$/i.test(v) && !v.startsWith('.') ? v : ''));
const bugStepState = z.object({ status: z.enum(['done', 'failed', 'skipped']), note: z.string().max(1000).default('') });
/** The names A8 writes in its JSON (description_md, gif, assignee) are read too. */
const preparedBugAliases = (raw: unknown): unknown => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const b = raw as Record<string, unknown>;
  return {
    ...b,
    descriptionMd: b.descriptionMd ?? b.description_md ?? b.description,
    gifFile: b.gifFile ?? b.gif,
    assigneeAccountId: b.assigneeAccountId ?? b.assignee,
  };
};
/** A PASSED W/F bug the orchestrator prepared; `key` and `steps` are the app's, kept in saved reports. */
export const preparedBugSchema = z.preprocess(
  preparedBugAliases,
  z.object({
    finding: clipped(40),
    repro: clipped(80),
    summary: clippedName(255),
    assigneeAccountId: z.string().trim().default('').transform((v) => (/^[A-Za-z0-9:_-]{6,128}$/.test(v) ? v : '')),
    assigneeName: clipped(200),
    descriptionMd: clipped(30000),
    gifFile: gifName,
    sourceKey: z.string().trim().toUpperCase().default('').transform((v) => (/^[A-Z][A-Z0-9]+-\d+$/.test(v) ? v : '')),
    key: z.string().trim().default('').transform((v) => (/^[A-Z][A-Z0-9]+-\d+$/.test(v) ? v : '')),
    steps: z.partialRecord(z.enum(BUG_STEPS), bugStepState).default({}),
  }),
);

/** Detailed QA report: one module per tested area with its steps, and the bugs found. */
export const automationDetailsSchema = z.object({
  build: clipped(200),
  modules: capped(
    z.preprocess(
      withWarning,
      z
        .object({
          name: clippedName(200),
          status: stepStatus,
          warning: z.boolean().default(false),
          minutes: reportedMinutes,
          notes: clipped(2000),
          steps: capped(z.object({ name: clippedName(500), status: stepStatus, notes: clipped(2000) }), 500),
        })
        // Only a module that passed can have a caveat; a failed one is just failed.
        .transform((m) => ({ ...m, warning: m.warning && m.status === 'passed' })),
    ),
    100,
  ),
  bugs: capped(
    z.object({
      title: clippedName(300),
      severity: clipped(40),
      key: clipped(60),
      link: httpUrlOrEmpty.default(''),
      module: clipped(200),
    }),
    200,
  ),
  notes: clipped(5000),
  /** QA comment for Jira and the changes that follow it; the app makes them with one click. */
  jiraComment: z
    .object({
      key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]+-\d+$/, 'The Jira ticket key is not valid (e.g. AVM-123)'),
      body: clippedName(30000),
      posted: z.boolean().default(false),
      url: httpUrlOrEmpty.default(''),
      dismissed: z.boolean().default(false),
      steps: z.array(z.unknown()).max(80).default([]),
      skippedSteps: z.array(z.string().max(500)).max(80).default([]),
    })
    .transform(({ steps, skippedSteps, ...comment }) => ({ ...comment, ...readJiraSteps(steps, comment.key, skippedSteps) }))
    .nullable()
    .default(null),
  /** PASSED W/F bugs prepared for the tester to create from the report (v1.44.0); a bad one is dropped, not the report. */
  preparedBugs: z
    .array(z.unknown())
    .default([])
    .transform((items) => items.flatMap((item) => {
      const parsed = preparedBugSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }).slice(0, 20)),
});

/** The verdict and the developer the tester confirms before publishing an orchestrator's QA comment. */
export const verdictEditSchema = z.object({
  verdict: z.enum(['PASSED', 'PASSED W/F', 'FAILED', 'BLOCKED']),
  dev: personSchema.nullable().default(null),
  /** The comment as the tester edited it in the report, so the change keeps their edits. */
  body: z.string().max(30000).optional(),
});

/** The prepared bugs to create, as the tester picked and edited them. */
export const bugsCreateSchema = z.object({
  bugs: z
    .array(
      z.object({
        index: z.number().int().min(0).max(19),
        summary: z.string().trim().min(1, 'Each bug needs a title').max(255),
        assignee: personSchema,
      }),
    )
    .min(1, 'Choose at least one bug')
    .max(20)
    .refine((b) => new Set(b.map((x) => x.index)).size === b.length, 'A bug is listed twice'),
});

/** A Slack Incoming Webhook (Slack app → Incoming Webhooks); empty removes it. */
export const SLACK_WEBHOOK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/;
export const slackConfigSchema = z.object({
  webhook: z.string().trim().max(300).refine((v) => v === '' || SLACK_WEBHOOK.test(v), 'Not a Slack webhook URL (https://hooks.slack.com/services/…)'),
});

/** Bugs of a finished report, edited by the user in the language the report is shown in. */
export const reportBugsEditSchema = z.object({
  lang: z.enum(LANGUAGES),
  bugs: z
    .array(
      z.object({
        from: z.number().int().min(0).nullable().default(null),
        title: z.string().trim().min(1, 'Each bug needs a title').max(300),
        severity: z.string().trim().max(40).default(''),
        key: z.string().trim().toUpperCase().max(60).default(''),
        link: httpUrlOrEmpty.default(''),
        module: z.string().trim().max(200).default(''),
      }),
    )
    .max(200),
});

/** Translation returned by Claude: the summary and the report, with the same shape. */
export const reportTranslationSchema = z.object({
  summary: clipped(5000),
  details: automationDetailsSchema.omit({ jiraComment: true, preparedBugs: true }).nullable().default(null),
});

/** Result Claude reports when it finishes a smoke, a regression or an orchestrator run. */
export const automationResultSchema = z.object({
  verdict: z
    .string()
    .trim()
    .transform(normalizeVerdict)
    .pipe(z.enum(VERDICTS, `The verdict must be one of: ${VERDICTS.join(', ')}`)),
  passed: reportedCount,
  failed: reportedCount,
  blocked: reportedCount,
  bugs: reportedCount,
  minutes: reportedMinutes,
  summary: clipped(5000),
  link: httpUrlOrEmpty.default(''),
  details: automationDetailsSchema.nullable().default(null),
});
export type AutomationResult = z.infer<typeof automationResultSchema>;

/** A QA report as saved, inside a backup. The process and its log belong to the machine that ran it, so they are not imported. */
export const storedAutomationSchema = z.object({
  id: z.string().trim().min(1).max(100),
  kind: z.enum(['smoke', 'regression', 'orchestrator']),
  target: z.string().max(300),
  title: z.string().max(600),
  env: z.string().max(100),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  // A verdict this version does not know (from a teammate's newer app) is read as none, not as an unreadable file.
  verdict: z.enum(VERDICTS).nullable().catch(null),
  summary: z.string().max(5000),
  link: httpUrlOrEmpty.default(''),
  details: automationDetailsSchema.nullable(),
  runId: z.string().max(100).nullable(),
  pid: z.unknown().transform(() => null),
  logFile: z.unknown().transform(() => ''),
  lang: z.enum(LANGUAGES),
  translations: z.partialRecord(z.enum(LANGUAGES), z.object({ summary: z.string().max(5000), details: automationDetailsSchema.nullable() })).default({}),
  dryRun: z.boolean().default(false),
  fullCoverage: z.boolean().default(false),
  site: z.string().max(100).default(''),
  ticketType: z.string().max(100).default(''),
  queued: z.object({ batch: z.string().max(100), retries: z.number().int().min(0).max(10) }).nullable().default(null),
  approvals: testerApprovalsSchema.nullable().catch(null).default(null),
});
