import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_JQL, defaultSettings, guessLang, localizeTypes } from '../shared/defaults.js';
import { type SavedQaConfig, withCurrentQa, withRenamedStatus } from '../shared/orchestrator.js';
import { automationTitle, runText, titleSubject } from './automation.js';
import { AppLog, appLog } from './log.js';
import { savedWarning } from './schemas.js';
import { parseJiraBoardUrl } from '../shared/jiraBoard.js';
import {
  LANGUAGES, type AppState, type Automation, type AutomationDetails, type PreparedBug, type Verdict, type Backup, type BackupInfo, type JiraConnection, type JiraState, type JiraStep, type JiraTicket, type Lang,
  type QueueBatchDone, type QueueItem, type QueueState, type ReportBug, type ReportBugEdit, type ReportTranslation, type Settings, type TestRun, type TestRunInput,
  type CallMissing, type CallSiteCheck, type PerfCheck, type PerfSite, type Scenario, type ScenarioInput, type ScenarioText, type ScenariosState,
} from '../shared/types.js';
import { MAX_SCENARIO_REVIEWS, sameScenarioText, scenarioText, withScenarioText } from '../shared/scenarios.js';
import { type AnswersData, keepScenarios } from './answers.js';

export interface JiraCredentials {
  site: string;
  email: string;
  board: string;
  jql: string;
  token: string;
}

/** What the last check of each site's app found of the scenarios' calls (v1.46.0). */
export interface CallsData {
  /** Each site's last check; `scenarios` is what was checked (the calls of every scenario), to check again when it changes. */
  sites: Partial<Record<PerfSite, CallSiteCheck & { scenarios: string }>>;
  missing: Partial<Record<PerfSite, CallMissing[]>>;
  /** The calls a QA kept, by `callKey`: hidden while missing from the same sites. */
  kept: string[];
}

interface StoreData {
  version: 1;
  settings: Settings;
  runs: TestRun[];
  jira: JiraCredentials;
  jiraCache: { tickets: JiraTicket[]; fetchedAt: number | null; ok: boolean | null; error: string | null };
  automations: Automation[];
  /**
   * SHA-256 of each run's report key: only the Claude process that was given the key can report
   * its result. Kept on the server only (never in the state the UI receives).
   */
  reportKeys: Record<string, string>;
  /** Runs waiting for their site's lane (kept across restarts). */
  queue: QueueState;
  /**
   * The team folder this app shares in. Not part of the settings: a backup imported from someone
   * else must not bring their team identity.
   */
  team: { folder: string; name: string; memberId: string };
  /** One-time changes already made to this file, so a value the QA sets afterwards is kept. */
  renames?: string[];
  /** Critical scenarios of the app under test (v1.30.0). */
  scenarios: ScenariosState;
  /** The last 1-user check of each scenario's performance script, by scenario id (v1.35.0). */
  perfChecks: Record<string, PerfCheck>;
  /** What the last check of each site's app found of the scenarios' calls (v1.46.0). */
  calls: CallsData;
  /** The shape the QA accepted for each answer of the scenarios' calls, and the ones that differ (v1.47.0). */
  answers: AnswersData;
  /**
   * Slack Incoming Webhook for the one-line bug notices (v1.44.0). A secret like the Jira token: kept
   * here, not in the settings, so it never reaches the UI, an export or the team folder.
   */
  slack: { webhook: string };
}

/** v1.28.1: "On QA" in the saved JQL becomes "On Develop" (v1.28.0 renamed it only in the sites). */
const JQL_STATUS_RENAME = 'jql-on-develop';

/** How many dropped runs are remembered to show why. */
const MAX_SKIPPED = 20;

/** Automatic backups kept: one per day for two weeks, plus the last copies taken before an import, a restore or by hand. */
const KEEP_DAILY = 14;
const KEEP_OTHER = 10;
/** Copies taken for a reason (not the daily one). */
type BackupReason = Exclude<BackupInfo['reason'], 'daily'>;
/** `qa-tests-2026-11-24.json` (daily) or `qa-tests-2026-11-24-153012-before-import.json`. */
export const BACKUP_NAME = /^qa-tests-(\d{4}-\d{2}-\d{2})(?:-(\d{6})-(before-import|before-restore|manual))?\.json$/;

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const emptyData = (): StoreData => ({
  version: 1,
  settings: defaultSettings(),
  runs: [],
  jira: { site: '', email: '', board: '', jql: DEFAULT_JQL, token: '' },
  jiraCache: { tickets: [], fetchedAt: null, ok: null, error: null },
  automations: [],
  reportKeys: {},
  queue: { items: [], paused: {}, skipped: [], finished: [] },
  team: { folder: '', name: '', memberId: randomUUID() },
  scenarios: { items: [], modules: [], reviews: [] },
  perfChecks: {},
  calls: { sites: {}, missing: {}, kept: [] },
  answers: { accepted: [], changed: [] },
  slack: { webhook: '' },
});

/** Same module and title (ignoring case and spaces): the same scenario, for an import that merges. */
const scenarioKey = (s: Pick<ScenarioInput, 'module' | 'title'>): string => `${s.module.trim().toLowerCase()}\u0000${s.title.trim().toLowerCase()}`;

/** A new scenario, written in the language it says or else the app's. */
const newScenario = ({ lang, ...input }: ScenarioInput, appLang: Lang, now: number): Scenario => ({
  ...input, id: randomUUID(), createdAt: now, updatedAt: now, lang: lang ?? appLang, translations: {},
});

