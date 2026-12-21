import type { Lang, Scenario, ScenarioCoverage, ScenarioInput, ScenarioPriority, ScenarioReview, ScenarioText } from './types.js';

/** The scenarios are reviewed against the app every two weeks. */
export const SCENARIO_REVIEW_DAYS = 14;
/** Reviews kept in the history. */
export const MAX_SCENARIO_REVIEWS = 20;

const DAY_MS = 86_400_000;

/** The texts of a scenario that are translated. */
export const scenarioText = (s: ScenarioInput): ScenarioText => ({
  title: s.title,
  goal: s.goal,
  preconditions: s.preconditions,
  steps: s.steps,
  testData: s.testData,
  load: s.load,
  sla: s.sla,
  notes: s.notes,
  requestNotes: s.requests.map((r) => r.notes),
});

export const sameScenarioText = (a: ScenarioText, b: ScenarioText | undefined): boolean => b !== undefined && JSON.stringify(a) === JSON.stringify(b);

/** Whether a translation fits the scenario: one text per step and per API call. */
export const translationFits = (s: ScenarioInput, t: ScenarioText): boolean =>
  t.steps.length === s.steps.length && t.requestNotes.length === s.requests.length;

/** The scenario with its texts taken from a translation (the rest stays). */
export const withScenarioText = <T extends ScenarioInput>(s: T, t: ScenarioText, lang: Lang): T => ({
  ...s,
  title: t.title,
  goal: t.goal,
  preconditions: t.preconditions,
  steps: t.steps,
  testData: t.testData,
  load: t.load,
  sla: t.sla,
  notes: t.notes,
  requests: s.requests.map((r, i) => ({ ...r, notes: t.requestNotes[i] ?? r.notes })),
  lang,
});

/**
 * The scenario as the app shows it in `lang`: as written when it is that language, else its
 * translation. `pending` means it is in the other language and not translated yet.
 */
export function scenarioIn(s: Scenario, lang: Lang): { scenario: Scenario; pending: boolean } {
  if (s.lang === lang) return { scenario: s, pending: false };
  const t = s.translations[lang];
  if (!t || !translationFits(s, t)) return { scenario: s, pending: true };
  return { scenario: withScenarioText(s, t, lang), pending: false };
}

export interface ReviewStatus {
  last: ScenarioReview | null;
  /** When the next review is due (ms); null before the first one. */
  dueAt: number | null;
  /** Whole days until it is due; negative when overdue; null before the first review. */
  daysLeft: number | null;
  /** No review yet, or the last one is 14 days old or more. */
  due: boolean;
}

/** Where the two-weekly review stands. */
export function reviewStatus(reviews: readonly ScenarioReview[], now = Date.now()): ReviewStatus {
  const last = reviews[0] ?? null;
  if (!last) return { last: null, dueAt: null, daysLeft: null, due: true };
  const dueAt = last.at + SCENARIO_REVIEW_DAYS * DAY_MS;
  const daysLeft = Math.ceil((dueAt - now) / DAY_MS);
  return { last, dueAt, daysLeft, due: now >= dueAt };
}

export interface ModuleCoverage {
  module: string;
  scenarios: number;
  /** Scenarios with a finished performance script. */
  scripted: number;
  /** Critical scenarios without a finished script. */
  criticalOpen: number;
  /** none: no scenario; partial: some without a script; full: all scripted. */
  state: 'none' | 'partial' | 'full';
}

/**
 * Coverage of each module: the listed ones first, in their order (with none when no scenario
 * covers them), then any module a scenario names that is not in the list.
 */
export function coverageByModule(items: readonly Scenario[], modules: readonly string[]): ModuleCoverage[] {
  const key = (m: string) => m.trim().toLowerCase();
  const names = new Map<string, string>();
  for (const m of [...modules, ...items.map((s) => s.module)]) if (m.trim() && !names.has(key(m))) names.set(key(m), m.trim());
  return [...names.entries()].map(([k, module]) => {
    const own = items.filter((s) => key(s.module) === k);
    const scripted = own.filter((s) => s.coverage === 'scripted').length;
    return {
      module,
      scenarios: own.length,
      scripted,
      criticalOpen: own.filter((s) => s.priority === 'critical' && s.coverage !== 'scripted').length,
      state: own.length === 0 ? 'none' : scripted === own.length ? 'full' : 'partial',
    };
  });
}

const PRIORITY_ORDER: Record<ScenarioPriority, number> = { critical: 0, high: 1, medium: 2 };

/** Critical first, then by module and title. */
export const sortScenarios = (items: readonly Scenario[]): Scenario[] =>
  [...items].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.module.localeCompare(b.module) || a.title.localeCompare(b.title));

export const PRIORITY_LABEL: Record<Lang, Record<ScenarioPriority, string>> = {
  es: { critical: 'Crítico', high: 'Alto', medium: 'Medio' },
  en: { critical: 'Critical', high: 'High', medium: 'Medium' },
};
export const COVERAGE_LABEL: Record<Lang, Record<ScenarioCoverage, string>> = {
  es: { none: 'Sin script', 'in-progress': 'Script en curso', scripted: 'Con script' },
  en: { none: 'No script', 'in-progress': 'Script in progress', scripted: 'Scripted' },
};
export const KIND_LABEL: Record<Lang, Record<Scenario['kind'], string>> = {
  es: { read: 'Lectura', write: 'Escritura' },
  en: { read: 'Read', write: 'Write' },
};

