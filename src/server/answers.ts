import type { AnswerChange, AnswerRetyped, AnswerShape, PerfSite, Scenario } from '../shared/types.js';

/** check.py stops listing an answer's fields at 300: past that, a field missing from one answer says nothing. */
export const MAX_FIELDS = 300;

/** The shape of one call's answer on one site, and the words of the plan that read it. */
export interface AnswerSeen {
  site: PerfSite;
  scenarioId: string;
  call: string;
  shape: AnswerShape;
  reads: string[];
  at: number;
}

/** The shape the QA accepted for each answer, and the answers a check saw that differ from it (v1.47.0). */
export interface AnswersData {
  accepted: AnswerSeen[];
  changed: AnswerSeen[];
}

/** What a check said of each call's answer, by the call's name. */
export type AnswersSeen = Record<string, { shape: AnswerShape; reads: string[] }>;

const kinds = (shape: AnswerShape, path: string): string[] => (shape[path] ?? '').split('|').filter(Boolean);
const isObject = (shape: AnswerShape, path: string | null): boolean => path !== null && kinds(shape, path).includes('object');

/** `$.items[].id` → `$.items[]`; `$.items[]` → `$.items`; `$` → null. */
function parentOf(path: string): string | null {
  return /^(.*)(\.[^.[\]]+|\[\])$/.exec(path)?.[1] ?? null;
}

/** The field's own name: `id` of `$.items[].id`; none for an array's items or a key that is not a name. */
function nameOf(path: string): string | null {
  const name = /\.([^.[\]]+)$/.exec(path)?.[1];
  return name && name !== '*' ? name : null;
}

/**
 * What changed from the accepted shape to the one a check saw. A field is gone (or new) only where its object came
 * in both answers: under an empty list or a null object nothing is known. A type change ignores null, which any field
 * may be. Past 300 fields the lists were cut, so only type changes count.
 */
export function answerDiff(accepted: AnswerShape, seen: AnswerShape): { gone: string[]; added: string[]; retyped: AnswerRetyped[] } {
  const full = Object.keys(accepted).length < MAX_FIELDS && Object.keys(seen).length < MAX_FIELDS;
  const only = (there: AnswerShape, other: AnswerShape): string[] =>
    full ? Object.keys(there).filter((p) => !(p in other) && nameOf(p) !== null && isObject(there, parentOf(p)) && isObject(other, parentOf(p))) : [];
  const retyped: AnswerRetyped[] = [];
  for (const path of Object.keys(accepted)) {
    if (!(path in seen)) continue;
    const was = kinds(accepted, path).filter((k) => k !== 'null');
    const now = kinds(seen, path).filter((k) => k !== 'null');
    if (was.length && now.length && !was.some((k) => now.includes(k))) retyped.push({ path, was: was.join('|'), now: now.join('|') });
  }
  return { gone: only(accepted, seen).sort(), added: only(seen, accepted).sort(), retyped };
}

const same = (a: Pick<AnswerSeen, 'site' | 'scenarioId' | 'call'>, b: Pick<AnswerSeen, 'site' | 'scenarioId' | 'call'>): boolean =>
  a.site === b.site && a.scenarioId === b.scenarioId && a.call === b.call;

/**
 * Takes in what a check of a scenario saw on a site. An answer seen for the first time becomes the accepted one;
 * one with the accepted shape clears what was waiting; one that differs waits for the QA, replacing what waited.
 */
export function seeAnswers(data: AnswersData, site: PerfSite, scenarioId: string, seen: AnswersSeen, at: number): AnswersData {
  let { accepted, changed } = data;
  for (const [call, { shape, reads }] of Object.entries(seen)) {
    const next: AnswerSeen = { site, scenarioId, call, shape, reads, at };
    const known = accepted.find((a) => same(a, next));
    changed = changed.filter((c) => !same(c, next));
    if (!known) accepted = [...accepted, next];
    else {
      const diff = answerDiff(known.shape, shape);
      if (diff.gone.length || diff.added.length || diff.retyped.length) changed = [...changed, next];
    }
  }
  return { accepted, changed };
}

/** The answer a check saw becomes the accepted one; null when nothing of that call was waiting. */
export function acceptAnswer(data: AnswersData, key: Pick<AnswerSeen, 'site' | 'scenarioId' | 'call'>): AnswersData | null {
  const seen = data.changed.find((c) => same(c, key));
  if (!seen) return null;
  return { accepted: [...data.accepted.filter((a) => !same(a, key)), seen], changed: data.changed.filter((c) => !same(c, key)) };
}

/** The answers waiting for the QA, for the scenarios that still exist, in the scenarios' order. */
export function answerChanges(data: AnswersData, scenarios: readonly Scenario[]): AnswerChange[] {
  return scenarios.flatMap((scenario) =>
    data.changed
      .filter((c) => c.scenarioId === scenario.id)
      .flatMap((c) => {
        const known = data.accepted.find((a) => same(a, c));
        if (!known) return [];
        const diff = answerDiff(known.shape, c.shape);
        if (!diff.gone.length && !diff.added.length && !diff.retyped.length) return [];
        const read = [...diff.gone, ...diff.retyped.map((r) => r.path)].filter((p) => {
          const name = nameOf(p);
          return name !== null && c.reads.includes(name);
        });
        return [{ scenarioId: c.scenarioId, site: c.site, call: c.call, at: c.at, ...diff, read, script: scenario.script }];
      }),
  );
}

/** Without the answers of scenarios that no longer exist. */
export function keepScenarios(data: AnswersData, ids: ReadonlySet<string>): AnswersData {
  return { accepted: data.accepted.filter((a) => ids.has(a.scenarioId)), changed: data.changed.filter((c) => ids.has(c.scenarioId)) };
}
