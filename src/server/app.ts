import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { ZodError, z } from 'zod';
import { HttpError } from './errors.js';
import { translateError } from './i18n.js';
import { addDays, toYmd } from '../shared/dates.js';
import { LANGUAGES, PERF_SITES } from '../shared/types.js';
import type { Automation, AutomationDetails, AutomationKind, BugStep, BugStepState, CallsState, JiraStep, Lang, PerfCheck, PerfLive, PerfLiveScenario, PerfSite, PerfState, PreparedBug, QueueItem, ReleaseInfo, Scenario, TeamMember, TeamState, TeamView, TesterApprovals, UpdateState } from '../shared/types.js';
import { perfPlan, perfWrites, scenarioIn, scenarioText, translationFits } from '../shared/scenarios.js';
import { perfLimitMs, stopsRound } from '../shared/perf.js';
import { PERF_SITE_LABEL, hasFindings, perfFindings, perfReport } from '../shared/perfReport.js';
import { runPerfCheck, type PerfChecker, type PerfHandle } from './perfCheck.js';
import { callChanges, callKey, callsFingerprint, runCallCheck, type CallApplyOutcome, type CallChecker } from './callCheck.js';
import { acceptAnswer, answerChanges, seeAnswers } from './answers.js';
import { SKILL_KINDS, checkSkill, launchBlocker, probeSetup, profileFacts, readyFacts, setupState, skillOf, type SetupFacts, type SetupProbe, type SkillRename } from './setup.js';
import {
  activeSprint, assignIssue, attachFile, attachmentNames, createIssue, fetchAssignee, fetchJiraMyself, fetchJiraTickets, fetchSprints, fetchTcsCreated, isLinkedTo, linkIssues,
  postJiraComment, readBackIssue, searchJiraUsers, setDescription, ticketDeveloper, transitionIssue,
} from './jira.js';
import { bugSlackLine, postSlack } from './slack.js';
import { PROFILE_FILE, profileInputSchema, readQaProfile, writeQaProfile } from './profile.js';
import { appVersion, compareVersions, fetchLatestRelease, type LatestRelease } from './updates.js';
import { buildTeamFile, displayPath, prepareTeamFolder, readTeamFolder, removeTeamFile, syncedFolders, teamFileName, writeTeamFile } from './team.js';
import { orList, orchestratorPrompt, regressionPrompt, smokePrompt } from './orchestrator.js';
import { chromeLogin, SiteLoginStore, type ChromeLogin, type SecretBox } from './siteLogins.js';
import { loginFailureText, type SiteLoginList, type SiteLoginResult } from '../shared/siteLogin.js';
import {
  MAX_RUN_MS, isClaudeProcess, lastMessage, launchClaude, readActivity, runAssistant, stopPid, translateReport, translateScenario,
  type ClaudeHandle, type ClaudeLauncher, type ReportTranslator, type ScenarioTranslator,
} from './claudeRunner.js';
import { ASSISTANT_SCHEMA, assistantContext, assistantPrompt, assistantSystem, parseAssistantReply, type AssistantRunner } from './assistant.js';
import { findSite, isTicketKey, readyStatuses, siteForStatus, TESTING_STATUS } from '../shared/orchestrator.js';
import { isEnvironmentBlock, isSessionExpired, isUsageLimit, laneOf, queuePosition, ticketsToValidate } from '../shared/queue.js';
import { claimFor, teamClaims } from '../shared/claims.js';
import { VERDICTS_BY_KIND, automationTitle, handOffTcItems, jiraInstruction, reportInstruction, reviseComment, runForAutomation, runWithVerdict, type JiraLaunch } from './automation.js';
import {
  automationResultSchema, backupSchema, type AutomationResult, bugsCreateSchema, jiraConfigSchema, reportBugsEditSchema, reportTranslationSchema, runInputSchema, settingsSchema,
  slackConfigSchema, testerApprovalsSchema, verdictEditSchema,
  scenarioImportSchema, scenarioInputSchema, scenarioModulesSchema, scenarioChecksSchema, perfTicketSchema, scenarioReviewSchema, scenarioTextSchema, scenarioCallSchema, scenarioCallApplySchema, scenarioAnswerSchema,
} from './schemas.js';
import { REPORT_SPANS, buildWorkReport, isEmptyReport, periodFileName, periodName, reportPeriod, sprintPeriod, workReportHtml, workReportText, type ReportPeriod, type WorkReport } from '../shared/workReport.js';
import { listSavedReports, saveFinishedReports, unsavedPeriods } from './workReports.js';
import type { AppLog } from './log.js';
import type { Store } from './store.js';

export interface AppOptions {
  /** Folder with the built UI; if omitted, only the API is served. */
  clientDir?: string;
  /** When the first check for a finished week or month runs (default 20 s after start). */
  firstReportSaveMs?: number;
  /** Injectable to test the Jira integration without network access. */
  fetchImpl?: typeof fetch;
  /** Injectable to test the QA skills without running Claude Code. */
  launchClaude?: ClaudeLauncher;
  /** Injectable to test report translation without running Claude Code. */
  translateReport?: ReportTranslator;
  /** Injectable to test scenario translation without running Claude Code. */
  translateScenario?: ScenarioTranslator;
  /** Injectable to test the assistant without running Claude Code. */
  assistant?: AssistantRunner;
  /** Runs a scenario's performance script with 1 user. Injectable to test it; when Claude itself is injected (tests, demo) and this is not, there is none. */
  perfCheck?: PerfChecker;
  /** Checks whether the scenarios' calls are still in each site's app, and changes them. Injectable like `perfCheck`. */
  callCheck?: CallChecker;
  /** Delay before the first check of the scenarios' calls (default 30 s). */
  firstCallCheckMs?: number;
  /** Demo mode: the UI shows it in the header. */
  demo?: boolean;
  /** Whether a saved pid is still a running Claude process; injectable to test runs left by an earlier session. */
  processAlive?: (pid: number) => boolean;
  /** Pause between the end of a run and the start of the next queued one on the same site (default 30 s). */
  laneGapMs?: number;
  /**
   * Checks what this Mac has for runs with Claude. Injectable to test it; when Claude itself is
   * injected (tests, demo) and this is not, the Mac counts as ready.
   */
  probeSetup?: SetupProbe;
  /** The QA profile file (default `~/.config/avm-qa/profile.json`); the demo and the tests use their own. */
  profileFile?: string;
  /**
   * The newest published version. Injectable to test it; when Claude itself is injected (tests, demo)
   * and this is not, there is none, so they never ask GitHub.
   */
  latestRelease?: LatestRelease;
  /** This app's version (default: its package.json). */
  version?: string;
  /** Wait before the first update check (default 10 s, so it never slows down the start). */
  firstUpdateCheckMs?: number;
  /**
   * Told when the app starts or stops having work in progress (a Claude run, the queue, a performance
   * check, a translation), checked every few seconds. The desktop app uses it to keep the Mac awake.
   */
  onBusyChange?: (busy: boolean) => void;
  /** How often the work in progress is checked for `onBusyChange` (default 5 s). */
  busyCheckMs?: number;
  /** Encrypts the saved site passwords (the desktop app gives one backed by the macOS Keychain); without it none is kept. */
  secrets?: SecretBox;
  /** Signs in to a site in Chrome; injectable so the tests never touch Chrome. */
  chromeLogin?: ChromeLogin;
  /** Least time between two automatic sign-ins on the same site (default 15 min), so a failing one never loops. */
  autoLoginGapMs?: number;
  /** Where the orchestrator's reproduction GIFs are (default ~/Downloads, Chrome's download folder); the tests use their own. */
  downloadsDir?: string;
}

/** Largest GIF the app attaches to a bug (Jira's own limit is usually higher; the skill keeps them under 4 MB). */
const MAX_GIF_BYTES = 25 * 1024 * 1024;

/** Default least time between two automatic sign-ins on a site. */
const AUTO_LOGIN_GAP_MS = 15 * 60_000;

/** Default pause between runs on a site, so Chrome and the site settle before the next one. */
const LANE_GAP_MS = 30_000;

/** How often the Mac's setup is checked again on its own. */
const SETUP_CHECK_MS = 5 * 60_000;
/** A launch trusts a passing setup check this recent; an older one, or a failing one, is done again first. */
const SETUP_FRESH_MS = 60_000;

/** How often the team folder is read, and this app's file written if its data changed. */
const TEAM_SYNC_MS = 60_000;
/** This app's team file is written at least this often, so the team sees it is still active. */
const TEAM_HEARTBEAT_MS = 60 * 60_000;

/** How often GitHub is asked for a newer version. */
const UPDATE_CHECK_MS = 6 * 60 * 60_000;
/** How often the sites are asked which version of the app they run: a new one is checked for the scenarios' calls. */
const CALL_CHECK_MS = 6 * 60 * 60_000;

/** How many days a finished period waits for a failing Jira before its report is kept without the created test cases. */
const JIRA_WAIT_DAYS = 3;
/** How often the app checks whether a sprint, a week or a month ended, to keep its work report. */
const REPORT_SAVE_MS = 6 * 60 * 60_000;

/** How often runs left by an earlier session are checked. */
const ORPHAN_CHECK_MS = 30_000;

/**
 * Translated report merged onto the original: only the texts are taken from the translation
 * (by position); statuses, minutes, keys and links always come from the original.
 */
function mergeTranslation(original: AutomationDetails, translated: ReturnType<typeof reportTranslationSchema.parse>['details']): AutomationDetails {
  if (!translated) return original;
  return {
    ...original,
    build: translated.build || original.build,
    notes: translated.notes || original.notes,
    modules: original.modules.map((m, i) => {
      const t = translated.modules[i];
      return {
        ...m,
        name: t?.name || m.name,
        notes: t?.notes || m.notes,
        steps: m.steps.map((step, j) => ({ ...step, name: t?.steps[j]?.name || step.name, notes: t?.steps[j]?.notes || step.notes })),
      };
    }),
    bugs: original.bugs.map((b, i) => ({ ...b, title: translated.bugs[i]?.title || b.title, module: translated.bugs[i]?.module || b.module })),
  };
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * The app must only answer this machine. Checks the Host (prevents DNS
 * rebinding) and the Origin (prevents another site open in the browser from calling the API).
 */
const localOnly = (lang: () => Lang): RequestHandler => (req, res, next) => {
  const hostHeader = req.headers.host ?? '';
  const host = hostHeader.split(':')[0] ?? '';
  let originOk = true;
  if (req.headers.origin) {
    // Only the app's own page: another local tool or dev server (any other port) is a different origin.
    // Behind the Vite dev proxy the Host is forwarded as is, so the dev page is still same-origin.
    try {
      originOk = new URL(req.headers.origin).host === hostHeader;
    } catch {
      originOk = false;
    }
  }
  if (!LOCAL_HOSTS.has(host) || !originOk) {
    res.status(403).json({ error: translateError('Local access only', lang()) });
    return;
  }
  next();
};

/**
 * Changes must be JSON requests: a browser cannot send that content type to another origin without
 * a CORS preflight (which this server never approves), so a form or `no-cors` fetch from any page is refused.
 */
const jsonWrites = (lang: () => Lang): RequestHandler => (req, res, next) => {
  // The header, not req.is(): a DELETE has no body but must still declare JSON.
  const type = (req.headers['content-type'] ?? '').toLowerCase();
  if (req.method === 'GET' || req.method === 'HEAD' || type.startsWith('application/json')) {
    next();
    return;
  }
  res.status(415).json({ error: translateError('Changes must be sent as JSON', lang()) });
};

/** No page may frame the app (clickjacking), and it only loads its own scripts and data. */
const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  );
  next();
};

const errorHandler = (lang: () => Lang, log: AppLog): ErrorRequestHandler => (err, req, res, _next) => {
  const send = (status: number, error: string): void => {
    res.status(status).json({ error: translateError(error, lang()) });
  };
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    const field = issue?.path.join('.');
    send(400, `Invalid data${field ? ` (${field})` : ''}: ${issue?.message ?? ''}`);
    return;
  }
  if (err instanceof HttpError) {
    // Jira or Claude failing is worth tracing; a refused request (4xx) is the user's to read in the app.
    if (err.status >= 500) log.warn('request.failed', { route: `${req.method} ${req.path}`, status: err.status, error: err.message });
    send(err.status, err.message);
    return;
  }
  if (err instanceof SyntaxError) {
    send(400, 'Invalid JSON');
    return;
  }
  log.error('request.error', err, { route: `${req.method} ${req.path}` });
  send(500, 'Internal app error');
};