/**
 * A scenario after an edit. Its translations stay while its texts do not change, so changing the
 * coverage or the script does not translate it again.
 */
function revisedScenario(current: Scenario, { lang, ...input }: ScenarioInput, appLang: Lang, now: number): Scenario {
  const writtenIn = lang ?? appLang;
  const text = scenarioText(input);
  const base = { id: current.id, createdAt: current.createdAt, updatedAt: now };
  if (writtenIn === current.lang) {
    return { ...input, ...base, lang: current.lang, translations: sameScenarioText(text, scenarioText(current)) ? current.translations : {} };
  }
  // Edited while shown in its translation, texts untouched (coverage, script…): its original texts stay.
  if (sameScenarioText(text, current.translations[writtenIn])) {
    return { ...withScenarioText(input, scenarioText(current), current.lang), ...base, lang: current.lang, translations: current.translations };
  }
  // Rewritten in the other language: that is its original now, and the old translation no longer fits.
  return { ...input, ...base, lang: writtenIn, translations: {} };
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** A run as saved before v1.17.0, which did not say whether it was a rehearsal. */
type SavedRun = Omit<TestRun, 'testMode'> & { testMode?: boolean };
/** A backup to import: its runs may come from before v1.17.0. */
/** A backup as imported: runs and QA config may come from an earlier version. */
export type BackupInput = Omit<Backup, 'runs' | 'qa'> & { runs: SavedRun[]; qa: SavedQaConfig };

/** Runs from before v1.17.0 get `testMode`: the record of a run in test mode is a rehearsal; a mark already there is kept. */
function withTestMode(runs: readonly SavedRun[], automations: readonly Pick<Automation, 'dryRun' | 'runId'>[]): TestRun[] {
  const rehearsals = new Set(automations.filter((a) => a.dryRun && a.runId).map((a) => a.runId));
  return runs.map((r) => ({ ...r, testMode: r.testMode ?? rehearsals.has(r.id) }));
}

/**
 * Persistence in a single JSON file. The data volume (a few test runs per day)
 * does not justify a database: everything is kept in memory and every change is
 * written atomically (temporary file + rename).
 */
export class Store {
  private data: StoreData;
  readonly backupsDir: string;

  constructor(
    readonly file: string,
    readonly log: AppLog = appLog(path.dirname(file)),
  ) {
    this.backupsDir = path.join(path.dirname(file), 'backups');
    this.data = this.load();
    this.renameStatusInJql();
    this.log.hide(this.data.jira.token);
    this.log.hide(this.data.slack.webhook);
    this.reclassifyCaveats();
    // Data from earlier versions may have app texts in the other language.
    this.localizeAll();
  }

  /**
   * Before v1.24.1 the dashboard had no GO W/C, so a smoke or regression GO WITH CAVEATS was saved as
   * GO; its summary says so. Its test run's title and notes follow, unless the user edited them.
   */
  private reclassifyCaveats(): void {
    for (const a of this.data.automations) {
      if (a.verdict !== 'GO' || !/GO WITH CAVEATS|GO CON (ADVERTENCIAS|SALVEDADES|AVISOS)/i.test(a.summary.slice(0, 300))) continue;
      a.verdict = 'GO W/C';
      const run = this.data.runs.find((r) => r.id === a.runId);
      if (!run) continue;
      if (run.title.endsWith(' · GO')) run.title = `${run.title} W/C`;
      run.notes = run.notes.replace(/^(Veredicto|Verdict) GO\./, '$1 GO W/C.');
    }
  }

  /** Jira renamed "On QA" to "On Develop": a JQL that still names it fails, so it is renamed there once. */
  private renameStatusInJql(): void {
    const done = this.data.renames ?? [];
    if (done.includes(JQL_STATUS_RENAME)) return;
    const jql = withRenamedStatus(this.data.jira.jql);
    this.data.renames = [...done, JQL_STATUS_RENAME];
    if (jql === this.data.jira.jql) return;
    this.data.jira = { ...this.data.jira, jql };
    this.persist();
  }

  /** Default types and app-generated titles and notes in the current language (leaves user edits alone). */
  private localizeAll(): void {
    this.data.settings = { ...this.data.settings, types: localizeTypes(this.data.settings.types, this.data.settings.language) };
    for (const automation of this.data.automations) this.localizeAutomation(automation);
  }

  private load(): StoreData {
    if (!existsSync(this.file)) return emptyData();
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<StoreData>;
    const base = emptyData();
    // Files from earlier versions have no `board`.
    return {
      ...base,
      ...saved,
      // Settings from before v1.9.0 have no language; before v1.17.2 the orchestrator skill had no prefix; before v1.28.0, no [TC] status.
      settings: withCurrentQa({ ...base.settings, ...saved.settings }),
      jira: { ...base.jira, ...saved.jira },
      // Files from before v1.30.0 have no scenarios; scenarios from before v1.32.0 have no language or translations.
      scenarios: {
        ...base.scenarios,
        ...saved.scenarios,
        items: (saved.scenarios?.items ?? []).map((s) => ({
          ...s,
          lang: s.lang ?? guessLang([s.title, s.goal, s.preconditions, ...s.steps].join(' ')),
          translations: s.translations ?? {},
        })),
      },
      // Tickets cached before v1.15.0 have no priority or creation date.
      jiraCache: {
        ...base.jiraCache,
        ...saved.jiraCache,
        tickets: (saved.jiraCache?.tickets ?? []).map((t) => ({ ...t, priority: t.priority ?? '', created: t.created ?? null, epic: t.epic ?? '', blockedBy: t.blockedBy ?? [] })),
      },
      // Runs from v1.7.0 had no title.
      automations: (saved.automations ?? []).map((a) => ({
        ...a,
        title: a.title ?? '',
        details: a.details
          ? {
              ...a.details,
              // Before v1.25.0 a module had no warning flag: the smoke skill wrote WARN in its notes.
              modules: a.details.modules.map((m) => ({ ...m, warning: savedWarning(m) })),
              // Before v1.24.0 a comment had no steps after it.
              jiraComment: a.details.jiraComment
                ? { ...a.details.jiraComment, dismissed: a.details.jiraComment.dismissed ?? false, steps: a.details.jiraComment.steps ?? [], skippedSteps: a.details.jiraComment.skippedSteps ?? [] }
                : null,
              // Before v1.44.0 there were no prepared bugs.
              preparedBugs: a.details.preparedBugs ?? [],
            }
          : null,
        pid: a.pid ?? null,
        logFile: a.logFile ?? '',
        // Before v1.9.2 the language Claude wrote in was not saved.
        // The app generated the title in the language the run was launched with: it is the best hint.
        lang: a.lang ?? guessLang([a.title, a.summary, a.details?.notes, ...(a.details?.modules ?? []).map((m) => m.name)].join(' ')),
        // A translation's modules take the warning of the original module in the same place.
        translations: Object.fromEntries(
          Object.entries(a.translations ?? {}).map(([lang, t]) => [
            lang,
            t?.details
              ? { ...t, details: { ...t.details, modules: t.details.modules.map((m, i) => ({ ...m, warning: m.warning ?? (a.details?.modules[i] ? savedWarning(a.details.modules[i]!) : savedWarning(m)) })) } }
              : t,
          ]),
        ),
        dryRun: a.dryRun ?? false,
        // Before v1.18.0 there was no full coverage.
        fullCoverage: a.fullCoverage ?? false,
        // Before v1.15.0 the lane was not saved (laneOf works it out).
        site: a.site ?? '',
        ticketType: a.ticketType ?? '',
        queued: a.queued ?? null,
        // Before v1.44.0 the tester gave no approvals in the dashboard.
        approvals: a.approvals ?? null,
      })),
      runs: withTestMode(saved.runs ?? [], saved.automations ?? []),
      slack: { ...base.slack, ...saved.slack },
      // Before v1.46.0 the scenarios' calls were not checked against the sites' apps.
      calls: { ...base.calls, ...saved.calls },
      // Before v1.47.0 the checks did not look at the answers.
      answers: { ...base.answers, ...saved.answers },
      // Before v1.22.0 there was no team folder; the app's team id is made once and kept.
      team: { ...base.team, ...saved.team },
      // Before v1.14.0 runs had no report key.
      reportKeys: saved.reportKeys ?? {},
      // v1.15.1 added batches and retries to queued runs.
      queue: {
        ...base.queue,
        ...saved.queue,
        items: (saved.queue?.items ?? []).map((q) => ({ ...q, batch: q.batch ?? q.id, retries: q.retries ?? 0, fullCoverage: q.fullCoverage ?? false, approvals: q.approvals ?? null })),
        finished: saved.queue?.finished ?? [],
      },
    };
    } catch (cause) {
      // An unreadable file is not overwritten: it could contain recoverable data.
      throw new Error(`Could not read ${this.file}. Fix it or move it to start from scratch.`, { cause });
    }
  }

  /** Goes up with every saved change: the team file is written again only when it moved. */
  revision = 0;

  private persist(): void {
    this.revision++;
    mkdirSync(path.dirname(this.file), { recursive: true });
    // The first change of each day keeps a copy of the file as it was before it.
    this.dailyBackup();
    const tmp = `${this.file}.tmp`;
    // 0600: the file contains the Jira API token.
    const fd = openSync(tmp, 'w', 0o600);
    try {
      writeSync(fd, JSON.stringify(this.data, null, 2));
      // On disk before the rename: a power cut cannot leave an empty file in place of the data.
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.file);
  }

  // ── Automatic backups (`backups/` next to the data file) ───────────────────────────────────────────
  private dailyBackup(now = new Date()): void {
    const name = `qa-tests-${localDay(now)}.json`;
    if (!existsSync(this.file) || existsSync(path.join(this.backupsDir, name))) return;
    this.copyTo(name, 'daily');
  }

  /** Copies the data file as it is now (before an import or a restore, or by hand). */
  backupNow(reason: BackupReason, now = new Date()): string | null {
    if (!existsSync(this.file)) return null;
    const nameAt = (d: Date) => `qa-tests-${localDay(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${reason}.json`;
    // Two in the same second (a double click) do not overwrite each other: the second one takes the next second.
    let at = now;
    while (existsSync(path.join(this.backupsDir, nameAt(at)))) at = new Date(at.getTime() + 1000);
    const name = nameAt(at);
    return this.copyTo(name, reason) ? name : null;
  }

  private copyTo(name: string, reason: 'daily' | BackupReason): boolean {
    try {
      mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
      const target = path.join(this.backupsDir, name);
      copyFileSync(this.file, target);
      // The copy holds the Jira token, like the data file.
      chmodSync(target, 0o600);
      this.log.info('backup.created', { file: name, reason });
      this.pruneBackups();
      return true;
    } catch (err) {
      // A failed copy must not stop the change being saved.
      this.log.error('backup.failed', err, { file: name });
      return false;
    }
  }

  private pruneBackups(): void {
    const names = readdirSync(this.backupsDir).filter((n) => BACKUP_NAME.test(n)).sort().reverse();
    const daily = names.filter((n) => !BACKUP_NAME.exec(n)![3]);
    const other = names.filter((n) => BACKUP_NAME.exec(n)![3]);
    for (const old of [...daily.slice(KEEP_DAILY), ...other.slice(KEEP_OTHER)]) {
      try {
        unlinkSync(path.join(this.backupsDir, old));
      } catch {
        // Already gone.
      }
    }
  }

  /** The automatic backups, newest first, with how many runs and QA reports each one has. */
  listBackups(): BackupInfo[] {
    if (!existsSync(this.backupsDir)) return [];
    return readdirSync(this.backupsDir)
      .filter((n) => BACKUP_NAME.test(n))
      .map((name): BackupInfo => {
        const file = path.join(this.backupsDir, name);
        const [, , , why] = BACKUP_NAME.exec(name)!;
        const { size, mtimeMs } = statSync(file);
        let runs = 0;
        let reports = 0;
        try {
          const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoreData>;
          runs = saved.runs?.length ?? 0;
          reports = saved.automations?.length ?? 0;
        } catch {
          // An unreadable copy is still listed (with zero counts): restoring it will say why it cannot.
        }
        return { name, at: Math.round(mtimeMs), reason: (why as BackupReason | undefined) ?? 'daily', size, runs, reports };
      })
      .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name));
  }

  /** The saved data of a backup (settings, runs and reports), to restore it; null if it does not exist. */
  readBackup(name: string): Pick<StoreData, 'settings' | 'runs' | 'automations'> | null {
    if (!BACKUP_NAME.test(name)) return null;
    const file = path.join(this.backupsDir, name);
    if (!existsSync(file)) return null;
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoreData>;
    return { settings: { ...defaultSettings(), ...saved.settings }, runs: saved.runs ?? [], automations: saved.automations ?? [] };
  }

  getState(): AppState {
    return {
      settings: this.data.settings, runs: this.data.runs, jira: this.getJiraState(), automations: this.data.automations, queue: this.data.queue,
      translating: 0, demo: false, setup: null, update: null,
      team: { folder: this.data.team.folder, name: this.data.team.name, ownFile: '', writtenAt: null, readAt: null, error: null, claims: [] },
      scenarios: this.data.scenarios,
      perf: { running: null, waiting: [], round: null, problems: {}, checks: this.data.perfChecks },
      slack: this.getSlackState(),
    };
  }

  /** Whether a Slack webhook is saved, and its last characters: never the URL. */
  getSlackState(): AppState['slack'] {
    const { webhook } = this.data.slack;
    return { configured: webhook !== '', hint: webhook ? `…${webhook.slice(-4)}` : '' };
  }

  getSlackWebhook(): string {
    return this.data.slack.webhook;
  }

  /** Saves the Slack webhook, or removes it with an empty one. */
  saveSlackWebhook(webhook: string): AppState['slack'] {
    this.data.slack = { webhook };
    this.log.hide(webhook);
    this.persist();
    return this.getSlackState();
  }

  createScenario(input: ScenarioInput): Scenario {
    const scenario = newScenario(input, this.data.settings.language, Date.now());
    this.data.scenarios = { ...this.data.scenarios, items: [...this.data.scenarios.items, scenario] };
    this.persist();
    return scenario;
  }

  updateScenario(id: string, input: ScenarioInput): Scenario | null {
    const current = this.data.scenarios.items.find((s) => s.id === id);
    if (!current) return null;
    const scenario = revisedScenario(current, input, this.data.settings.language, Date.now());
    this.data.scenarios = { ...this.data.scenarios, items: this.data.scenarios.items.map((s) => (s.id === id ? scenario : s)) };
    this.persist();
    return scenario;
  }

  /**
   * Saves a scenario's translation, unless the scenario changed (or was deleted) while Claude
   * translated it: then the translation is of texts it no longer has.
   */
  saveScenarioTranslation(id: string, lang: Lang, text: ScenarioText, updatedAt: number): Scenario | null {
    const current = this.data.scenarios.items.find((s) => s.id === id);
    if (!current || current.updatedAt !== updatedAt || current.lang === lang) return null;
    const scenario: Scenario = { ...current, translations: { ...current.translations, [lang]: text } };
    this.data.scenarios = { ...this.data.scenarios, items: this.data.scenarios.items.map((s) => (s.id === id ? scenario : s)) };
    this.persist();
    return scenario;
  }

  deleteScenario(id: string): boolean {
    const items = this.data.scenarios.items.filter((s) => s.id !== id);
    if (items.length === this.data.scenarios.items.length) return false;
    this.data.scenarios = { ...this.data.scenarios, items };
    this.persist();
    return true;
  }

  /** Keeps the last 1-user check of a scenario, and drops those of scenarios that no longer exist. */
  savePerfCheck(id: string, check: PerfCheck): void {
    const ids = new Set(this.data.scenarios.items.map((s) => s.id));
    this.data.perfChecks = Object.fromEntries(Object.entries({ ...this.data.perfChecks, [id]: check }).filter(([key]) => ids.has(key)));
    this.persist();
  }

  getCalls(): CallsData {
    return this.data.calls;
  }

  /**
   * Saves what a check of one site's app found. Without `missing` (the site could not be read, or it still runs the
   * version checked last time) the last list stays. A call kept stays kept while it is missing from the same sites.
   */
  saveCallSite(site: PerfSite, check: CallsData['sites'][PerfSite], missing?: CallMissing[]): void {
    const calls = { ...this.data.calls, sites: { ...this.data.calls.sites, [site]: check } };
    if (missing) calls.missing = { ...calls.missing, [site]: missing };
    this.data.calls = calls;
    this.persist();
  }

  getAnswers(): AnswersData {
    return this.data.answers;
  }

  /** Saves the answers' shapes, without those of scenarios that no longer exist. */
  saveAnswers(answers: AnswersData): void {
    this.data.answers = keepScenarios(answers, new Set(this.data.scenarios.items.map((s) => s.id)));
    this.persist();
  }

  /** Keeps (hides) a call no longer in the app, until the sites missing it change; `null` shows every kept one again. */
  keepCall(key: string | null): void {
    this.data.calls = { ...this.data.calls, kept: key === null ? [] : [...new Set([...this.data.calls.kept, key])] };
    this.persist();
  }

  /** The modules the scenarios must cover (the coverage map), without blanks or repeats. */
  saveScenarioModules(modules: string[]): ScenariosState {
    const seen = new Set<string>();
    const clean = modules.map((m) => m.trim()).filter((m) => m && !seen.has(m.toLowerCase()) && seen.add(m.toLowerCase()));
    this.data.scenarios = { ...this.data.scenarios, modules: clean };
    this.persist();
    return this.data.scenarios;
  }

  /** Records a review of the scenarios against the app, newest first. */
  reviewScenarios(notes: string, at = Date.now()): ScenariosState {
    const review = { at, by: this.data.team.name, notes };
    this.data.scenarios = { ...this.data.scenarios, reviews: [review, ...this.data.scenarios.reviews].slice(0, MAX_SCENARIO_REVIEWS) };
    this.persist();
    return this.data.scenarios;
  }

  /**
   * Imports a catalog (from a teammate's export). Merge updates the scenarios with the same module
   * and title and adds the rest; replace drops the current ones. Modules are added to the list.
   */
  importScenarios(items: ScenarioInput[], modules: string[], mode: 'merge' | 'replace'): { added: number; updated: number; state: ScenariosState } {
    const now = Date.now();
    const current = mode === 'replace' ? [] : this.data.scenarios.items;
    const byKey = new Map(current.map((s) => [scenarioKey(s), s]));
    let added = 0;
    let updated = 0;
    const next = [...current];
    for (const input of items) {
      const existing = byKey.get(scenarioKey(input));
      if (existing) {
        const scenario = revisedScenario(existing, input, this.data.settings.language, now);
        next[next.indexOf(existing)] = scenario;
        byKey.set(scenarioKey(input), scenario);
        updated++;
      } else {
        const scenario = newScenario(input, this.data.settings.language, now);
        next.push(scenario);
        byKey.set(scenarioKey(input), scenario);
        added++;
      }
    }
    const allModules = mode === 'replace' ? modules : [...this.data.scenarios.modules, ...modules];
    this.data.scenarios = { ...this.data.scenarios, items: next };
    this.saveScenarioModules(allModules);
    return { added, updated, state: this.data.scenarios };
  }

  getTeamConfig(): StoreData['team'] {
    return this.data.team;
  }

  /** Joins a team folder (or leaves it, with an empty folder); the app's team id never changes. */
  saveTeamConfig(config: { folder: string; name: string }): StoreData['team'] {
    this.data.team = { ...this.data.team, ...config };
    this.persist();
    return this.data.team;
  }

  getJiraState(): JiraState {
    const { site, email, board, jql, token } = this.data.jira;
    const { tickets, fetchedAt, ok, error } = this.data.jiraCache;
    const configured = site !== '' && email !== '' && token !== '';
    const connection: JiraConnection = !configured ? 'none' : ok === null ? 'pending' : ok ? 'connected' : 'error';
    return { site, email, board, jql, hasToken: token !== '', tickets, fetchedAt, connection, error: connection === 'error' ? error : null };
  }

  getJiraCredentials(): JiraCredentials {
    return this.data.jira;
  }

  /**
   * Records a just-launched smoke, regression or orchestrator run (every report is kept).
   * Also creates its "In progress" test run, so the run shows up in Runs as soon as it is launched.
   */
  startAutomation(
    input: Pick<Automation, 'kind' | 'target' | 'env' | 'title' | 'site'> & { dryRun?: boolean; fullCoverage?: boolean; ticketType?: string; queued?: Automation['queued']; approvals?: Automation['approvals'] },
    runFor: (a: Automation) => TestRunInput,
  ): Automation {
    const automation: Automation = {
      ...input, dryRun: input.dryRun ?? false, fullCoverage: input.fullCoverage ?? false, ticketType: input.ticketType ?? '', queued: input.queued ?? null, approvals: input.approvals ?? null, id: randomUUID(), startedAt: Date.now(), finishedAt: null, verdict: null, summary: '', link: '', details: null, runId: null, pid: null, logFile: '',
      lang: this.data.settings.language, translations: {},
    };
    const run: TestRun = { ...runFor(automation), id: randomUUID(), createdAt: automation.startedAt };
    this.data.runs.push(run);
    automation.runId = run.id;
    this.data.automations = [automation, ...this.data.automations];
    this.persist();
    return automation;
  }

  /** Creates the run's report key: returned once (for Claude's prompt) and stored only as a hash. */
  newReportKey(id: string): string {
    const key = randomBytes(24).toString('hex');
    this.data.reportKeys[id] = sha256(key);
    this.persist();
    return key;
  }

  /** Whether a result may be reported with this key. Runs launched before v1.14.0 have none and accept any. */
  acceptsReportKey(id: string, key: string): boolean {
    const expected = this.data.reportKeys[id];
    if (expected === undefined) return true;
    const given = Buffer.from(sha256(key), 'hex');
    return timingSafeEqual(given, Buffer.from(expected, 'hex'));
  }

  /** Saves the process and log of a just-launched run. */
  setAutomationProcess(id: string, pid: number | null, logFile: string): void {
    const automation = this.getAutomation(id);
    if (!automation) return;
    Object.assign(automation, { pid, logFile });
    this.persist();
  }

  /** The approvals of a run with the developer the app resolved at launch. */
  setAutomationApprovals(id: string, approvals: Automation['approvals']): void {
    const automation = this.getAutomation(id);
    if (!automation) return;
    automation.approvals = approvals;
    this.persist();
  }

  getAutomation(id: string): Automation | null {
    return this.data.automations.find((a) => a.id === id) ?? null;
  }

  /** Closes the run with Claude's verdict and the test run that reflects it on the dashboard. */
  finishAutomation(id: string, result: Pick<Automation, 'verdict' | 'summary' | 'link' | 'details'>, runInput: TestRunInput): Automation | null {
    const automation = this.getAutomation(id);
    if (!automation) return null;
    // Updates the "In progress" test run; if the user deleted it, it is created again.
    const existing = this.data.runs.find((r) => r.id === automation.runId);
    if (existing) Object.assign(existing, runInput);
    else {
      const run: TestRun = { ...runInput, id: randomUUID(), createdAt: Date.now() };
      this.data.runs.push(run);
      automation.runId = run.id;
    }
    Object.assign(automation, result, { finishedAt: Date.now(), pid: null });
    // A finished run takes no more reports: its key is no longer needed.
    delete this.data.reportKeys[id];
    this.persist();
    return automation;
  }

  /** Discards the run; if it has not finished, also its "In progress" test run. */
  deleteAutomation(id: string): boolean {
    const automation = this.getAutomation(id);
    if (automation && automation.finishedAt === null) this.data.runs = this.data.runs.filter((r) => r.id !== automation.runId);
    const before = this.data.automations.length;
    this.data.automations = this.data.automations.filter((a) => a.id !== id);
    if (this.data.automations.length === before) return false;
    delete this.data.reportKeys[id];
    this.persist();
    return true;
  }

  createRun(input: TestRunInput): TestRun {
    const run: TestRun = { ...input, id: randomUUID(), createdAt: Date.now() };
    this.data.runs.push(run);
    this.persist();
    return run;
  }

  updateRun(id: string, input: TestRunInput): TestRun | null {
    const index = this.data.runs.findIndex((r) => r.id === id);
    const current = this.data.runs[index];
    if (!current) return null;
    const run: TestRun = { ...input, id, createdAt: current.createdAt };
    this.data.runs[index] = run;
    this.persist();
    return run;
  }

  deleteRun(id: string): boolean {
    const before = this.data.runs.length;
    this.data.runs = this.data.runs.filter((r) => r.id !== id);
    if (this.data.runs.length === before) return false;
    this.persist();
    return true;
  }

  /** Saves the settings; if the language changes, also translates what the app wrote (default types, titles and notes). */
  saveSettings(settings: Settings): Settings {
    const changed = settings.language !== this.data.settings.language;
    this.data.settings = settings;
    if (changed) this.localizeAll();
    this.persist();
    return this.data.settings;
  }

  /** A run's summary in a language: the original or its translation, if there is one. */
  private summaryIn(automation: Automation, lang: Lang): string {
    return automation.lang === lang ? automation.summary : automation.translations[lang]?.summary ?? automation.summary;
  }

  /**
   * Puts the run's title, and its test run's title and notes, in the app language.
   * Only changes the test run if it still has the app-generated text (in any language): user edits are kept.
   */
  private localizeAutomation(automation: Automation): void {
    const lang = this.data.settings.language;
    if (!automation.title) return;
    const subject = titleSubject(automation.title);
    const titleIn = (l: Lang): string => automationTitle(automation.kind, automation.target, l, subject, automation.dryRun);
    const finished = automation.finishedAt !== null;
    const run = this.data.runs.find((r) => r.id === automation.runId);
    if (run) {
      const generated = LANGUAGES.flatMap((l) =>
        [automation.summary, this.summaryIn(automation, l)].map((summary) => runText({ ...automation, title: titleIn(l) }, l, summary, finished)),
      );
      const next = runText({ ...automation, title: titleIn(lang) }, lang, this.summaryIn(automation, lang), finished);
      if (generated.some((g) => g.title === run.title)) run.title = next.title;
      if (generated.some((g) => g.notes === run.notes)) run.notes = next.notes;
    }
    automation.title = titleIn(lang);
  }

  /** Saves a report's translation and, if it is in the app language, updates its test run's notes. */
  saveTranslation(id: string, lang: Lang, translation: ReportTranslation): Automation | null {
    const automation = this.getAutomation(id);
    if (!automation) return null;
    automation.translations = { ...automation.translations, [lang]: translation };
    if (lang === this.data.settings.language) this.localizeAutomation(automation);
    this.persist();
    return automation;
  }

  /**
   * Replaces a finished report's bugs with the list the user edited, in the language it was shown in.
   * The original and every translation get the same bugs: a text the user did not touch keeps each
   * version's own wording; a changed text, the key, the link and the severity are the same in all.
   */
  updateReportBugs(id: string, lang: Lang, edits: ReportBugEdit[]): Automation | null {
    const automation = this.getAutomation(id);
    if (!automation) return null;
    const original = automation.details ?? { build: '', modules: [], bugs: [], notes: '', jiraComment: null, preparedBugs: [] };
    const translated = lang === automation.lang ? null : automation.translations[lang]?.details?.bugs;
    const shown = translated ?? original.bugs;
    // A key without a link points to the bug in Jira; if the key changed, so does a link that pointed to the old one.
    const site = this.data.jira.site.replace(/\/+$/, '');
    const jiraLink = (key: string): string => (site && /^[A-Z][A-Z0-9]+-\d+$/.test(key) ? `${site}/browse/${key}` : '');
    const linkOf = (edit: ReportBugEdit, before: ReportBug | undefined): string => {
      const keyChanged = before !== undefined && edit.key !== before.key && edit.link === before.link;
      return edit.link && !keyChanged ? edit.link : jiraLink(edit.key) || (keyChanged ? '' : edit.link);
    };
    const rebase = (version: ReportBug[]): ReportBug[] =>
      edits.map((edit) => {
        const before = edit.from === null ? undefined : shown[edit.from];
        const own = edit.from === null ? undefined : version[edit.from];
        const text = (field: 'title' | 'module'): string => (before && own && edit[field] === before[field] ? own[field] : edit[field]);
        return { title: text('title'), module: text('module'), severity: edit.severity, key: edit.key, link: linkOf(edit, before) };
      });
    const previousCount = original.bugs.length;
    automation.details = { ...original, bugs: rebase(original.bugs) };
    for (const [l, translation] of Object.entries(automation.translations)) {
      if (translation?.details) automation.translations[l as Lang] = { ...translation, details: { ...translation.details, bugs: rebase(translation.details.bugs) } };
    }
    // The test run's bug count follows the list, unless it was set to something else.
    const run = this.data.runs.find((r) => r.id === automation.runId);
    if (run && (run.bugs === null || run.bugs === previousCount)) run.bugs = edits.length;
    this.persist();
    return automation;
  }

  /** Dismisses (or restores) a run's Jira comment: once dismissed, the app does not post it. */
  setJiraCommentDismissed(id: string, dismissed: boolean): Automation | null {
    const automation = this.getAutomation(id);
    const comment = automation?.details?.jiraComment;
    if (!automation || !comment) return null;
    automation.details = { ...automation.details!, jiraComment: { ...comment, dismissed } };
    this.persist();
    return automation;
  }

  /** Records how a Jira step after the comment went (done, its result, or why it failed). */
  saveJiraStep(id: string, index: number, patch: Partial<Pick<JiraStep, 'done' | 'result' | 'error'>>): Automation | null {
    const automation = this.getAutomation(id);
    const comment = automation?.details?.jiraComment;
    const step = comment?.steps[index];
    if (!automation || !comment || !step) return null;
    const steps = comment.steps.map((s, i) => (i === index ? { ...s, ...patch } : s));
    automation.details = { ...automation.details!, jiraComment: { ...comment, steps } };
    this.persist();
    return automation;
  }

  /** Marks a run's Jira comment as posted (with the text that was posted). */
  /**
   * The verdict the tester confirmed before publishing: the run, its QA comment (text and steps, as the
   * caller worked them out) and its test run (result, and the title and notes the app wrote).
   */
  reviseVerdict(id: string, verdict: Verdict, details: AutomationDetails, runInput: (run: TestRun) => TestRunInput): Automation | null {
    const automation = this.getAutomation(id);
    if (!automation) return null;
    automation.verdict = verdict;
    automation.details = details;
    const run = this.data.runs.find((r) => r.id === automation.runId);
    if (run) Object.assign(run, runInput(run));
    this.persist();
    return automation;
  }

  /** Changes one prepared bug (the tester's edits, the key Jira gave it, how a step went). */
  savePreparedBug(id: string, index: number, change: (bug: PreparedBug) => PreparedBug): Automation | null {
    const automation = this.getAutomation(id);
    const bug = automation?.details?.preparedBugs?.[index];
    if (!automation || !bug) return null;
    automation.details = { ...automation.details!, preparedBugs: automation.details!.preparedBugs!.map((b, i) => (i === index ? change(b) : b)) };
    this.persist();
    return automation;
  }

  saveJiraCommentPosted(id: string, body: string, url: string): Automation | null {
    const automation = this.getAutomation(id);
    const comment = automation?.details?.jiraComment;
    if (!automation || !comment) return null;
    automation.details = { ...automation.details!, jiraComment: { ...comment, body, posted: true, url } };
    this.persist();
    return automation;
  }

  /**
   * Replaces settings and runs; a backup that includes QA reports (v1.14.0 and later) also replaces them.
   * The data as it was is copied to `backups/` first, so an import or a restore can be undone.
   */
  importBackup({ runs, automations, ...settings }: BackupInput, reason: 'before-import' | 'before-restore' = 'before-import'): string | null {
    const saved = this.backupNow(reason);
    this.data.settings = withCurrentQa(settings);
    if (automations) {
      // A report still "in progress" in the backup has no process here: it is kept as it is, without a pid.
      this.data.automations = automations.map((a) => ({ ...a, pid: null }));
      this.data.reportKeys = {};
    }
    this.data.runs = withTestMode(runs, this.data.automations);
    this.localizeAll();
    this.persist();
    return saved;
  }

  saveJiraConfig(config: { site: string; email: string; board: string; jql: string; token?: string }): void {
    const board = parseJiraBoardUrl(config.board);
    const site = board?.site ?? config.site.replace(/\/+$/, '');
    const origin = (url: string): string => {
      try {
        return new URL(url).origin;
      } catch {
        return '';
      }
    };
    // The saved token belongs to its Jira site: it is never sent to a different one.
    const keepToken = origin(site) !== '' && origin(site) === origin(this.data.jira.site);
    this.data.jira = {
      // The board's site wins, so the two cannot get out of sync.
      site,
      email: config.email,
      board: board ? config.board : '',
      // With a board, the JQL is an optional extra filter; without one, it is the whole search.
      jql: board ? (config.jql === DEFAULT_JQL ? '' : config.jql) : config.jql || DEFAULT_JQL,
      token: config.token || (keepToken ? this.data.jira.token : ''),
    };
    this.log.hide(this.data.jira.token);
    // The configuration changed: the connection must be tested again.
    this.data.jiraCache = { ...this.data.jiraCache, ok: null, error: null };
    this.persist();
  }

  /** Adds runs to the end of the queue, in the order given. */
  enqueue(items: Array<Pick<QueueItem, 'kind' | 'target' | 'site' | 'dryRun'> & Partial<Pick<QueueItem, 'fullCoverage' | 'batch' | 'retries' | 'approvals'>>>): QueueItem[] {
    // Runs queued in one call are one batch (one summary when all are done).
    const batch = items.find((i) => i.batch)?.batch ?? randomUUID();
    const added = items.map((item) => ({ ...item, fullCoverage: item.fullCoverage ?? false, approvals: item.approvals ?? null, batch: item.batch ?? batch, retries: item.retries ?? 0, id: randomUUID(), addedAt: Date.now() }));
    this.data.queue.items = [...this.data.queue.items, ...added];
    this.persist();
    return added;
  }

  /** Puts a run back at the head of the queue (it could not start). */
  requeueFirst(item: QueueItem): void {
    this.data.queue.items = [item, ...this.data.queue.items.filter((q) => q.id !== item.id)];
    this.persist();
  }

  /** Takes a run out of the queue; null if it was not there. */
  dequeue(id: string): QueueItem | null {
    const item = this.data.queue.items.find((q) => q.id === id) ?? null;
    if (!item) return null;
    this.data.queue.items = this.data.queue.items.filter((q) => q.id !== id);
    this.persist();
    return item;
  }

  /** Moves a queued run one place up or down within its lane. */
  moveQueued(id: string, direction: 'up' | 'down'): boolean {
    const items = this.data.queue.items;
    const index = items.findIndex((q) => q.id === id);
    if (index === -1) return false;
    const site = items[index]!.site;
    const step = direction === 'up' ? -1 : 1;
    let other = index + step;
    while (other >= 0 && other < items.length && items[other]!.site !== site) other += step;
    if (other < 0 || other >= items.length) return true; // Already first or last in its lane.
    [items[index], items[other]] = [items[other]!, items[index]!];
    this.persist();
    return true;
  }

  /** Remembers a run dropped from the queue and why. */
  recordSkip(item: QueueItem, reason: string): void {
    const { id, kind, target } = item;
    this.data.queue.skipped = [{ id, kind, target, reason, at: Date.now() }, ...this.data.queue.skipped].slice(0, MAX_SKIPPED);
    this.persist();
  }

  /** Remembers a finished batch (newest first). */
  recordBatchDone(done: QueueBatchDone): void {
    this.data.queue.finished = [done, ...this.data.queue.finished.filter((b) => b.batch !== done.batch)].slice(0, MAX_SKIPPED);
    this.persist();
  }

  /** Stops a lane (a run could not start) or lets it go on (`error` null). */
  setLanePaused(site: string, error: string | null): void {
    const { [site]: _was, ...rest } = this.data.queue.paused;
    this.data.queue.paused = error === null ? rest : { ...rest, [site]: error };
    this.persist();
  }

  saveJiraTickets(tickets: JiraTicket[]): void {
    this.data.jiraCache = { tickets, fetchedAt: Date.now(), ok: true, error: null };
    this.persist();
  }

  /** Records that the last Jira query failed; the previous tickets are kept. */
  saveJiraError(error: string): void {
    this.data.jiraCache = { ...this.data.jiraCache, ok: false, error };
    this.persist();
  }
}
