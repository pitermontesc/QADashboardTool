import type { Automation, AutomationDetails, ReportModule } from './types.js';

/** A module's state as compared between two smokes: passed with a caveat is its own state. */
export type ModuleState = 'passed' | 'warning' | 'failed' | 'blocked' | 'skipped';

export interface ModuleChange {
  /** The module's name in this smoke (in the previous one if it is gone). */
  name: string;
  /** null: the module was not in that smoke. */
  before: ModuleState | null;
  after: ModuleState | null;
}

/** What changed on a site between its previous smoke and this one. */
export interface SmokeChanges {
  previous: Automation;
  /** The frontend bundle (or build) of each smoke; empty if the report does not say. */
  build: { before: string; after: string };
  /** Modules whose state changed, appeared or went away, in this smoke's order. */
  changed: ModuleChange[];
  /** Modules that had a caveat both times. */
  stillWarning: string[];
}

export const moduleState = (m: ReportModule): ModuleState => (m.status === 'passed' && m.warning ? 'warning' : m.status);

/** "main-GVZUW3QC.js" out of the build text, or the whole text when it names no bundle. */
export function bundleOf(build: string): string {
  return /\bmain-[A-Za-z0-9]+\.js\b/.exec(build)?.[0] ?? build.trim();
}

/** "9. Assets" → "assets": the name without its number, accents, case or punctuation. */
const nameKey = (name: string): string =>
  name.replace(/^\s*\d+\s*[.)-]\s*/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The number the smoke skill gives its areas ("9. Assets" → 9), or null. */
const numberOf = (name: string): number | null => {
  const n = /^\s*(\d+)\s*[.)-]/.exec(name)?.[1];
  return n ? Number(n) : null;
};

/**
 * Pairs each module of this smoke with the same module of the previous one: by name, or else by the
 * number the smoke skill gives its areas, since a name can come in another language ("Navegacion" / "2. Navigation").
 */
function pairModules(current: ReportModule[], before: ReportModule[]): Array<ReportModule | undefined> {
  const free = new Set(before.map((_, i) => i));
  const take = (match: (m: ReportModule) => boolean): ReportModule | undefined => {
    for (const i of free) {
      if (match(before[i]!)) {
        free.delete(i);
        return before[i];
      }
    }
    return undefined;
  };
  const byName = current.map((m) => take((o) => nameKey(o.name) === nameKey(m.name)));
  return current.map((m, i) => byName[i] ?? (numberOf(m.name) === null ? undefined : take((o) => numberOf(o.name) === numberOf(m.name))));
}

/** Same site: by its id when both runs have one, otherwise by the target (QA, STG) of runs from before v1.15.0. */
const sameSite = (a: Automation, b: Automation): boolean => (a.site && b.site ? a.site === b.site : a.target === b.target);

/** A smoke that tested something: a BLOCKED one lists its areas as skipped or blocked, and is no point of comparison. */
const tested = (a: Automation): boolean => (a.details?.modules ?? []).some((m) => m.status === 'passed' || m.status === 'failed');

/** The last smoke on the same site, finished before this one started, that tested something. */
export function previousSmoke(current: Automation, automations: readonly Automation[]): Automation | null {
  if (current.kind !== 'smoke') return null;
  let found: Automation | null = null;
  for (const a of automations) {
    if (a.id === current.id || a.kind !== 'smoke' || a.finishedAt === null || a.startedAt >= current.startedAt) continue;
    if (!sameSite(a, current) || !tested(a)) continue;
    if (!found || a.startedAt > found.startedAt) found = a;
  }
  return found;
}

/** Compares two smoke reports module by module; `previous` is the Automation the older report belongs to. */
export function smokeChanges(current: AutomationDetails, before: AutomationDetails, previous: Automation): SmokeChanges {
  const pairs = pairModules(current.modules, before.modules);
  const changed: ModuleChange[] = [];
  const stillWarning: string[] = [];
  current.modules.forEach((m, i) => {
    const was = pairs[i];
    const after = moduleState(m);
    const prior = was ? moduleState(was) : null;
    if (prior !== after) changed.push({ name: m.name, before: prior, after });
    else if (after === 'warning') stillWarning.push(m.name);
  });
  for (const m of before.modules) if (!pairs.includes(m)) changed.push({ name: m.name, before: moduleState(m), after: null });
  return { previous, build: { before: bundleOf(before.build), after: bundleOf(current.build) }, changed, stillWarning };
}