export function createApp(store: Store, options: AppOptions = {}): Express {
  const lang = (): Lang => store.getState().settings.language;
  const { log } = store;
  const app = express();
  app.disable('x-powered-by');
  app.use(localOnly(lang));
  app.use(securityHeaders);

  const api = express.Router();
  /**
   * Port the app answers on: Claude's report URL needs it. Queued runs start without a request, so
   * it is taken from the requests; the first one also starts a queue left by an earlier session.
   */
  let port = 0;
  api.use((req, _res, next) => {
    const known = port !== 0;
    port = req.socket.localPort ?? port;
    if (!known && port !== 0) setImmediate(() => pump());
    next();
  });
  api.use(jsonWrites(lang));
  api.use(express.json({ limit: '5mb' }));
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // ── Setup: what this Mac has for runs with Claude ─────────────────────────────────────────────
  const profileFile = options.profileFile ?? PROFILE_FILE;
  const probe: SetupProbe =
    options.probeSetup ??
    (options.launchClaude
      ? async () => ({ ...readyFacts(Object.values(store.getState().settings.qa.skills).map(skillOf)), profile: profileFacts(profileFile) })
      : () => probeSetup(profileFile));
  let setupFacts: SetupFacts | null = null;
  let setupCheckedAt = 0;
  let setupChecking: Promise<SetupFacts> | null = null;
  const renamedSkills: Partial<Record<AutomationKind, SkillRename>> = {};
  let lastSetupLog = '';

  /** Checks the Mac again (one check at a time) and switches a skill name Claude Code has under another prefix. */
  const checkSetup = (): Promise<SetupFacts> => {
    setupChecking ??= probe()
      .then((facts) => {
        const { settings } = store.getState();
        let { skills } = settings.qa;
        for (const kind of SKILL_KINDS) {
          const { suggestion } = checkSkill(skills[kind], facts.skills);
          if (!suggestion) continue;
          renamedSkills[kind] = { from: skills[kind], to: suggestion };
          log.info('setup.skill-renamed', { kind, from: skills[kind], to: suggestion });
          skills = { ...skills, [kind]: suggestion };
        }
        if (skills !== settings.qa.skills) store.saveSettings({ ...settings, qa: { ...settings.qa, skills } });
        setupFacts = facts;
        setupCheckedAt = Date.now();
        // Logged when the answer changes, not every few minutes.
        const state = currentSetup()!;
        const summary = state.checks.filter((c) => c.status !== 'ok').map((c) => `${c.id}=${c.status}`).join(' ') || 'all ok';
        if (summary !== lastSetupLog) log.info('setup.check', { ready: state.ready, claude: facts.claude?.version, issues: summary });
        lastSetupLog = summary;
        return facts;
      })
      .finally(() => {
        setupChecking = null;
      });
    return setupChecking;
  };
  /**
   * A check that starts now: one already running may have read the Mac before a change the caller
   * knows about (a profile just saved, a fix the tester made), so it runs after that one ends.
   */
  const recheckSetup = async (): Promise<SetupFacts> => {
    if (setupChecking) await setupChecking.catch(() => undefined);
    return checkSetup();
  };
  const currentSetup = () => {
    if (!setupFacts) return null;
    const { settings, jira } = store.getState();
    return setupState(setupFacts, settings.qa, jira, renamedSkills, setupCheckedAt);
  };
  /**
   * Refuses a run this Mac cannot do. A recent passing check answers at once (no await, so a launch
   * stays synchronous up to Claude); a failing or stale one is done again first, so a fix counts right away.
   */
  const assertCanLaunch = (kind: AutomationKind): Promise<void> | undefined => {
    const fresh = Date.now() - setupCheckedAt <= SETUP_FRESH_MS;
    if (setupFacts && fresh && !launchBlocker(setupFacts, store.getState().settings.qa, kind)) return undefined;
    return checkSetup().then((facts) => {
      const why = launchBlocker(facts, store.getState().settings.qa, kind);
      if (why) throw new HttpError(503, why);
    });
  };
  void checkSetup().catch((err: unknown) => log.error('setup.check-failed', err));
  setInterval(() => void checkSetup().catch((err: unknown) => log.error('setup.check-failed', err)), SETUP_CHECK_MS).unref();

  // ── Updates: a newer version published on GitHub ──────────────────────────────────────────────
  const latestRelease: LatestRelease = options.latestRelease ?? (options.launchClaude ? async () => null : fetchLatestRelease());
  const version = options.version ?? appVersion();
  let release: ReleaseInfo | null = null;
  let updateCheckedAt: number | null = null;
  let updateError: string | null = null;
  let announced = '';
  let updateChecking: Promise<void> | null = null;
  const checkUpdates = (): Promise<void> => {
    updateChecking ??= latestRelease()
      .then((found) => {
        release = found;
        updateError = null;
        if (found && compareVersions(found.version, version) > 0 && announced !== found.version) {
          announced = found.version;
          log.info('update.available', { current: version, latest: found.version });
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        if (message !== updateError) log.warn('update.check-failed', { error: message });
        updateError = message;
      })
      .finally(() => {
        updateCheckedAt = Date.now();
        updateChecking = null;
      });
    return updateChecking;
  };
  const currentUpdate = (): UpdateState | null =>
    options.demo
      ? null
      : {
          current: version,
          arch: process.arch,
          latest: release,
          available: release !== null && compareVersions(release.version, version) > 0,
          checkedAt: updateCheckedAt,
          error: updateError,
        };
  setTimeout(() => void checkUpdates(), options.firstUpdateCheckMs ?? 10_000).unref();
  setInterval(() => void checkUpdates(), UPDATE_CHECK_MS).unref();

  // ── Team folder: this app writes its own file and reads everyone else's ─────────────────────────
  let teamOwnFile = '';
  let teamWrittenAt: number | null = null;
  let teamReadAt: number | null = null;
  let teamError: string | null = null;
  let teamWritten = '';
  let teammates: TeamMember[] = [];
  let teamProblems: { file: string; error: string }[] = [];
  /** Writes this app's file if its data or name changed (or an hour went by), then reads the folder. */
  const syncTeam = (force = false): void => {
    const { folder, name, memberId } = store.getTeamConfig();
    if (!folder) return;
    try {
      if (!existsSync(folder)) throw new Error(`The team folder ${displayPath(folder)} is not there (is the sync app running?)`);
      const stamp = `${name}|${store.revision}`;
      if (force || stamp !== teamWritten || Date.now() - (teamWrittenAt ?? 0) > TEAM_HEARTBEAT_MS) {
        const { settings, runs, automations, queue } = store.getState();
        teamOwnFile = writeTeamFile(folder, buildTeamFile({ id: memberId, name }, version, settings.types, runs, automations, Date.now(), queue.items));
        teamWrittenAt = Date.now();
        teamWritten = stamp;
      }
      ({ members: teammates, problems: teamProblems } = readTeamFolder(folder, memberId));
      teamReadAt = Date.now();
      if (teamError) log.info('team.ok', { folder: displayPath(folder) });
      teamError = null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message !== teamError) log.warn('team.sync-failed', { folder: displayPath(folder), error: message });
      teamError = message;
    }
  };
  const teamState = (): TeamState => {
    const { folder, name } = store.getTeamConfig();
    return {
      folder: folder ? displayPath(folder) : '', name, ownFile: teamOwnFile, writtenAt: teamWrittenAt, readAt: teamReadAt,
      error: folder && teamError ? translateError(teamError, lang()) : null,
      claims: folder ? teamClaims(teammates) : [],
    };
  };
  const teamView = (): TeamView => {
    const { folder, name, memberId } = store.getTeamConfig();
    if (!folder) return { ...teamState(), members: [], problems: [] };
    const { settings, runs, automations, queue } = store.getState();
    const me: TeamMember = {
      id: memberId, name, app: version, updatedAt: teamWrittenAt ?? Date.now(), file: teamOwnFile || teamFileName({ id: memberId, name }), me: true,
      types: settings.types, runs, automations, queue: queue.items.map(({ kind, target, site, addedAt }) => ({ kind, target, site, addedAt })),
    };
    return { ...teamState(), members: [me, ...teammates], problems: teamProblems.map((p) => ({ ...p, error: translateError(p.error, lang()) })) };
  };
  if (!options.demo || store.getTeamConfig().folder) {
    setTimeout(() => syncTeam(), 3_000).unref();
    setInterval(() => syncTeam(), TEAM_SYNC_MS).unref();
  }

  api.get('/team', (_req, res) => {
    syncTeam();
    res.json(teamView());
  });

  api.get('/team/folders', (_req, res) => {
    res.json({ suggestions: syncedFolders() });
  });

  api.put('/team', (req, res) => {
    const input = z.object({ folder: z.string().trim().min(1).max(500), name: z.string().trim().min(1, 'Your name in the team is needed').max(120) }).parse(req.body);
    let folder: string;
    try {
      folder = prepareTeamFolder(input.folder);
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : String(err));
    }
    const before = store.getTeamConfig();
    // Moving to another folder: this app's file leaves the old one.
    if (before.folder && before.folder !== folder) removeTeamFile(before.folder, before.memberId);
    store.saveTeamConfig({ folder, name: input.name });
    log.info('team.join', { folder: displayPath(folder) });
    syncTeam(true);
    res.json(teamView());
  });

  /** Leaves the team: this app's file is taken out of the folder and nothing more is written. */
  api.delete('/team', (_req, res) => {
    const { folder, memberId } = store.getTeamConfig();
    if (folder) {
      try {
        removeTeamFile(folder, memberId);
      } catch {
        // The folder may be gone already.
      }
      log.info('team.leave', { folder: displayPath(folder) });
    }
    store.saveTeamConfig({ folder: '', name: store.getTeamConfig().name });
    teammates = [];
    teamProblems = [];
    teamOwnFile = '';
    teamWrittenAt = null;
    teamReadAt = null;
    teamError = null;
    res.json(teamView());
  });

  api.post('/updates/check', async (_req, res) => {
    await checkUpdates();
    res.json(fullState());
  });

  api.get('/state', (_req, res) => {
    res.json(fullState());
  });

  api.post('/setup/check', async (_req, res) => {
    await recheckSetup();
    res.json(fullState());
  });

  /** A test run always points to a test type that exists in the settings. */
  const parseRun = (body: unknown) => {
    const input = runInputSchema.parse(body);
    if (!store.getState().settings.types.some((t) => t.id === input.typeId)) throw new HttpError(400, 'That test type does not exist');
    return input;
  };

  api.post('/runs', (req, res) => {
    res.status(201).json(store.createRun(parseRun(req.body)));
  });

  api.put('/runs/:id', (req, res) => {
    const run = store.updateRun(String(req.params.id), parseRun(req.body));
    if (!run) throw new HttpError(404, 'That test run no longer exists');
    res.json(run);
  });

  // ── Critical scenarios of the app under test (for performance scripts) ──────────────────────
  api.post('/scenarios', (req, res) => {
    res.status(201).json(store.createScenario(scenarioInputSchema.parse(req.body)));
    translateScenarios(lang());
  });

  api.put('/scenarios/:id', (req, res) => {
    const scenario = store.updateScenario(String(req.params.id), scenarioInputSchema.parse(req.body));
    if (!scenario) throw new HttpError(404, 'That scenario no longer exists');
    res.json(scenario);
    translateScenarios(lang());
  });

  api.delete('/scenarios/:id', (req, res) => {
    if (!store.deleteScenario(String(req.params.id))) throw new HttpError(404, 'That scenario no longer exists');
    res.status(204).end();
  });

  // ── 1-user check of a scenario's performance script ────────────────────────────────────────
  const checkPlan: PerfChecker = options.perfCheck ?? (options.launchClaude ? () => ({ done: Promise.resolve({ problem: 'no-folder' }), stop: () => undefined }) : runPerfCheck);
  let perfRunning: { scenarioId: string; startedAt: number; site: PerfSite; handle: PerfHandle; stopped: boolean } | null = null;
  let perfWaiting: string[] = [];
  /** Scenarios that write, waiting with the QA's OK. A scenario that became a write one while it waited has none, and does not run. */
  let perfConfirmed = new Set<string>();
  let perfRound: PerfState['round'] = null;
  let perfProblems: PerfState['problems'] = {};
  /** What each check of the round said while it ran, in the order they started. */
  let perfLive: PerfLive = { roundStartedAt: null, scenarios: [] };
  const LIVE_LINES = 1500;
  const liveOf = (id: string, startedAt: number): PerfLiveScenario => {
    const entry: PerfLiveScenario = { scenarioId: id, startedAt, finishedAt: null, dropped: 0, lines: [] };
    // Asked for again in the same round: the new run replaces the old lines, in its new place.
    perfLive = { ...perfLive, scenarios: [...perfLive.scenarios.filter((x) => x.scenarioId !== id), entry] };
    return entry;
  };
  const perfState = (): PerfState => ({
    running: perfRunning && { scenarioId: perfRunning.scenarioId, startedAt: perfRunning.startedAt, site: perfRunning.site },
    waiting: perfWaiting,
    round: perfRound,
    problems: perfProblems,
    checks: store.getState().perf.checks,
    calls: callsState(),
    answers: answerChanges(store.getAnswers(), store.getState().scenarios.items),
  });
  const scenarioOf = (id: string) => store.getState().scenarios.items.find((s) => s.id === id);
  const planOf = (id: string): string | null => {
    const scenario = scenarioOf(id);
    return scenario ? perfPlan(scenario) : null;
  };

  /** Starts the next one waiting. One at a time: two would share the test user and spoil each other's times. */
  const nextCheck = (): void => {
    if (perfRunning) return;
    const id = perfWaiting[0];
    if (id === undefined) return;
    perfWaiting = perfWaiting.slice(1);
    const scenario = scenarioOf(id);
    const plan = scenario ? perfPlan(scenario) : null;
    const writes = !!scenario && perfWrites(scenario);
    const confirmed = perfConfirmed.delete(id);
    // Deleted or changed while it waited.
    if (!plan || (writes && !confirmed)) {
      leaveRound([id]);
      return nextCheck();
    }
    const site: PerfSite = perfRound?.site ?? 'test';
    const startedAt = Date.now();
    const live = liveOf(id, startedAt);
    const onLine = (text: string): void => {
      live.lines.push({ at: Date.now(), text });
      if (live.lines.length > LIVE_LINES) {
        live.dropped += live.lines.length - LIVE_LINES;
        live.lines.splice(0, live.lines.length - LIVE_LINES);
      }
    };
    const run = { scenarioId: id, startedAt, site, handle: checkPlan(plan, writes, site, onLine), stopped: false };
    perfRunning = run;
    log.info('perf.start', { plan, site, waiting: perfWaiting.length });
    void run.handle.done
      .catch(() => ({ problem: 'failed' as const }))
      .then((outcome) => {
        perfRunning = null;
        const finishedAt = Date.now();
        live.finishedAt = finishedAt;
        const seconds = Math.round((finishedAt - run.startedAt) / 1000);
        if (run.stopped) {
          // Asked for again while it was stopping: it stays, with its new turn.
          if (!perfWaiting.includes(id)) leaveRound([id]);
          log.info('perf.stopped', { plan, seconds });
        } else if ('problem' in outcome) {
          perfProblems = { ...perfProblems, [id]: outcome.problem };
          if (stopsRound(outcome.problem)) leaveRound(perfWaiting);
          log.warn('perf.not-run', { plan, seconds, problem: outcome.problem });
        } else {
          const check: PerfCheck = {
            plan, startedAt: run.startedAt, finishedAt, ok: outcome.ok, calls: outcome.calls, site,
            ...(outcome.where ? { where: outcome.where } : {}),
            ...(outcome.folder ? { folder: outcome.folder } : {}),
          };
          const report = scenario ? saveDevReport(scenario, check) : null;
          store.savePerfCheck(id, report ? { ...check, report } : check);
          // The shape of each answer that went well, against the one the QA accepted (v1.47.0).
          if (outcome.answers) {
            store.saveAnswers(seeAnswers(store.getAnswers(), site, id, outcome.answers, finishedAt));
            const changed = store.getAnswers().changed.filter((c) => c.scenarioId === id && c.site === site).length;
            log.info('answers.seen', { plan, site, calls: Object.keys(outcome.answers).length, changed });
          }
          log.info('perf.end', { plan, site, seconds, ok: outcome.ok, calls: outcome.calls.length, failing: outcome.calls.filter((c) => c.failed > 0).length, report: report !== null });
        }
        nextCheck();
      });
  };
  /**
   * A check that found something (failing, over the limit or slower than its baseline) leaves its
   * report for the developers in perf-reports/, next to the data file. It returns the path as the
   * user reads it, or null when there is nothing to report or it could not be written.
   */
  const perfReportsDir = path.join(path.dirname(store.file), 'perf-reports');
  const saveDevReport = (scenario: Scenario, check: PerfCheck): string | null => {
    if (!hasFindings(perfFindings(check, perfLimitMs(scenario.sla)))) return null;
    const l = lang();
    const report = perfReport(scenarioIn(scenario, l).scenario, check, l);
    try {
      mkdirSync(perfReportsDir, { recursive: true });
      const file = path.join(perfReportsDir, report.name);
      writeFileSync(file, report.html);
      return shown(file);
    } catch (error) {
      log.warn('perf.report-not-saved', { plan: check.plan, error: String(error) });
      return null;
    }
  };
  const leaveRound = (ids: readonly string[]): void => {
    perfWaiting = perfWaiting.filter((x) => !ids.includes(x));
    perfConfirmed = new Set([...perfConfirmed].filter((x) => !ids.includes(x)));
    if (perfRound) perfRound = { ...perfRound, ids: perfRound.ids.filter((x) => !ids.includes(x)) };
  };
  const stopRunning = (): void => {
    if (!perfRunning || perfRunning.stopped) return;
    perfRunning.stopped = true;
    perfRunning.handle.stop();
  };

  api.post('/scenario-checks', (req, res) => {
    const body = scenarioChecksSchema.parse(req.body);
    const ids = [...new Set(body.ids)];
    const known = new Set(store.getState().scenarios.items.map((s) => s.id));
    if (ids.some((id) => !known.has(id))) throw new HttpError(404, 'That scenario no longer exists');
    if (ids.some((id) => planOf(id) === null)) throw new HttpError(400, 'Only a scenario with its finished JMeter script in performance/ can be checked');
    const writing = ids.filter((id) => perfWrites(scenarioOf(id)!));
    if (writing.length > 0 && (ids.length > 1 || body.writes !== true)) throw new HttpError(400, 'A scenario that writes on the test environment is checked alone, and only once the QA confirms it');
    // One site per round: the waiting ones run where the round runs.
    const busy = perfRunning !== null || perfWaiting.length > 0;
    const roundSite = perfRound?.site ?? 'test';
    if (busy && roundSite !== body.site) {
      throw new HttpError(409, `Checks on ${PERF_SITE_LABEL[roundSite]} are in progress: wait for them, or stop them, to check on ${PERF_SITE_LABEL[body.site]}`);
    }
    if (!perfRunning) {
      perfRound = { startedAt: Date.now(), ids: [], site: body.site };
      perfProblems = {};
      perfLive = { roundStartedAt: perfRound.startedAt, scenarios: [] };
    }
    const added = ids.filter((id) => !perfWaiting.includes(id) && (perfRunning?.scenarioId !== id || perfRunning.stopped));
    perfRound = { startedAt: perfRound?.startedAt ?? Date.now(), ids: [...(perfRound?.ids ?? []).filter((id) => !added.includes(id)), ...added], site: body.site };
    perfProblems = Object.fromEntries(Object.entries(perfProblems).filter(([id]) => !added.includes(id)));
    perfWaiting = [...perfWaiting, ...added];
    for (const id of writing) if (added.includes(id)) perfConfirmed.add(id);
    nextCheck();
    res.status(202).json(perfState());
  });

  /** What the checks of the round are saying, by scenario: the window that shows them asks for it every second. */
  api.get('/scenario-checks/live', (_req, res) => {
    res.json(perfLive);
  });

  /** Stops one check, or takes it out of the line; the others go on. */
  api.delete('/scenario-checks/:id', (req, res) => {
    const id = String(req.params.id);
    if (perfWaiting.includes(id)) leaveRound([id]);
    else if (perfRunning?.scenarioId === id) stopRunning();
    res.json(perfState());
  });

  api.delete('/scenario-checks', (_req, res) => {
    leaveRound(perfWaiting);
    stopRunning();
    res.json(perfState());
  });

  /**
   * Reports a scenario's last check in Jira: a new issue with the text the QA reviewed (by default,
   * the report for developers). Once per check: a new check can be reported again.
   */
  api.post('/scenario-checks/:id/jira', async (req, res) => {
    const id = String(req.params.id);
    const body = perfTicketSchema.parse(req.body);
    if (!scenarioOf(id)) throw new HttpError(404, 'That scenario no longer exists');
    const check = store.getState().perf.checks[id];
    if (!check) throw new HttpError(404, 'That scenario has no check to report');
    if (check.jira) throw new HttpError(409, `This check was already reported in ${check.jira.key}`);
    const creds = store.getJiraCredentials();
    if (!creds.site || !creds.email || !creds.token) throw new HttpError(400, 'Connect Jira (site, email and API token) in Types & settings first');
    const key = await createIssue(creds, { ...body, assignee: '', fields: {} }, options.fetchImpl);
    // The check may have been replaced while Jira answered: the key goes with the check it reports.
    const now = store.getState().perf.checks[id];
    if (now && now.finishedAt === check.finishedAt) store.savePerfCheck(id, { ...now, jira: { key, at: Date.now() } });
    log.info('perf.jira', { plan: check.plan, key });
    res.status(201).json({ key, perf: perfState() });
  });

  // ── Whether the scenarios' calls are still in the app each site runs (v1.46.0) ─────────────────
  const callChecker: CallChecker | null = options.callCheck ?? (options.launchClaude ? null : runCallCheck);
  let callsRunning = false;
  let callsProblem: CallsState['problem'] = null;
  const callsState = (): CallsState => {
    const data = store.getCalls();
    const { changes, kept } = callChanges(store.getState().scenarios.items, data.missing, data.kept);
    const sites: CallsState['sites'] = {};
    for (const site of PERF_SITES) {
      const s = data.sites[site];
      if (s) sites[site] = { bundle: s.bundle, checkedAt: s.checkedAt, ...(s.error ? { error: s.error } : {}) };
    }
    return { running: callsRunning, problem: callsProblem, sites, changes, kept };
  };
  /**
   * Asks each site which version of its app it runs and, when it is a new one (or the scenarios' calls changed since),
   * which calls it no longer has. `force` reads the code again even on the same version. Changes nothing.
   */
  const checkCalls = async (force: boolean): Promise<void> => {
    if (!callChecker || callsRunning) return;
    callsRunning = true;
    try {
      const scenarios = store.getState().scenarios.items;
      const fingerprint = callsFingerprint(scenarios);
      await Promise.all(
        PERF_SITES.map(async (site) => {
          const last = store.getCalls().sites[site];
          const known = !force && last && !last.error && last.scenarios === fingerprint ? last.bundle : null;
          const outcome = await callChecker.check(site, scenarios, known);
          if ('problem' in outcome) {
            if (outcome.problem === 'no-folder' || outcome.problem === 'no-script' || outcome.problem === 'no-python') {
              callsProblem = outcome.problem;
              return;
            }
            // The site could not be read: what was found last time stays.
            store.saveCallSite(site, { bundle: last?.bundle ?? '', checkedAt: last?.checkedAt ?? 0, scenarios: last?.scenarios ?? '', error: outcome.message });
            log.warn('calls.not-checked', { site, problem: outcome.problem, message: outcome.message });
            return;
          }
          callsProblem = null;
          const check = { bundle: outcome.bundle, checkedAt: Date.now(), scenarios: fingerprint };
          if (outcome.same) store.saveCallSite(site, check);
          else {
            store.saveCallSite(site, check, outcome.missing);
            log.info('calls.checked', { site, bundle: outcome.bundle, missing: outcome.missing.length });
          }
        }),
      );
    } finally {
      callsRunning = false;
    }
  };
  if (callChecker) {
    setTimeout(() => void checkCalls(false), options.firstCallCheckMs ?? 30_000).unref();
    setInterval(() => void checkCalls(false), CALL_CHECK_MS).unref();
  }
  const changeOf = (body: { scenarioId: string; method: string; path: string }) => {
    const change = callsState().changes.find((c) => c.scenarioId === body.scenarioId && c.method === body.method && c.path === body.path);
    if (!change) throw new HttpError(404, 'That call is no longer on the list: check again');
    return change;
  };

  /** Checks both sites now, even if they run the version checked last time. */
  api.post('/scenario-calls/check', (_req, res) => {
    if (!callChecker) throw new HttpError(400, 'Checking the calls needs the performance/ folder');
    void checkCalls(true);
    res.status(202).json(perfState());
  });

  /**
   * What the QA confirmed for a call the app no longer makes: the path that replaces it, or none to remove it. The
   * scenario changes (the call's time was measured on the old one, so it goes), then its file in performance/ and
   * the plan built from it; a plan written by hand is said, to change by hand.
   */
  api.post('/scenario-calls/apply', async (req, res) => {
    const body = scenarioCallApplySchema.parse(req.body);
    const change = changeOf(body);
    const scenario = scenarioOf(change.scenarioId);
    if (!scenario) throw new HttpError(404, 'That scenario no longer exists');
    if (perfRunning?.scenarioId === scenario.id || perfWaiting.includes(scenario.id)) throw new HttpError(409, 'That scenario is being checked: wait for it to end');
    if (body.to === body.path) throw new HttpError(400, 'The new path is the same');
    if (body.to !== null && scenario.requests.some((r) => r.method === body.method && r.path === body.to)) throw new HttpError(409, 'The scenario already has that call');
    const bundle = store.getCalls().sites[change.sites[0]!]?.bundle ?? '';
    const day = toYmd(new Date());
    // In the scenario's own language, like the rest of its notes.
    const note = scenario.lang === 'es' ? `Antes: ${body.path} (hasta ${day}, ${bundle}).` : `Was ${body.path} until ${day} (${bundle}).`;
    const requests =
      body.to === null
        ? scenario.requests.filter((r) => !(r.method === body.method && r.path === body.path))
        : scenario.requests.map((r) =>
            r.method === body.method && r.path === body.path ? { ...r, path: body.to!, notes: [r.notes, note].filter(Boolean).join(' '), baselineMs: null, sizeKb: null, captured: false } : r,
          );
    const { id, createdAt: _c, updatedAt: _u, translations: _t, ...input } = scenario;
    const updated = store.updateScenario(id, { ...input, requests });
    const files: CallApplyOutcome = callChecker
      ? await callChecker.apply([{ id, script: scenario.script, method: body.method, old: body.path, to: body.to }], bundle)
      : { problem: 'no-folder', message: 'There is no performance/ folder' };
    log.info('calls.applied', {
      plan: perfPlan(scenario), removed: body.to === null,
      ...('problem' in files ? { problem: files.problem } : { rebuilt: files.rebuilt.join(','), byHand: files.byHand.join(','), notInFiles: files.notInFiles, errors: files.errors.length }),
    });
    res.json({ scenario: updated, files, perf: perfState() });
    translateScenarios(lang());
  });

  /**
   * The QA accepts the new shape of a call's answer on a site: the next checks compare with it. Nothing else
   * changes: when the script reads a field that is gone, the QA changes the script in performance/ (v1.47.0).
   */
  api.post('/scenario-answers/accept', (req, res) => {
    const body = scenarioAnswerSchema.parse(req.body);
    const next = acceptAnswer(store.getAnswers(), body);
    if (!next) throw new HttpError(404, 'That answer is no longer on the list: check the scenario again');
    store.saveAnswers(next);
    log.info('answers.accepted', { plan: planOf(body.scenarioId), site: body.site, call: body.call });
    res.json(perfState());
  });

  /** Keeps a call as it is (a script that asks both versions, a site not updated yet), until the sites missing it change. */
  api.post('/scenario-calls/keep', (req, res) => {
    store.keepCall(callKey(changeOf(scenarioCallSchema.parse(req.body))));
    res.json(perfState());
  });

  /** Shows again every call kept. */
  api.delete('/scenario-calls/kept', (_req, res) => {
    store.keepCall(null);
    res.json(perfState());
  });

  api.put('/scenario-modules', (req, res) => {
    res.json(store.saveScenarioModules(scenarioModulesSchema.parse(req.body).modules));
  });

  api.post('/scenario-reviews', (req, res) => {
    res.status(201).json(store.reviewScenarios(scenarioReviewSchema.parse(req.body).notes));
  });

  api.post('/scenario-import', (req, res) => {
    const { items, modules, mode } = scenarioImportSchema.parse(req.body);
    const result = store.importScenarios(items, modules, mode);
    log.info('scenarios.import', { mode, added: result.added, updated: result.updated });
    res.json(result);
    translateScenarios(lang());
  });

  api.delete('/runs/:id', (req, res) => {
    const run = store.getState().runs.find((r) => r.id === String(req.params.id));
    if (!store.deleteRun(String(req.params.id))) throw new HttpError(404, 'That test run no longer exists');
    // A run that disappeared can be found here, with the copy to restore it from.
    log.info('record.delete', { id: run?.id, date: run?.date, title: run?.title, ticket: run?.ticket });
    res.status(204).end();
  });

  api.put('/settings', (req, res) => {
    const before = lang();
    const next = settingsSchema.parse(req.body);
    // As in the UI: a type with test runs cannot be removed (they would be left without a type).
    const kept = new Set(next.types.map((t) => t.id));
    const orphan = store.getState().runs.find((r) => !kept.has(r.typeId));
    if (orphan) {
      const name = store.getState().settings.types.find((t) => t.id === orphan.typeId)?.name ?? orphan.typeId;
      throw new HttpError(409, `The type “${name}” has runs and cannot be removed`);
    }
    // Skill names the tester types are theirs: only a missing [TC] status takes the default.
    const settings = store.saveSettings({ ...next, qa: { ...next.qa, tcStatus: next.qa.tcStatus ?? TESTING_STATUS } });
    if (settings.language !== before) {
      translateAll(settings.language);
      translateScenarios(settings.language);
    }
    res.json(settings);
  });

  const translate = options.translateReport ?? translateReport;
  /** Queued or in-progress translations ("id:lang"); failed ones are not retried automatically. */
  const translating = new Map<string, Promise<Automation | null>>();
  const failedTranslations = new Set<string>();
  const needsTranslation = (a: Automation, to: Lang): boolean =>
    a.finishedAt !== null && a.lang !== to && !a.translations[to] && (a.summary !== '' || a.details !== null);

  /** Translates a run's summary and report with Claude and saves the translation. */
  const translateOne = (id: string, to: Lang): Promise<Automation | null> => {
    const key = `${id}:${to}`;
    const current = translating.get(key);
    if (current) return current;
    const automation = store.getAutomation(id);
    if (!automation || !needsTranslation(automation, to)) return Promise.resolve(automation);
    // The Jira comment is not translated: it goes to the ticket exactly as the skill wrote it.
    // Inside a promise: a translator that throws at once (no claude on this Mac) becomes a failed translation, not a crash.
    const job = Promise.resolve()
      .then(() => translate({ summary: automation.summary, details: automation.details ? { ...automation.details, jiraComment: null } : null }, to))
      .then((raw) => {
        const result = reportTranslationSchema.parse(raw);
        const latest = store.getAutomation(id);
        if (!latest?.details && !latest?.summary) return latest;
        return store.saveTranslation(id, to, {
          summary: result.summary || latest.summary,
          details: latest.details ? mergeTranslation(latest.details, result.details) : null,
        });
      })
      .catch((err: unknown) => {
        failedTranslations.add(key);
        log.warn('report.translate-failed', { run: id, to, error: err instanceof Error ? err.message : String(err) });
        throw err instanceof HttpError ? err : new HttpError(502, `Could not translate the report: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => translating.delete(key));
    translating.set(key, job);
    return job;
  };

  /** When the language changes, runs Claude wrote in the other language are translated one at a time. */
  let queue: Promise<unknown> = Promise.resolve();
  const translateAll = (to: Lang): void => {
    for (const a of store.getState().automations) {
      const key = `${a.id}:${to}`;
      if (!needsTranslation(a, to) || failedTranslations.has(key) || translating.has(key)) continue;
      let release: (value: Automation | null) => void = () => undefined;
      // Reserve the queue slot so the state counts pending translations.
      translating.set(key, new Promise((resolve) => (release = resolve)));
      queue = queue
        .then(async () => {
          let result: Automation | null = null;
          try {
            translating.delete(key);
            result = lang() === to ? await translateOne(a.id, to).catch(() => null) : null;
          } finally {
            release(result);
          }
        })
        // One failed job never blocks the ones queued after it.
        .catch(() => undefined);
    }
  };
  translateAll(lang());

  const translateScenarioText = options.translateScenario ?? translateScenario;
  const scenarioNeeds = (s: Scenario, to: Lang): boolean => s.lang !== to && !s.translations[to];
  /**
   * Scenarios written in the other language are translated one at a time, in the same queue as the
   * reports. A failed one is not retried until the scenario changes (its key has the edit time).
   */
  const translateScenarios = (to: Lang): void => {
    for (const s of store.getState().scenarios.items) {
      const key = `scenario:${s.id}:${s.updatedAt}:${to}`;
      if (!scenarioNeeds(s, to) || failedTranslations.has(key) || translating.has(key)) continue;
      let release: (value: null) => void = () => undefined;
      translating.set(key, new Promise((resolve) => (release = resolve)));
      queue = queue
        .then(async () => {
          try {
            const latest = store.getState().scenarios.items.find((x) => x.id === s.id);
            // Edited, deleted or the language changed back while it waited: nothing to translate.
            if (lang() !== to || !latest || latest.updatedAt !== s.updatedAt || !scenarioNeeds(latest, to)) return;
            const result = scenarioTextSchema.parse(await translateScenarioText(scenarioText(latest), to));
            if (!translationFits(latest, result)) throw new Error('the translation does not have one text per step and per API call');
            store.saveScenarioTranslation(latest.id, to, result, latest.updatedAt);
          } catch (err) {
            failedTranslations.add(key);
            log.warn('scenario.translate-failed', { scenario: s.id, to, error: err instanceof Error ? err.message : String(err) });
          } finally {
            translating.delete(key);
            release(null);
          }
        })
        .catch(() => undefined);
    }
  };
  translateScenarios(lang());

  const fullState = () => ({ ...store.getState(), translating: translating.size, demo: options.demo === true, setup: currentSetup(), update: currentUpdate(), team: teamState(), perf: perfState() });

  /** Whether anything is in progress or waiting: a Claude run, the queue, a performance check or a translation. */
  const isBusy = (): boolean => {
    const { automations, queue } = store.getState();
    return automations.some((a) => a.finishedAt === null) || queue.items.length > 0 || perfRunning !== null || perfWaiting.length > 0 || translating.size > 0;
  };
  const { onBusyChange } = options;
  if (onBusyChange) {
    let busy = false;
    const timer = setInterval(() => {
      const now = isBusy();
      if (now === busy) return;
      busy = now;
      onBusyChange(busy);
    }, options.busyCheckMs ?? 5000);
    timer.unref();
  }

  /** Nothing may be running or queued while the data is replaced: their results would land in the other data. */
  const assertIdle = (): void => {
    const { automations, queue } = store.getState();
    if (automations.some((a) => a.finishedAt === null) || queue.items.length > 0) {
      throw new HttpError(409, 'Wait until no run is in progress or queued (or stop them) before replacing the data');
    }
  };

  const replaceData = (backup: ReturnType<typeof backupSchema.parse>, reason: 'before-import' | 'before-restore') => {
    const before = lang();
    const saved = store.importBackup(backup, reason);
    if (lang() !== before) translateAll(lang());
    return { saved, runs: backup.runs.length, reports: backup.automations?.length };
  };

  api.post('/import', (req, res) => {
    const backup = backupSchema.parse(req.body);
    assertIdle();
    const { saved, runs, reports } = replaceData(backup, 'before-import');
    log.info('data.import', { runs, reports, previous: saved });
    res.json(fullState());
  });

  /** A folder as the user reads it: "~/Library/…" instead of the full home path. */
  const shown = (dir: string): string => {
    const home = os.homedir();
    return dir === home || dir.startsWith(`${home}/`) ? `~${dir.slice(home.length)}` : dir;
  };

  /** Automatic copies of the data file (one a day, and before every import or restore). */
  api.get('/backups', (_req, res) => {
    res.json({ dir: shown(store.backupsDir), items: store.listBackups() });
  });

  /** Work reports: what this QA tested in a sprint, a week or a month, built from the runs, their QA reports and the [TC] items in Jira. */
  const reportsDir = path.join(path.dirname(store.file), 'reports');
  const workReportFor = (period: ReportPeriod, tcsCreatedAt: readonly number[] | null): WorkReport => {
    const { runs, automations, settings } = store.getState();
    return buildWorkReport(
      {
        runs, automations, types: settings.types, tcsCreatedAt,
        ticketTitles: new Map(store.getJiraState().tickets.map((t) => [t.key, t.summary])),
        who: readQaProfile(profileFile).tester?.name || store.getTeamConfig().name,
        appVersion: version,
      },
      period,
    );
  };
  const reportHtml = (report: WorkReport, l: Lang): string => workReportHtml(report, l, store.getState().settings.ticketBase);

  /**
   * The test cases created between two days, from Jira. Without them the report still has everything
   * else: `at` is null, and `error` says why if Jira is connected.
   */
  const tcsCreatedBetween = async (from: string, to: string): Promise<{ at: number[] | null; error: string | null }> => {
    const creds = store.getJiraCredentials();
    if (!creds.site || !creds.email || !creds.token) return { at: null, error: null };
    try {
      return { at: await fetchTcsCreated(creds, from, to, options.fetchImpl), error: null };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      log.warn('reports.tcs-failed', { error });
      return { at: null, error };
    }
  };

  /** Keeps the last week's, month's and sprint's reports in the reports folder, once each, if anything was done. */
  const saveReports = async (): Promise<void> => {
    try {
      const today = new Date();
      // No board, or Jira does not answer: the week and the month are kept all the same.
      const sprint = await fetchSprints(store.getJiraCredentials(), options.fetchImpl).then((all) => sprintPeriod(all, today, 1), () => null);
      const pending = unsavedPeriods(reportsDir, today, sprint);
      if (pending.length === 0) return;
      const tcs = await tcsCreatedBetween(pending.map((p) => p.from).sort()[0]!, pending.map((p) => p.to).sort().at(-1)!);
      // A saved report is never rewritten: while Jira fails, it waits some days for its created test cases.
      const waitFrom = toYmd(addDays(today, -JIRA_WAIT_DAYS));
      const saved = saveFinishedReports(reportsDir, (period) => (tcs.error !== null && period.to >= waitFrom ? null : workReportFor(period, tcs.at)), (report) => reportHtml(report, lang()), today, sprint);
      if (saved.length > 0) log.info('reports.saved', { files: saved.join(', ') });
    } catch (err) {
      log.error('reports.save-failed', err);
    }
  };
  if (!options.demo) {
    setTimeout(() => void saveReports(), options.firstReportSaveMs ?? 20_000).unref();
    setInterval(() => void saveReports(), REPORT_SAVE_MS).unref();
  }

  const reportQuery = z.object({
    span: z.enum(REPORT_SPANS),
    back: z.coerce.number().int().min(0).max(120).default(0),
    lang: z.enum(LANGUAGES).optional(),
  });

  /** The report of a sprint, a week or a month (`back` periods ago), as an HTML file and as a short text for a channel. */
  api.get('/work-report', async (req, res) => {
    const query = reportQuery.parse(req.query);
    const l = query.lang ?? lang();
    const today = new Date();
    const period =
      query.span === 'sprint' ? sprintPeriod(await fetchSprints(store.getJiraCredentials(), options.fetchImpl), today, query.back) : reportPeriod(query.span, today, query.back);
    if (!period) throw new HttpError(404, 'The Jira board has no such sprint');
    const tcs = await tcsCreatedBetween(period.from, period.to);
    const report = workReportFor(period, tcs.at);
    res.json({
      name: `${periodFileName(report.period)}.html`,
      period: report.period,
      label: periodName(report.period, l),
      empty: isEmptyReport(report),
      counts: { tcsCreated: report.tcsCreated, tcsExecuted: report.summary.cases, tickets: report.tickets.length, smokes: report.smokes.length, regressions: report.regressions.length, bugs: report.summary.bugs, runs: report.summary.executions },
      jiraError: tcs.error === null ? null : translateError(tcs.error, l),
      html: reportHtml(report, l),
      text: workReportText(report, l),
    });
  });

  /** The reports the app saved on its own. */
  api.get('/work-reports', (_req, res) => {
    res.json({ dir: shown(reportsDir), items: listSavedReports(reportsDir).slice(0, 12) });
  });

  /** A copy of the data as it is now. */
  api.post('/backups', (_req, res) => {
    const name = store.backupNow('manual');
    if (!name) throw new HttpError(409, 'There is no data to back up yet');
    res.json({ dir: shown(store.backupsDir), items: store.listBackups(), created: name });
  });

  /** Brings back the runs, reports and settings of a backup (the Jira connection stays as it is). */
  api.post('/backups/:name/restore', (req, res) => {
    const name = String(req.params.name);
    let saved;
    try {
      saved = store.readBackup(name);
    } catch {
      throw new HttpError(422, 'That backup cannot be read');
    }
    if (!saved) throw new HttpError(404, 'That backup does not exist');
    const backup = backupSchema.safeParse({ ...saved.settings, runs: saved.runs, automations: saved.automations });
    if (!backup.success) throw new HttpError(422, 'That backup cannot be read');
    assertIdle();
    const { saved: previous, runs, reports } = replaceData(backup.data, 'before-restore');
    log.info('data.restore', { from: name, runs, reports, previous });
    res.json(fullState());
  });

  /** The end of the app's log, to copy it when something went wrong. */
  api.get('/log', (_req, res) => {
    res.json({ file: shown(log.file), lines: log.tail(300) });
  });

  // ── QA profile: who runs the skills, and who runs the TCs ──────────────────────────────────────
  api.get('/profile', (_req, res) => {
    res.json(readQaProfile(profileFile));
  });

  api.put('/profile', async (req, res) => {
    const profile = writeQaProfile(profileInputSchema.parse(req.body), profileFile);
    log.info('profile.saved', { file: profile.file, tcExecutor: profile.tcExecutor !== null });
    await recheckSetup();
    res.json({ profile, setup: currentSetup() });
  });

  api.get('/jira/myself', async (_req, res) => {
    res.json(await fetchJiraMyself(store.getJiraCredentials(), options.fetchImpl));
  });

  api.get('/jira/users', async (req, res) => {
    const query = z.string().trim().min(2).max(100).parse(req.query.query);
    res.json(await searchJiraUsers(store.getJiraCredentials(), query, options.fetchImpl));
  });

  /** Who a Jira issue is assigned to now (null: nobody), for the Slack line of a bug in a report. */
  api.get('/jira/assignee/:key', async (req, res) => {
    const key = z.string().regex(/^[A-Z][A-Z0-9]+-\d+$/, 'not a Jira key').parse(req.params.key);
    res.json({ assignee: await fetchAssignee(store.getJiraCredentials(), key, options.fetchImpl) });
  });

  api.put('/jira/config', (req, res) => {
    store.saveJiraConfig(jiraConfigSchema.parse(req.body));
    res.json(store.getJiraState());
  });

  api.post('/jira/refresh', async (_req, res) => {
    try {
      const tickets = await fetchJiraTickets(store.getJiraCredentials(), options.fetchImpl);
      const before = store.getJiraState();
      store.saveJiraTickets(tickets);
      // Only when something changed: the app refreshes every few minutes.
      if (before.connection !== 'connected' || before.tickets.length !== tickets.length) log.info('jira.refresh', { tickets: tickets.length });
    } catch (err) {
      // Only Jira failures change the connection state; "not configured yet" is not a failed connection.
      if (err instanceof HttpError && err.status === 502) {
        store.saveJiraError(translateError(err.message, lang()));
        log.warn('jira.refresh-failed', { error: err.message });
      }
      throw err;
    }
    res.json(store.getJiraState());
  });

  const launch = options.launchClaude ?? launchClaude;
  /** Running processes launched by this server. */
  const running = new Map<string, ClaudeHandle>();
  /** Runs whose process is being started (they have no pid yet). */
  const launching = new Set<string>();

  /** Saves a run's result and completes its test run. */
  const complete = (id: string, result: AutomationResult) => {
    const automation = store.getAutomation(id);
    if (!automation) throw new HttpError(404, 'That run does not exist or was dismissed');
    if (automation.finishedAt !== null) throw new HttpError(409, 'That run already has a result');
    const valid = VERDICTS_BY_KIND[automation.kind];
    if (!valid.includes(result.verdict)) {
      throw new HttpError(400, `Verdict ${result.verdict} is not valid for this run: use ${valid.join(', ')}`);
    }
    const { verdict, summary, link } = result;
    // In test mode nothing goes to Jira: a comment Claude prepared anyway is not offered for posting.
    let details = automation.dryRun && result.details ? { ...result.details, jiraComment: null, preparedBugs: [] } : result.details;
    // Prepared bugs are only for the run's own ticket and only an orchestrator's; Claude never says one was created.
    if (details) {
      const dev = automation.approvals?.dev ?? null;
      const preparedBugs = automation.kind !== 'orchestrator'
        ? []
        : details.preparedBugs
            .map((b) => ({ ...b, sourceKey: b.sourceKey || automation.target, key: '', steps: {} }))
            .filter((b) => b.sourceKey === automation.target)
            .map((b) => (b.assigneeAccountId || !dev ? b : { ...b, assigneeAccountId: dev.accountId, assigneeName: dev.name }));
      details = { ...details, preparedBugs };
    }
    // When the ticket passes, its [TC] items go to the TC executor even if Claude left that step out.
    if (automation.kind === 'orchestrator' && details?.jiraComment) {
      const earlier = store.getState().automations.filter((a) => a.id !== id);
      details = { ...details, jiraComment: handOffTcItems(details.jiraComment, verdict, readQaProfile(profileFile).tcExecutor, earlier, store.getState().settings.qa.tcStatus) };
    }
    const runInput = runInputSchema.parse(runForAutomation(automation, store.getState().settings, result));
    const finished = store.finishAutomation(id, { verdict, summary, link, details }, runInput);
    if (finished) {
      log[verdict === 'FAILED' || verdict === 'BLOCKED' || verdict === 'NO-GO' ? 'warn' : 'info']('claude.finish', {
        id, kind: automation.kind, target: automation.target, site: automation.site, verdict,
        minutes: Math.round((Date.now() - automation.startedAt) / 60_000), summary: summary.split('\n')[0]?.slice(0, 200),
      });
      afterFinish(finished);
    }
    // Its lane is free: the next queued run starts after the pause.
    pump();
    return finished;
  };

  /** Closes as BLOCKED a run whose process ended or was stopped without reporting. */
  const closeUnreported = (id: string, summary: string): void => {
    const automation = store.getAutomation(id);
    if (!automation || automation.finishedAt !== null) return;
    complete(id, automationResultSchema.parse({ verdict: 'BLOCKED', summary: summary.slice(0, 4900) }));
  };

  /** What a launch needs: the run to record (with its lane) and the prompt for Claude. */
  interface LaunchSpec {
    input: Parameters<Store['startAutomation']>[0];
    /** `approvals`: the orchestrator's, with the developer the app resolved at launch. */
    prompt: (extra: string, approvals?: TesterApprovals | null) => string;
  }

  /** The orchestrator on a loaded ticket, on the site its Jira status maps to (On Develop → QA, On Staging → STG). */
  const orchestratorSpec = (key: string, fullCoverage = false, approvals: TesterApprovals | null = null): LaunchSpec => {
    if (!isTicketKey(key)) throw new HttpError(400, `Invalid ticket: ${key}`);
    const ticket = store.getJiraState().tickets.find((t) => t.key === key);
    if (!ticket) throw new HttpError(404, `${key} is not among the loaded Jira tickets`);
    const { qa } = store.getState().settings;
    const site = siteForStatus(ticket.status, qa);
    if (!site) {
      throw new HttpError(409, `${key} is in "${ticket.status}"; the orchestrator is for tickets in ${orList(readyStatuses(qa))}`);
    }
    const title = automationTitle('orchestrator', key, lang(), ticket.summary);
    return {
      input: { kind: 'orchestrator', target: key, env: site.env, title, site: site.id, ticketType: ticket.type, fullCoverage, approvals },
      prompt: (extra, resolved = approvals) => orchestratorPrompt(key, site, qa, extra, fullCoverage, resolved),
    };
  };

  const smokeSpec = (siteId: unknown): LaunchSpec => {
    const { qa } = store.getState().settings;
    const site = findSite(siteId, qa);
    if (!site) throw new HttpError(400, `That site does not exist: choose ${orList(qa.sites.map((s) => s.name))}`);
    const title = automationTitle('smoke', site.name, lang());
    return { input: { kind: 'smoke', target: site.name, env: site.env, title, site: site.id }, prompt: (extra) => smokePrompt(site.id, qa, extra) };
  };

  const regressionSpec = (run: string, dryRun: boolean): LaunchSpec => {
    const { qa } = store.getState().settings;
    const env = findSite(qa.regressionSiteId, qa)?.env ?? '';
    const title = automationTitle('regression', run, lang(), '', dryRun);
    return {
      input: { kind: 'regression', target: run, env, title, dryRun, site: qa.regressionSiteId },
      prompt: (extra) => regressionPrompt(run, qa, extra, dryRun),
    };
  };

  /** The spec of a queued run, read again when its turn comes (the ticket or the settings may have changed). */
  const specFor = (item: QueueItem): LaunchSpec =>
    item.kind === 'orchestrator' ? orchestratorSpec(item.target, item.fullCoverage, item.approvals) : item.kind === 'smoke' ? smokeSpec(item.site) : regressionSpec(item.target, item.dryRun);

  /**
   * Assigns an orchestrator's ticket to the QA running it, before Claude starts: their click is the
   * approval, and in the unattended run the Jira tool's writes wait for one nobody can give. Never
   * stops the run: if Jira cannot, Claude is told to prepare the assignment as a step.
   */
  const assignForRun = async (key: string): Promise<JiraLaunch> => {
    const creds = store.getJiraCredentials();
    const profile = readQaProfile(profileFile);
    const tcExecutor = profile.tcExecutor;
    const tcStatus = store.getState().settings.qa.tcStatus;
    if (!creds.site || !creds.email || !creds.token) return { key, tester: null, previous: null, error: 'Jira is not connected in the dashboard', tcExecutor, tcStatus };
    try {
      const tester = profile.tester ?? (await fetchJiraMyself(creds, options.fetchImpl));
      const previous = await fetchAssignee(creds, key, options.fetchImpl);
      if (previous?.accountId !== tester.accountId) await assignIssue(creds, key, tester.accountId, options.fetchImpl);
      log.info('jira.assign', { key, to: tester.name, from: previous?.name ?? 'nobody' });
      return { key, tester, previous, error: '', tcExecutor, tcStatus };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      log.warn('jira.assign-failed', { key, error });
      return { key, tester: null, previous: null, error, tcExecutor, tcStatus };
    }
  };

  /** Launches Claude Code in the background and leaves the run "in progress" until it reports the result. */
  const launchAutomation = async ({ input, prompt }: LaunchSpec) => {
    prompt(''); // Validate before recording anything.
    const check = assertCanLaunch(input.kind);
    if (check) await check;
    // A double click does not launch two Claude processes on the same target; another site or ticket can run at the same time.
    const busy = store.getState().automations.find((a) => a.finishedAt === null && a.kind === input.kind && a.target === input.target);
    if (busy) throw new HttpError(409, `There is already a run in progress for ${input.kind === 'orchestrator' ? input.target : `${input.kind} ${input.target}`.trim()}`);
    const settings = store.getState().settings;
    const automation = store.startAutomation(input, (a) => runInputSchema.parse(runForAutomation(a, settings)));
    const reportKey = store.newReportKey(automation.id);
    const en = settings.language === 'en';
    launching.add(automation.id);
    try {
      const jira = input.kind === 'orchestrator' && !input.dryRun ? await assignForRun(input.target) : null;
      // No developer chosen in the dialog: the one the ticket had before the tester, as Jira says.
      let approvals = input.approvals ?? null;
      if (approvals && !approvals.dev && jira?.previous && jira.previous.accountId !== jira.tester?.accountId) {
        approvals = { ...approvals, dev: jira.previous };
        store.setAutomationApprovals(automation.id, approvals);
      }
      const handle = await launch({
        id: automation.id,
        prompt: prompt(reportInstruction(input.kind, port, automation.id, settings.language, reportKey) + (jira ? jiraInstruction(jira, settings.language) : ''), approvals),
        onExit: ({ code, lastMessage }) => {
          running.delete(automation.id);
          // Claude reports with a POST before exiting; if it did not, the run must not stay "in progress" forever.
          const why = en
            ? `Claude finished without reporting a result (exit code ${code ?? 'none'}).`
            : `Claude terminó sin reportar el resultado (código de salida ${code ?? 'ninguno'}).`;
          closeUnreported(automation.id, [why, lastMessage].filter(Boolean).join('\n'));
        },
      });
      running.set(automation.id, handle);
      store.setAutomationProcess(automation.id, handle.pid, handle.logFile);
      log.info('claude.start', {
        id: automation.id, kind: input.kind, target: input.target, site: input.site, dryRun: input.dryRun || undefined, fullCoverage: input.fullCoverage || undefined,
        queued: input.queued ? `batch ${input.queued.batch}${input.queued.retries ? ' retry' : ''}` : undefined, pid: handle.pid, claudeLog: handle.logFile,
      });
    } catch (err) {
      store.deleteAutomation(automation.id);
      log.error('claude.launch-failed', err, { kind: input.kind, target: input.target, site: input.site });
      throw err;
    } finally {
      launching.delete(automation.id);
    }
    return store.getAutomation(automation.id);
  };

  // ── Queue: one run at a time per site ───────────────────────────────────────────────────────────
  const laneGapMs = options.laneGapMs ?? LANE_GAP_MS;
  /** Lanes whose next queued run is being started. */
  const starting = new Set<string>();
  const laneBusy = (site: string): boolean => {
    const { automations, settings } = store.getState();
    return starting.has(site) || automations.some((a) => a.finishedAt === null && laneOf(a, settings.qa) === site);
  };
  const runLabel = (kind: Automation['kind'], target: string): string => (kind === 'orchestrator' ? target : `${kind} ${target}`.trim());

  /**
   * A launch from a button or the assistant: it starts now if its site's lane is free, or waits in
   * the queue behind the runs already there (HTTP 202 with its position).
   */
  const requestLaunch = async (spec: LaunchSpec): Promise<Automation | null | { queued: QueueItem; position: number }> => {
    spec.prompt(''); // Validate before recording anything.
    const { kind, target, site } = spec.input;
    // Refused before queueing too: a run that cannot start should not wait in line.
    const check = assertCanLaunch(kind);
    if (check) await check;
    const { automations, queue } = store.getState();
    // A double click does not launch or queue the same run twice.
    if (automations.some((a) => a.finishedAt === null && a.kind === kind && a.target === target)) {
      throw new HttpError(409, `There is already a run in progress for ${runLabel(kind, target)}`);
    }
    if (queue.items.some((q) => q.kind === kind && q.target === target)) throw new HttpError(409, `${runLabel(kind, target)} is already queued`);
    if (laneBusy(site) || queue.items.some((q) => q.site === site)) {
      const [queued] = store.enqueue([{ kind, target, site, dryRun: spec.input.dryRun ?? false, fullCoverage: spec.input.fullCoverage ?? false, approvals: spec.input.approvals ?? null }]);
      const position = queuePosition(store.getState().queue.items, queued!);
      log.info('queue.add', { kind, target, site, position });
      return { queued: queued!, position };
    }
    return launchAutomation(spec);
  };

  /**
   * A queued ticket a teammate is validating now, or validated on this site after it was queued, is
   * not run again here (the team folder is read every minute, so two Macs can still overlap briefly).
   */
  const teammateBlocker = (item: QueueItem): void => {
    if (!store.getTeamConfig().folder) return;
    syncTeam();
    const site = findSite(item.site, store.getState().settings.qa) ?? null;
    const claim = claimFor(teamClaims(teammates), item.target, site);
    if (claim?.state === 'running') throw new HttpError(409, `${claim.by} is already validating ${item.target}`);
    if (claim?.state === 'validated' && claim.at > item.addedAt) {
      throw new HttpError(409, `${claim.by} validated ${item.target} after it was queued: ${claim.verdict}`);
    }
  };

  /** Starts a queued run. If it no longer applies it is dropped saying why; if Claude cannot start, its lane stops. */
  const startQueued = async (item: QueueItem): Promise<void> => {
    starting.add(item.site);
    store.dequeue(item.id);
    const message = (err: unknown): string => translateError(err instanceof Error ? err.message : String(err), lang());
    try {
      let spec: LaunchSpec;
      try {
        spec = specFor(item);
        if (spec.input.site !== item.site) {
          throw new HttpError(409, `${item.target} moved to another site's status; launch it again from its card`);
        }
        if (item.kind === 'orchestrator') teammateBlocker(item);
      } catch (err) {
        store.recordSkip(item, message(err));
        log.warn('queue.skip', { kind: item.kind, target: item.target, site: item.site, reason: message(err) });
        return;
      }
      try {
        await launchAutomation({ ...spec, input: { ...spec.input, queued: { batch: item.batch, retries: item.retries } } });
      } catch (err) {
        if (err instanceof HttpError && err.status < 500) {
          store.recordSkip(item, message(err));
          log.warn('queue.skip', { kind: item.kind, target: item.target, site: item.site, reason: message(err) });
        } else {
          // Claude Code could not start: the run waits at the head of its lane until the user resumes it.
          store.requeueFirst(item);
          store.setLanePaused(item.site, lang() === 'en' ? `Claude could not start: ${message(err)}` : `Claude no pudo empezar: ${message(err)}`);
          log.warn('queue.pause', { site: item.site, reason: message(err) });
        }
      }
    } finally {
      starting.delete(item.site);
      pump();
    }
  };

  /** When each lane was last resumed: earlier BLOCKED runs no longer count towards pausing it. */
  const resumedAt = new Map<string, number>();

  // ── Sign-in to the sites: the app signs in when a session expires, never Claude ──────────────────
  const siteLogins = new SiteLoginStore(path.join(path.dirname(store.file), 'site-logins.json'), options.secrets);
  /** A site's current URL, which its saved password must match to be used. */
  const siteUrl = (id: string): string | undefined => findSite(id, store.getState().settings.qa)?.url;
  siteLogins.bindUnbound(siteUrl);
  const signInChrome = options.chromeLogin ?? chromeLogin;
  const autoLoginGapMs = options.autoLoginGapMs ?? AUTO_LOGIN_GAP_MS;
  /** When the app last signed in on its own to each site. */
  const autoLoginAt = new Map<string, number>();
  /** Sites being signed in to right now. */
  const signingIn = new Set<string>();

  /** Signs in to a site with its saved username and password; logs the outcome, never the password. */
  const signIn = async (siteId: string, how: 'auto' | 'test'): Promise<SiteLoginResult> => {
    const site = findSite(siteId, store.getState().settings.qa);
    if (site && siteLogins.saved(siteId) && !siteLogins.has(siteId, site.url)) {
      log.warn('site.login', { site: siteId, how, reason: 'url-changed' });
      return { ok: false, reason: 'url-changed' };
    }
    const login = site && siteLogins.get(siteId, site.url);
    if (!site || !login) return { ok: false, reason: 'unavailable' };
    signingIn.add(siteId);
    try {
      const result = await signInChrome(site.url, login.username, login.password);
      if (result.ok) log.info('site.login', { site: siteId, how, state: result.state });
      else log.warn('site.login', { site: siteId, how, reason: result.reason, detail: result.detail });
      return result;
    } finally {
      signingIn.delete(siteId);
    }
  };

  const canAutoLogin = (site: string): boolean =>
    !signingIn.has(site) && siteLogins.has(site, siteUrl(site) ?? '') && Date.now() - (autoLoginAt.get(site) ?? -Infinity) >= autoLoginGapMs;

  /**
   * The session expired with runs waiting: the site pauses while the app signs in, and goes on by
   * itself if it worked. If not, it stays paused saying why, as before there were saved sign-ins.
   */
  const autoLogin = (site: string, lastSummary: string): void => {
    const en = store.getState().settings.language === 'en';
    const name = findSite(site, store.getState().settings.qa)?.name ?? site;
    const signingText = en ? `The ${name} session expired: signing in with the saved username…` : `La sesión de ${name} expiró: iniciando sesión con el usuario guardado…`;
    autoLoginAt.set(site, Date.now());
    store.setLanePaused(site, signingText);
    log.info('queue.pause', { site, reason: 'signing in' });
    void signIn(site, 'auto').then((result) => {
      // The QA may have resumed or changed the pause meanwhile: then it is theirs.
      if (store.getState().queue.paused[site] !== signingText) return;
      if (result.ok) {
        store.setLanePaused(site, null);
        resumedAt.set(site, Date.now());
        log.info('queue.resume', { site, reason: 'signed in' });
        pump();
        return;
      }
      const lang = store.getState().settings.language;
      const why = lang === 'en'
        ? `The ${name} session expired and the app could not sign in: ${loginFailureText(result, lang)} Sign in by hand in the Chrome Claude uses, then Resume. Last run: ${lastSummary}`
        : `La sesión de ${name} expiró y la app no pudo iniciar sesión: ${loginFailureText(result, lang)} Inicia sesión a mano en el Chrome que usa Claude y pulsa Reanudar. La última: ${lastSummary}`;
      store.setLanePaused(site, why.slice(0, 500));
    });
  };
  /** Two runs in a row BLOCKED by the environment on a site pause its queue. */
  const PAUSE_AFTER_BLOCKS = 2;

  /**
   * What a finished run means for the queue: a ticket BLOCKED by the environment is retried once at
   * the end of its site; a used-up Claude plan pauses every site with runs waiting; an expired sign-in
   * session pauses its site at once, with the queued run back first and its retry kept; two runs in a
   * row BLOCKED by the environment pause their site; and when a whole batch is done, its summary is kept.
   */
  const afterFinish = (a: Automation): void => {
    const { automations, queue, settings } = store.getState();
    const en = settings.language === 'en';
    const site = laneOf(a, settings.qa);
    const expired = isSessionExpired(a) && !isUsageLimit(a);
    if (a.queued && expired) {
      // Nothing was tested: it runs first, as it was, once the QA signs in and resumes.
      const [again] = store.enqueue([{ kind: a.kind, target: a.target, site, dryRun: a.dryRun, fullCoverage: a.fullCoverage, approvals: a.approvals, batch: a.queued.batch, retries: a.queued.retries }]);
      store.requeueFirst(again!);
      log.info('queue.requeue', { target: a.target, site, reason: 'sign-in session expired' });
    } else if (a.queued && a.kind === 'orchestrator' && a.queued.retries < 1 && isEnvironmentBlock(a) && !isUsageLimit(a)) {
      store.enqueue([{ kind: a.kind, target: a.target, site, dryRun: a.dryRun, fullCoverage: a.fullCoverage, approvals: a.approvals, batch: a.queued.batch, retries: a.queued.retries + 1 }]);
      log.info('queue.retry', { target: a.target, site, reason: 'BLOCKED by the environment' });
    }
    const waiting = new Set(store.getState().queue.items.map((q) => q.site));
    if (expired && waiting.has(site) && queue.paused[site] === undefined && canAutoLogin(site)) {
      autoLogin(site, a.summary);
    } else if (expired && waiting.has(site) && queue.paused[site] === undefined) {
      const where = settings.qa.sites.find((s) => s.id === site);
      const name = where?.name ?? site;
      const url = where?.url ?? '';
      const why = en
        ? `The ${name} sign-in session expired in Chrome and Claude does not type passwords. Sign in${url ? ` to ${url}` : ''} in the Chrome Claude uses, then Resume. Last run: ${a.summary}`
        : `La sesión de ${name} expiró en Chrome y Claude no escribe contraseñas. Inicia sesión${url ? ` en ${url}` : ''} en el Chrome que usa Claude y pulsa Reanudar. La última: ${a.summary}`;
      store.setLanePaused(site, why.slice(0, 500));
      log.warn('queue.pause', { site, reason: 'sign-in session expired' });
    } else if (isUsageLimit(a)) {
      const why = en ? `Claude's usage limit was reached: ${a.summary}` : `Se alcanzó el límite de uso de Claude: ${a.summary}`;
      for (const lane of waiting) {
        if (queue.paused[lane] !== undefined) continue;
        store.setLanePaused(lane, why.slice(0, 500));
        log.warn('queue.pause', { site: lane, reason: 'Claude usage limit' });
      }
    } else if (waiting.has(site) && queue.paused[site] === undefined) {
      const since = resumedAt.get(site) ?? 0;
      const recent = automations
        .filter((x) => x.finishedAt !== null && x.finishedAt > since && laneOf(x, settings.qa) === site)
        .sort((x, y) => y.finishedAt! - x.finishedAt!)
        .slice(0, PAUSE_AFTER_BLOCKS);
      if (recent.length === PAUSE_AFTER_BLOCKS && recent.every((x) => isEnvironmentBlock(x))) {
        const why = en
          ? `${PAUSE_AFTER_BLOCKS} runs in a row were BLOCKED by the environment (site, login or browser). Last one: ${a.summary}`
          : `${PAUSE_AFTER_BLOCKS} ejecuciones seguidas quedaron BLOCKED por el ambiente (sitio, login o navegador). La última: ${a.summary}`;
        store.setLanePaused(site, why.slice(0, 500));
        log.warn('queue.pause', { site, reason: `${PAUSE_AFTER_BLOCKS} runs in a row BLOCKED by the environment` });
      }
    }
    // The batch is done when none of its runs is waiting or running.
    if (a.queued) {
      const { batch } = a.queued;
      const state = store.getState();
      const inBatch = state.automations.filter((x) => x.queued?.batch === batch);
      if (!state.queue.items.some((q) => q.batch === batch) && inBatch.every((x) => x.finishedAt !== null)) {
        // The last attempt of each run decides (a retried ticket counts once).
        const last = new Map<string, Automation>();
        for (const x of [...inBatch].sort((p, q) => p.startedAt - q.startedAt)) last.set(`${x.kind}:${x.target}`, x);
        const verdicts: Partial<Record<NonNullable<Automation['verdict']>, number>> = {};
        for (const x of last.values()) if (x.verdict) verdicts[x.verdict] = (verdicts[x.verdict] ?? 0) + 1;
        const from = Math.min(...inBatch.map((x) => x.startedAt));
        const to = Math.max(...inBatch.map((x) => x.finishedAt!));
        const minutes = Math.max(1, Math.round((to - from) / 60_000));
        store.recordBatchDone({ batch, at: Date.now(), verdicts, minutes });
        log.info('queue.batch-done', { batch, minutes, ...verdicts });
      }
    }
  };

  let gapTimer: NodeJS.Timeout | null = null;
  /** Starts the next queued run on every free lane, once the pause after its last run is over. */
  const pump = (): void => {
    if (port === 0) return; // The report URL needs the port: the first request brings it.
    const { automations, queue, settings } = store.getState();
    let soonest = Infinity;
    for (const site of new Set(queue.items.map((q) => q.site))) {
      if (queue.paused[site] !== undefined || laneBusy(site)) continue;
      const lastEnd = Math.max(0, ...automations.filter((a) => a.finishedAt !== null && laneOf(a, settings.qa) === site).map((a) => a.finishedAt!));
      const wait = lastEnd + laneGapMs - Date.now();
      if (wait > 0) soonest = Math.min(soonest, wait);
      else void startQueued(queue.items.find((q) => q.site === site)!);
    }
    if (gapTimer) clearTimeout(gapTimer);
    gapTimer = null;
    if (soonest !== Infinity) {
      gapTimer = setTimeout(() => {
        gapTimer = null;
        pump();
      }, soonest);
      gapTimer.unref();
    }
  };

  /** Stops a run's process, whether this server or a previous one launched it. */
  const stopProcess = (id: string): void => {
    const handle = running.get(id);
    if (handle) handle.stop();
    else {
      // A pid saved by an earlier session is only signaled if it is still that Claude process (pids get reused).
      const pid = store.getAutomation(id)?.pid;
      if (pid && processAlive(pid)) stopPid(pid);
    }
    running.delete(id);
  };

  /**
   * Runs this server did not launch (the app was closed or crashed while they ran) are watched here:
   * one whose Claude process is gone is closed as BLOCKED, and one past the time limit is stopped.
   * Without this they stayed "in progress" forever and blocked new runs on the same target.
   */
  const processAlive = options.processAlive ?? isClaudeProcess;
  const checkOrphans = (): void => {
    const en = lang() === 'en';
    for (const a of store.getState().automations) {
      if (a.finishedAt !== null || running.has(a.id) || launching.has(a.id)) continue;
      const tail = a.logFile ? lastMessage(a.logFile) : '';
      if (!a.pid || !processAlive(a.pid)) {
        const why = en
          ? 'Claude stopped without reporting a result (the app was closed or restarted while it ran).'
          : 'Claude se detuvo sin reportar el resultado (la app se cerró o reinició mientras corría).';
        log.warn('claude.orphan', { id: a.id, target: a.target, pid: a.pid, reason: 'process gone' });
        closeUnreported(a.id, [why, tail].filter(Boolean).join('\n'));
      } else if (Date.now() - a.startedAt > MAX_RUN_MS) {
        stopPid(a.pid);
        log.warn('claude.orphan', { id: a.id, target: a.target, pid: a.pid, reason: 'time limit' });
        closeUnreported(a.id, en ? 'Stopped: it ran longer than the time limit.' : 'Detenida: superó el tiempo máximo.');
      }
    }
  };
  checkOrphans();
  setInterval(checkOrphans, ORPHAN_CHECK_MS).unref();

  /** Answer to a launch: the run (200) or, if its site was busy, its place in the queue (202). */
  const sendLaunch = (res: express.Response, result: Awaited<ReturnType<typeof requestLaunch>>): void => {
    // `position` is only in the queued answer (an Automation has a `queued` field of its own).
    res.status(result && 'position' in result ? 202 : 200).json(result);
  };

  /**
   * The approvals the tester gave in the dialog, or none (the assistant, an older window): then the run
   * goes as before, and the skill decides unattended. The choices become the dialog's next defaults.
   */
  const launchApprovals = (raw: unknown): TesterApprovals | null => {
    if (raw === undefined || raw === null) return null;
    const approvals = testerApprovalsSchema.parse(raw);
    const { settings } = store.getState();
    const { dev: _dev, ...defaults } = approvals;
    if (JSON.stringify(defaults) !== JSON.stringify(settings.launchApprovals) || !settings.approvalsConfirmed) {
      store.saveSettings({ ...settings, launchApprovals: defaults, approvalsConfirmed: true });
    }
    return approvals;
  };

  api.post('/orchestrator/:key', async (req, res) => {
    const body = (req.body ?? {}) as { fullCoverage?: unknown; approvals?: unknown; saved?: unknown };
    const key = String(req.params.key);
    // The ticket is checked before the approvals are kept as the next defaults.
    orchestratorSpec(key, body.fullCoverage === true);
    // ▷ Run once the approvals were confirmed (v1.49.0): the saved ones; the launch fills the developer from Jira, as for the queue.
    const approvals = body.saved === true ? { ...store.getState().settings.launchApprovals, dev: null } : launchApprovals(body.approvals);
    sendLaunch(res, await requestLaunch(orchestratorSpec(key, body.fullCoverage === true, approvals)));
  });

  /** Who to return a ticket to (its assignee, or the one it was taken from), for the approvals dialog. */
  api.get('/jira/developer/:key', async (req, res) => {
    const key = String(req.params.key);
    if (!isTicketKey(key)) throw new HttpError(400, `Invalid ticket: ${key}`);
    const creds = store.getJiraCredentials();
    const tester = readQaProfile(profileFile).tester ?? (await fetchJiraMyself(creds, options.fetchImpl));
    res.json(await ticketDeveloper(creds, key, tester.accountId, options.fetchImpl));
  });

  api.post('/regression', async (req, res) => {
    const body = (req.body ?? {}) as { run?: unknown; dryRun?: unknown };
    const run = typeof body.run === 'string' ? body.run.trim() : '';
    sendLaunch(res, await requestLaunch(regressionSpec(run, body.dryRun === true)));
  });

  api.post('/smoke', async (req, res) => {
    const { site } = (req.body ?? {}) as { site?: unknown };
    sendLaunch(res, await requestLaunch(smokeSpec(site)));
  });


  /** "Validate all": queues the chosen tickets, each on its site's lane, in the app's order. */
  api.post('/queue', async (req, res) => {
    const { keys, approvals: raw } = z.object({ keys: z.array(z.string().trim().max(50)).min(1).max(100), approvals: z.unknown().optional() }).parse(req.body);
    const check = assertCanLaunch('orchestrator');
    if (check) await check;
    // One set of approvals for every ticket; each goes back to its own previous assignee.
    const shared = launchApprovals(raw);
    const approvals = shared && { ...shared, dev: null };
    const wanted = new Set(keys);
    const chosen = ticketsToValidate(store.getState()).filter((c) => wanted.has(c.ticket.key));
    if (chosen.length === 0) throw new HttpError(409, 'None of those tickets can be queued (not ready, already running or already queued)');
    const [first] = store.enqueue(chosen.map((c) => ({ kind: 'orchestrator', target: c.ticket.key, site: c.site.id, dryRun: false, approvals })));
    log.info('queue.add', { batch: first?.batch, tickets: chosen.map((c) => `${c.ticket.key}@${c.site.id}`).join(',') });
    pump();
    res.json(fullState());
  });

  api.delete('/queue/:id', (req, res) => {
    const item = store.getState().queue.items.find((q) => q.id === String(req.params.id));
    if (!store.dequeue(String(req.params.id))) throw new HttpError(404, 'That run is no longer queued');
    log.info('queue.remove', { kind: item?.kind, target: item?.target, site: item?.site });
    res.json(fullState());
  });

  api.post('/queue/:id/move', (req, res) => {
    const { direction } = z.object({ direction: z.enum(['up', 'down']) }).parse(req.body);
    if (!store.moveQueued(String(req.params.id), direction)) throw new HttpError(404, 'That run is no longer queued');
    res.json(fullState());
  });

  // Saved sign-ins: the password goes in, never out.
  const siteParam = (id: unknown): string => {
    const site = findSite(id, store.getState().settings.qa);
    if (!site) throw new HttpError(404, 'That site does not exist');
    return site.id;
  };
  const loginList = (): SiteLoginList => {
    const ids = new Set(store.getState().settings.qa.sites.map((s) => s.id));
    return { available: siteLogins.available, logins: siteLogins.list(siteUrl).filter((l) => ids.has(l.site)) };
  };
  api.get('/site-logins', (_req, res) => {
    res.json(loginList());
  });
  api.put('/site-logins/:site', (req, res) => {
    const site = siteParam(req.params.site);
    const { username, password } = z
      .object({ username: z.string().trim().min(1, 'The username is missing').max(200), password: z.string().max(500).optional() })
      .parse(req.body);
    if (!siteLogins.available) throw new HttpError(409, 'Saving passwords only works in the desktop app (it encrypts them with the macOS Keychain)');
    const url = siteUrl(site)!;
    if (!password && siteLogins.saved(site) && !siteLogins.has(site, url)) {
      throw new HttpError(400, 'The site URL changed since the password was saved: type the password again');
    }
    if (!password && !siteLogins.saved(site)) throw new HttpError(400, 'The password is missing');
    siteLogins.save(site, url, username, password || undefined);
    log.info('site.login.saved', { site });
    res.json(loginList());
  });
  api.delete('/site-logins/:site', (req, res) => {
    const site = String(req.params.site);
    if (siteLogins.remove(site)) log.info('site.login.removed', { site });
    res.json(loginList());
  });
  /** Tries the saved sign-in now, in a new Chrome tab; refused while a run uses that site. */
  api.post('/site-logins/:site/test', async (req, res) => {
    const site = siteParam(req.params.site);
    if (!siteLogins.saved(site) || !siteLogins.available) throw new HttpError(404, 'This site has no saved sign-in');
    if (laneBusy(site) || signingIn.has(site)) throw new HttpError(409, 'A run is using this site right now: try when it finishes');
    res.json(await signIn(site, 'test'));
  });

  /** Lets a stopped lane go on (after fixing what kept Claude from starting). */
  api.post('/queue/resume', (req, res) => {
    const { site } = z.object({ site: z.string().max(100) }).parse(req.body);
    store.setLanePaused(site, null);
    resumedAt.set(site, Date.now());
    log.info('queue.resume', { site });
    pump();
    res.json(fullState());
  });

  api.post(['/automation/:id/result', '/automation/:id/result/:key'], (req, res) => {
    const id = String(req.params.id);
    // Only the Claude process this run launched has its key (the last segment of the report URL in its prompt).
    const key = typeof req.params.key === 'string' ? req.params.key : '';
    if (store.getAutomation(id) && !store.acceptsReportKey(id, key)) throw new HttpError(403, 'Invalid or missing report key');
    res.json(complete(id, automationResultSchema.parse(req.body)));
  });

  /** What Claude is doing, to follow the run from the app. */
  api.get('/automation/:id/activity', (req, res) => {
    const automation = store.getAutomation(String(req.params.id));
    if (!automation) throw new HttpError(404, 'That run no longer exists');
    res.json({ items: automation.logFile ? readActivity(automation.logFile) : [], logFile: automation.logFile });
  });

  /** Translates the report into the requested language (or the app's) if Claude wrote it in another. */
  api.post('/automation/:id/translate', async (req, res) => {
    const id = String(req.params.id);
    if (!store.getAutomation(id)) throw new HttpError(404, 'That run no longer exists');
    const { lang: to = lang() } = (req.body ?? {}) as { lang?: Lang };
    const target: Lang = to === 'en' ? 'en' : 'es';
    failedTranslations.delete(`${id}:${target}`);
    res.json(await translateOne(id, target));
  });

  /** Runs being published: a second click while Jira is answering does not make anything twice. */
  const posting = new Set<string>();

  /**
   * Makes one prepared Jira step of `ticket`'s comment; `refs` maps `$name` to the issues earlier
   * steps created. An issue that already existed (the [TC] items of an earlier run) is changed only
   * if Jira shows it linked to the ticket; `linked` remembers the ones already checked.
   */
  const runJiraStep = async (
    id: string, ticket: string, index: number, step: JiraStep, refs: Map<string, string>, linked: Set<string>,
  ): Promise<string> => {
    const creds = store.getJiraCredentials();
    const fetchImpl = options.fetchImpl;
    const keyOf = (key: string): string => {
      if (!key.startsWith('$')) return key;
      const made = refs.get(key);
      if (!made) throw new HttpError(409, `${key} was not created by an earlier step`);
      return made;
    };
    const targetOf = async (key: string): Promise<string> => {
      const target = keyOf(key);
      if (key.startsWith('$') || target === ticket || linked.has(target)) return target;
      if (!(await isLinkedTo(creds, target, ticket, fetchImpl))) {
        throw new HttpError(409, `${target} is not linked to ${ticket}: the dashboard only changes ${ticket}, the issues linked to it and the ones its steps create`);
      }
      linked.add(target);
      return target;
    };
    if (step.op === 'transition') return transitionIssue(creds, await targetOf(step.key), step.to, fetchImpl);
    if (step.op === 'assign') {
      await assignIssue(creds, await targetOf(step.key), step.accountId, fetchImpl);
      return step.name || step.accountId;
    }
    // A retry does not create it again: its key was saved as soon as Jira made it.
    let key = step.result;
    if (!key) {
      key = await createIssue(creds, step, fetchImpl);
      store.saveJiraStep(id, index, { result: key });
    }
    refs.set(step.ref, key);
    if (step.description) await setDescription(creds, key, step.description, fetchImpl);
    if (step.relatesTo) await linkIssues(creds, step.linkType, key, keyOf(step.relatesTo), fetchImpl);
    return key;
  };

  /**
   * Publishes what Claude left ready for Jira: the QA comment (with the edited text, if sent), then
   * its steps in order (transitions, assignments, new issues). It stops at the first step that fails
   * and records why; publishing again goes on from there, without repeating what was done.
   */
  api.post(['/automation/:id/jira-comment', '/automation/:id/jira-publish'], async (req, res) => {
    const id = String(req.params.id);
    const comment = store.getAutomation(id)?.details?.jiraComment;
    if (!comment) throw new HttpError(404, 'This run has no Jira comment');
    const pending = comment.steps.some((s) => !s.done);
    if (posting.has(id) || (comment.posted && !pending)) throw new HttpError(409, 'That comment is already posted on Jira');
    if (comment.dismissed) throw new HttpError(409, 'That comment is dismissed; restore it to post it');
    const { body } = (req.body ?? {}) as { body?: unknown };
    const text = typeof body === 'string' && body.trim() ? body.trim().slice(0, 30000) : comment.body;
    posting.add(id);
    try {
      if (!comment.posted) {
        const url = await postJiraComment(store.getJiraCredentials(), comment.key, text, options.fetchImpl);
        log.info('jira.comment', { key: comment.key, run: id });
        store.saveJiraCommentPosted(id, text, url);
      }
      const refs = new Map<string, string>();
      const linked = new Set<string>();
      for (const [index, step] of comment.steps.entries()) {
        if (step.done) {
          if (step.op === 'create') refs.set(step.ref, step.result);
          continue;
        }
        const current = store.getAutomation(id)!.details!.jiraComment!.steps[index]!;
        try {
          const result = await runJiraStep(id, comment.key, index, current, refs, linked);
          store.saveJiraStep(id, index, { done: true, result, error: '' });
          log.info('jira.step', { run: id, op: step.op, key: step.op === 'create' ? result : refs.get(step.key) ?? step.key });
        } catch (err) {
          const error = translateError(err instanceof Error ? err.message : String(err), lang());
          store.saveJiraStep(id, index, { error });
          log.warn('jira.step-failed', { run: id, step: index + 1, op: step.op, error });
          break;
        }
      }
      res.json(store.getAutomation(id));
    } finally {
      posting.delete(id);
    }
  });

  /**
   * The verdict and the developer the tester confirms before publishing (v1.44.0): the QA comment's
   * verdict line, the ticket's transition and assignment, the run's result and its test run follow.
   * Refused once anything was published: Jira already has the other verdict.
   */
  api.put('/automation/:id/verdict', (req, res) => {
    const id = String(req.params.id);
    const automation = store.getAutomation(id);
    if (!automation) throw new HttpError(404, 'That run no longer exists');
    if (automation.kind !== 'orchestrator') throw new HttpError(409, 'Only the verdict of an orchestrator run can be changed');
    if (automation.finishedAt === null) throw new HttpError(409, 'That run is still in progress');
    const comment = automation.details?.jiraComment;
    if (!comment) throw new HttpError(404, 'This run has no Jira comment');
    if (posting.has(id) || comment.posted || comment.steps.some((s) => s.done)) {
      throw new HttpError(409, 'The QA comment is already published: change the verdict in Jira');
    }
    const { verdict, dev, body } = verdictEditSchema.parse(req.body);
    const { settings, automations } = store.getState();
    const before = comment.steps.find((s): s is Extract<JiraStep, { op: 'assign' }> => s.op === 'assign' && s.key === comment.key);
    const oldDev = automation.approvals?.dev?.accountId ?? before?.accountId ?? '';
    const revised = reviseComment(
      { ...comment, body: body?.trim() ? body.trim() : comment.body },
      verdict, dev, readQaProfile(profileFile).tcExecutor, automations.filter((a) => a.id !== id), settings.qa.tcStatus,
    );
    // Bugs still to create that went to the developer before go to the one chosen now.
    const preparedBugs = (automation.details!.preparedBugs ?? []).map((b) =>
      dev && !b.key && (!b.assigneeAccountId || b.assigneeAccountId === oldDev) ? { ...b, assigneeAccountId: dev.accountId, assigneeName: dev.name } : b,
    );
    if (dev && automation.approvals) store.setAutomationApprovals(id, { ...automation.approvals, dev });
    const was = automation.verdict;
    const updated = store.reviseVerdict(id, verdict, { ...automation.details!, jiraComment: revised, preparedBugs }, (run) => runWithVerdict(run, was, verdict));
    log.info('report.verdict', { run: id, key: comment.key, from: was, to: verdict, dev: dev?.name });
    res.json(updated);
  });

  // ── PASSED W/F bugs the orchestrator prepared, created with the tester's Jira token ─────────────
  const downloadsDir = options.downloadsDir ?? path.join(os.homedir(), 'Downloads');
  /** A step to (re)do: never done, or failed; a Slack notice skipped for lack of a webhook is tried again. */
  const toDo = (bug: PreparedBug, step: BugStep): boolean => {
    const state = bug.steps[step];
    return !state || state.status === 'failed' || (step === 'slack' && state.status === 'skipped');
  };

  /**
   * Creates one prepared bug, or goes on with it from the step that failed: create (active sprint,
   * description "placeholder", which the project automation overwrites), the real description, the
   * Relates link to the ticket, the GIF from Downloads, a read-back and the one-line Slack notice.
   * The key is saved as soon as Jira gives it, so a bug is never created twice. A missing GIF, a
   * read-back that differs or a failed Slack post never stop or undo the bug.
   */
  const createPreparedBug = async (id: string, index: number, sprint: () => Promise<{ id: number; name: string } | null>): Promise<void> => {
    const creds = store.getJiraCredentials();
    const fetchImpl = options.fetchImpl;
    const bug = (): PreparedBug => store.getAutomation(id)!.details!.preparedBugs![index]!;
    const set = (step: BugStep, state: BugStepState): void => {
      store.savePreparedBug(id, index, (b) => ({ ...b, steps: { ...b.steps, [step]: state } }));
    };
    const why = (err: unknown): string => translateError(err instanceof Error ? err.message : String(err), lang());
    const en = lang() === 'en';
    let changed = false;
    const attempt = async (step: BugStep, action: () => Promise<string>, blocking: boolean): Promise<boolean> => {
      if (!toDo(bug(), step)) return true;
      try {
        set(step, { status: 'done', note: await action() });
        changed = true;
        return true;
      } catch (err) {
        set(step, { status: 'failed', note: why(err) });
        log.warn('bug.step-failed', { run: id, bug: index + 1, step, error: why(err) });
        return !blocking;
      }
    };
    const source = bug().sourceKey;
    if (!bug().key) {
      try {
        const found = await sprint();
        const key = await createIssue(creds, {
          project: source.replace(/-\d+$/, ''), issueType: 'Bug', summary: bug().summary, description: 'placeholder',
          assignee: bug().assigneeAccountId, fields: found ? { customfield_10020: found.id } : {},
        }, fetchImpl);
        const note = found ? `Sprint: ${found.name}` : en ? 'No active sprint on the board: add it by hand' : 'El board no tiene sprint activo: agrégalo a mano';
        store.savePreparedBug(id, index, (b) => ({ ...b, key, steps: { ...b.steps, create: { status: 'done', note } } }));
        changed = true;
        log.info('bug.created', { run: id, key, source });
      } catch (err) {
        set('create', { status: 'failed', note: why(err) });
        log.warn('bug.step-failed', { run: id, bug: index + 1, step: 'create', error: why(err) });
        return;
      }
    }
    const key = bug().key;
    if (!(await attempt('description', async () => (await setDescription(creds, key, bug().descriptionMd || bug().summary, fetchImpl), ''), true))) return;
    if (!(await attempt('link', async () => (await linkIssues(creds, 'Relates', key, source, fetchImpl), source), true))) return;
    if (toDo(bug(), 'gif')) {
      const name = bug().gifFile;
      const file = name ? path.join(downloadsDir, name) : '';
      if (!name) set('gif', { status: 'skipped', note: en ? 'No GIF was prepared' : 'No se preparó ningún GIF' });
      else if (!existsSync(file)) set('gif', { status: 'failed', note: en ? `GIF not found in Downloads (${name}): attach it by hand` : `No está el GIF en Descargas (${name}): adjúntalo a mano` });
      else {
        await attempt('gif', async () => {
          if (statSync(file).size > MAX_GIF_BYTES) throw new HttpError(413, 'The GIF is larger than 25 MB: attach it by hand');
          if ((await attachmentNames(creds, key, fetchImpl)).includes(name)) return name;
          const data = readFileSync(file);
          await attachFile(creds, key, name, new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer), 'image/gif', fetchImpl);
          return name;
        }, false);
      }
    }
    if (changed || toDo(bug(), 'check')) {
      try {
        const back = await readBackIssue(creds, key, fetchImpl);
        const b = bug();
        const problems = [
          b.assigneeAccountId && back.assignee !== b.assigneeAccountId ? (en ? 'assignee differs' : 'otro asignado') : '',
          back.linked.includes(source) ? '' : en ? `not linked to ${source}` : `sin enlace a ${source}`,
          b.steps.gif?.status === 'done' && !back.attachments.includes(b.gifFile) ? (en ? 'GIF not attached' : 'sin el GIF') : '',
          b.steps.create?.note.startsWith('Sprint:') && !back.sprint ? (en ? 'not in the sprint' : 'fuera del sprint') : '',
        ].filter(Boolean);
        set('check', problems.length ? { status: 'failed', note: problems.join(', ') } : { status: 'done', note: '' });
      } catch (err) {
        set('check', { status: 'failed', note: why(err) });
      }
    }
    if (toDo(bug(), 'slack')) {
      const webhook = store.getSlackWebhook();
      if (!webhook) set('slack', { status: 'skipped', note: en ? 'No Slack webhook in Types & settings' : 'No hay webhook de Slack en Tipos y ajustes' });
      else {
        await attempt('slack', async () => {
          const b = bug();
          await postSlack(webhook, bugSlackLine(creds.site, key, b.summary, b.assigneeName || b.assigneeAccountId, source), fetchImpl);
          return '';
        }, false);
      }
    }
  };

  /** Creates the prepared bugs the tester picked, with their edits, one after another; again, it goes on where each one stopped. */
  api.post('/automation/:id/prepared-bugs', async (req, res) => {
    const id = String(req.params.id);
    const automation = store.getAutomation(id);
    if (!automation) throw new HttpError(404, 'That run no longer exists');
    if (automation.finishedAt === null) throw new HttpError(409, 'That run is still in progress');
    if (automation.dryRun) throw new HttpError(409, 'A run in test mode creates nothing in Jira');
    const { bugs } = bugsCreateSchema.parse(req.body);
    const prepared = automation.details?.preparedBugs ?? [];
    if (bugs.some((b) => !prepared[b.index])) throw new HttpError(400, 'That bug is not in the report');
    const creds = store.getJiraCredentials();
    if (!creds.site || !creds.email || !creds.token) throw new HttpError(400, 'Connect Jira (site, email and API token) in Types & settings first');
    const guard = `bugs:${id}`;
    if (posting.has(guard)) throw new HttpError(409, 'Those bugs are being created already');
    posting.add(guard);
    try {
      // The tester's edits count only for a bug Jira does not have yet.
      for (const edit of bugs) {
        store.savePreparedBug(id, edit.index, (b) => (b.key ? b : { ...b, summary: edit.summary, assigneeAccountId: edit.assignee.accountId, assigneeName: edit.assignee.name }));
      }
      let sprint: Promise<{ id: number; name: string } | null> | null = null;
      const findSprint = (): Promise<{ id: number; name: string } | null> =>
        (sprint ??= activeSprint(creds, options.fetchImpl).catch((err: unknown) => {
          log.warn('bug.sprint-failed', { error: err instanceof Error ? err.message : String(err) });
          return null;
        }));
      for (const { index } of bugs) await createPreparedBug(id, index, findSprint);
      res.json(store.getAutomation(id));
    } finally {
      posting.delete(guard);
    }
  });

  // ── Slack: the Incoming Webhook for bug notices (a secret, like the Jira token) ────────────────
  api.put('/slack', (req, res) => {
    const { webhook } = slackConfigSchema.parse(req.body);
    const slack = store.saveSlackWebhook(webhook);
    log.info(webhook ? 'slack.saved' : 'slack.removed');
    res.json(slack);
  });

  api.post('/slack/test', async (_req, res) => {
    const text = lang() === 'en'
      ? 'QA Dashboard: bug notices will arrive here, one line per bug you create from a report.'
      : 'QA Dashboard: aquí llegarán los avisos de bugs, una línea por cada bug que crees desde un reporte.';
    await postSlack(store.getSlackWebhook(), text, options.fetchImpl);
    res.json({ ok: true });
  });

  /** QA assistant: answers about the app's data and proposes actions the user confirms. */
  const askAssistant = options.assistant ?? runAssistant;
  const chatSchema = z.object({
    messages: z
      .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(8000) }))
      .min(1)
      .max(40)
      .refine((m) => m.at(-1)?.role === 'user', 'The last message must be from the user'),
  });
  api.post('/assistant', async (req, res) => {
    const { messages } = chatSchema.parse(req.body);
    const state = store.getState();
    const context = assistantContext(state);
    const raw = await askAssistant({
      system: assistantSystem(state.settings.language),
      prompt: assistantPrompt(context, messages),
      schema: ASSISTANT_SCHEMA,
      context,
      messages,
      lang: state.settings.language,
    });
    const reply = parseAssistantReply(raw, store.getState());
    if (!reply.reply && reply.actions.length === 0) throw new HttpError(502, 'The assistant could not answer: empty answer');
    res.json(reply);
  });

  /** Dismisses the Jira comment (e.g. another one was posted by hand) or restores it with `{dismissed: false}`. */
  api.post('/automation/:id/jira-comment/dismiss', (req, res) => {
    const id = String(req.params.id);
    const comment = store.getAutomation(id)?.details?.jiraComment;
    if (!comment) throw new HttpError(404, 'This run has no Jira comment');
    if (comment.posted) throw new HttpError(409, 'That comment is already posted on Jira');
    const { dismissed = true } = (req.body ?? {}) as { dismissed?: unknown };
    res.json(store.setJiraCommentDismissed(id, dismissed !== false));
  });

  /** Edits the bugs of a finished report (key, link, title, severity, module), add or remove some. */
  api.put('/automation/:id/bugs', (req, res) => {
    const id = String(req.params.id);
    const automation = store.getAutomation(id);
    if (!automation) throw new HttpError(404, 'That run no longer exists');
    if (automation.finishedAt === null) throw new HttpError(409, 'That run is still in progress');
    const { lang: shownIn, bugs } = reportBugsEditSchema.parse(req.body);
    res.json(store.updateReportBugs(id, shownIn, bugs));
  });

  /** Stops a running run; it is closed as BLOCKED. */
  api.post('/automation/:id/stop', (req, res) => {
    const id = String(req.params.id);
    const automation = store.getAutomation(id);
    if (!automation) throw new HttpError(404, 'That run no longer exists');
    if (automation.finishedAt !== null) throw new HttpError(409, 'That run already has a result');
    stopProcess(id);
    log.info('claude.stop', { id, target: automation.target });
    closeUnreported(id, lang() === 'en' ? 'Stopped from QA Dashboard.' : 'Detenida desde QA Dashboard.');
    res.json(store.getAutomation(id));
  });

  api.delete('/automation/:id', (req, res) => {
    const id = String(req.params.id);
    const automation = store.getAutomation(id);
    if (automation?.finishedAt === null) stopProcess(id);
    if (!store.deleteAutomation(id)) throw new HttpError(404, 'That run no longer exists');
    log.info('claude.delete', { id, target: automation?.target, running: automation?.finishedAt === null || undefined });
    pump();
    res.status(204).end();
  });

  api.use((_req, _res, next) => {
    next(new HttpError(404, 'Not found'));
  });

  app.use('/api', api);
  if (options.clientDir) app.use(express.static(options.clientDir));
  app.use(errorHandler(lang, log));
  return app;
}