/** The catalog as a Markdown document any QA can read: one section per scenario, critical first. */
export function scenariosMarkdown(items: readonly Scenario[], modules: readonly string[], lang: Lang, now = Date.now()): string {
  const en = lang === 'en';
  const date = new Date(now).toISOString().slice(0, 10);
  const lines: string[] = [
    `# ${en ? 'Critical scenarios' : 'Escenarios críticos'} (${date})`,
    '',
    en
      ? `${items.length} scenarios. Each one says what the user does and which API calls it makes, to write its performance script.`
      : `${items.length} escenarios. Cada uno dice qué hace el usuario y qué llamadas a la API hace, para escribir su script de performance.`,
    '',
    `## ${en ? 'Coverage by module' : 'Cobertura por módulo'}`,
    '',
    `| ${en ? 'Module' : 'Módulo'} | ${en ? 'Scenarios' : 'Escenarios'} | ${en ? 'Scripted' : 'Con script'} |`,
    '| --- | --- | --- |',
    ...coverageByModule(items, modules).map((c) => `| ${c.module} | ${c.scenarios || (en ? '**none**' : '**ninguno**')} | ${c.scripted} |`),
  ];
  for (const s of sortScenarios(items)) {
    lines.push(
      '',
      `## ${s.title}`,
      '',
      `- **${en ? 'Module' : 'Módulo'}:** ${s.module}`,
      `- **${en ? 'Priority' : 'Prioridad'}:** ${PRIORITY_LABEL[lang][s.priority]} · ${KIND_LABEL[lang][s.kind]}`,
      `- **${en ? 'Performance script' : 'Script de performance'}:** ${COVERAGE_LABEL[lang][s.coverage]}${s.script ? ` (${s.script})` : ''}`,
    );
    if (s.goal) lines.push(`- **${en ? 'Why it matters' : 'Por qué importa'}:** ${s.goal}`);
    if (s.preconditions) lines.push(`- **${en ? 'Preconditions' : 'Precondiciones'}:** ${s.preconditions}`);
    if (s.testData) lines.push(`- **${en ? 'Test data' : 'Datos de prueba'}:** ${s.testData}`);
    if (s.load) lines.push(`- **${en ? 'Load' : 'Carga'}:** ${s.load}`);
    if (s.sla) lines.push(`- **SLA:** ${s.sla}`);
    if (s.steps.length) lines.push('', `**${en ? 'Steps' : 'Pasos'}**`, '', ...s.steps.map((step, i) => `${i + 1}. ${step}`));
    if (s.requests.length) {
      lines.push(
        '',
        `**${en ? 'API calls' : 'Llamadas a la API'}**`,
        '',
        `| ${en ? 'Method' : 'Método'} | ${en ? 'Path' : 'Ruta'} | ${en ? 'Baseline' : 'Referencia'} | ${en ? 'Notes' : 'Notas'} |`,
        '| --- | --- | --- | --- |',
        ...s.requests.map((r) => {
          const base = [r.baselineMs !== null ? `${r.baselineMs} ms` : '', r.sizeKb !== null ? `${r.sizeKb} KB` : ''].filter(Boolean).join(' · ');
          const pending = r.captured ? '' : en ? ' (to capture)' : ' (por capturar)';
          return `| ${r.method} | \`${r.path}\`${pending} | ${base || '—'} | ${r.notes.replace(/\|/g, '\\|') || '—'} |`;
        }),
      );
    }
    if (s.notes) lines.push('', `${en ? 'Notes' : 'Notas'}: ${s.notes}`);
  }
  return `${lines.join('\n')}\n`;
}

/** One row per API call, to build the JMeter test plan (HTTP samplers) from a spreadsheet. */
export function scenariosCsvRows(items: readonly Scenario[]): Array<Array<string | number | null>> {
  const rows: Array<Array<string | number | null>> = [
    ['scenario', 'module', 'priority', 'kind', 'order', 'method', 'path', 'notes', 'baseline_ms', 'size_kb', 'captured', 'sla', 'load', 'coverage'],
  ];
  for (const s of sortScenarios(items)) {
    s.requests.forEach((r, i) =>
      rows.push([s.title, s.module, s.priority, s.kind, i + 1, r.method, r.path, r.notes, r.baselineMs, r.sizeKb, r.captured ? 'yes' : 'no', s.sla, s.load, s.coverage]),
    );
  }
  return rows;
}

/** A response slower than this is marked in a 1-user check: the SLA proposed for every read scenario. */
export const PERF_SLA_MS = 2000;

/**
 * The JMeter plan a scenario can be checked with, from its finished script's path (performance/parts/part-list.jmx →
 * part-list); null if it has none. A scenario that writes has one too, but see `perfWrites`.
 */
export function perfPlan(s: Pick<ScenarioInput, 'coverage' | 'script'>): string | null {
  if (s.coverage !== 'scripted') return null;
  return /^performance\/[a-z0-9-]+\/([a-z0-9][a-z0-9-]*)\.jmx$/.exec(s.script.trim())?.[1] ?? null;
}

/** A scenario whose script writes on the test environment: it is checked alone, after the QA confirms it, and never by "Check all". */
export const perfWrites = (s: Pick<ScenarioInput, 'kind'>): boolean => s.kind === 'write';
