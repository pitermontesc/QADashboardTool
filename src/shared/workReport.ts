/**
 * Work report: what a QA did in a sprint, a week or a month (test cases created and executed, tickets
 * validated, smokes, regressions, bugs and the numbers of every run), as a self-contained HTML file to keep and as a short text to
 * post in a team channel. Rehearsals (runs in test mode, regressions in test mode) stay out.
 */
import { addDays, dateTime, formatDmy, parseYmd, startOfDay, toYmd } from './dates.js';
import { bugKeysByRun, summarize, type Summary } from './stats.js';
import type { Automation, Lang, Result, TestRun, TestType, Verdict } from './types.js';

export const REPORT_SPANS = ['sprint', 'week', 'month'] as const;
export type ReportSpan = (typeof REPORT_SPANS)[number];
/** The spans the calendar defines; a sprint's dates come from the Jira board. */
export type CalendarSpan = Exclude<ReportSpan, 'sprint'>;

/** A sprint, a calendar week (Monday to Sunday) or a month; `from` and `to` are local days, both included. */
export interface ReportPeriod {
  span: ReportSpan;
  from: string;
  to: string;
  /** The sprint's name in Jira; only in a sprint. */
  name?: string;
}

/** A started sprint of the Jira board, with its times (ms). */
export interface Sprint {
  name: string;
  start: number;
  end: number;
}

const HALF_DAY_MS = 12 * 3_600_000;

/**
 * The sprint running on `today`, or the one `back` sprints before it; null if there is none. Runs
 * only have a day, so a sprint is whole days: one that ends in the morning (Jira sets midnight, or
 * the time of the handover) ended the day before, and no day belongs to two sprints.
 */
export function sprintPeriod(sprints: readonly Sprint[], today: Date, back = 0): ReportPeriod | null {
  const started = sprints.filter((s) => toYmd(new Date(s.start)) <= toYmd(today)).sort((a, b) => b.start - a.start);
  const sprint = started[back];
  if (!sprint) return null;
  const from = toYmd(new Date(sprint.start));
  const lastDay = toYmd(new Date(sprint.end - HALF_DAY_MS));
  const next = sprints.filter((s) => s.start > sprint.start).sort((a, b) => a.start - b.start)[0];
  const beforeNext = next ? toYmd(addDays(new Date(next.start), -1)) : lastDay;
  const to = beforeNext < lastDay ? beforeNext : lastDay;
  return { span: 'sprint', from, to: to < from ? from : to, name: sprint.name };
}

/** The week or month that contains `today`, or the one `back` periods before it. */
export function reportPeriod(span: CalendarSpan, today: Date, back = 0): ReportPeriod {
  const day = startOfDay(today);
  if (span === 'week') {
    const monday = addDays(day, -((day.getDay() + 6) % 7) - 7 * back);
    return { span, from: toYmd(monday), to: toYmd(addDays(monday, 6)) };
  }
  const first = new Date(day.getFullYear(), day.getMonth() - back, 1);
  return { span, from: toYmd(first), to: toYmd(new Date(first.getFullYear(), first.getMonth() + 1, 0)) };
}

const MONTHS = {
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

/** "sprint 2026 Q4-6 (12/9-12/22)", as Jira names it; "noviembre de 2026" / "November 2026"; "semana del 30/11/2026 al 06/12/2026" / "week of 11/30/2026 to 12/06/2026". */
export function periodName(period: ReportPeriod, lang: Lang): string {
  if (period.span === 'sprint') {
    const name = period.name ?? '';
    return /^sprint\b/i.test(name) ? name : `sprint ${name}`.trim();
  }
  if (period.span === 'month') {
    const d = parseYmd(period.from);
    return lang === 'en' ? `${MONTHS.en[d.getMonth()]} ${d.getFullYear()}` : `${MONTHS.es[d.getMonth()]} de ${d.getFullYear()}`;
  }
  const [from, to] = [formatDmy(period.from, lang), formatDmy(period.to, lang)];
  return lang === 'en' ? `week of ${from} to ${to}` : `semana del ${from} al ${to}`;
}

/** File name without extension: qa-report-2026-11 for a month, qa-report-week-2026-11-30 and qa-report-sprint-2026-12-09 by first day. */
export const periodFileName = (period: ReportPeriod): string =>
  period.span === 'month' ? `qa-report-${period.from.slice(0, 7)}` : `qa-report-${period.span}-${period.from}`;

export interface ReportTicket {
  key: string;
  title: string;
  /** Every verdict in the period, oldest first (a retest adds one). */
  verdicts: Verdict[];
  /** Last day it was validated. */
  date: string;
  sites: string[];
  fullCoverage: boolean;
}

export interface ReportSuiteRun {
  date: string;
  /** Site name (smoke) or test run (regression). */
  target: string;
  verdict: Verdict;
  build: string;
  passed: number | null;
  failed: number | null;
  blocked: number | null;
}

export interface ReportBugRow {
  key: string;
  title: string;
  severity: string;
  link: string;
  /** The ticket, site or test run where it was found. */
  foundIn: string;
  date: string;
}

export interface ReportTypeRow {
  type: string;
  runs: number;
  results: Record<Result, number>;
}

export interface WorkReport {
  period: ReportPeriod;
  /** The QA the report is about (profile tester or team name); empty if unknown. */
  who: string;
  generatedAt: number;
  appVersion: string;
  summary: Summary;
  /** Test cases created in the period (their [TC] items in Jira); null when Jira could not say. */
  tcsCreated: number | null;
  tickets: ReportTicket[];
  smokes: ReportSuiteRun[];
  regressions: ReportSuiteRun[];
  bugs: ReportBugRow[];
  /** Runs logged by hand (not launched with Claude), by test type. */
  otherRuns: ReportTypeRow[];
}

export interface WorkReportInput {
  runs: readonly TestRun[];
  automations: readonly Automation[];
  types: readonly TestType[];
  /** Jira summaries of the loaded tickets, by key (the title kept in the run is used otherwise). */
  ticketTitles?: ReadonlyMap<string, string>;
  /** When each of the QA's [TC] items was created (ms); missing or null when Jira could not say. */
  tcsCreatedAt?: readonly number[] | null;
  who: string;
  appVersion: string;
}

/** The ticket summary inside an orchestrator run title ("QA orchestrator: …"), in either language. */
const ticketTitle = (title: string): string => title.replace(/^(Orquestador QA|QA orchestrator): /, '');

export function buildWorkReport(input: WorkReportInput, period: ReportPeriod, now: number = Date.now()): WorkReport {
  const inPeriod = (ymd: string): boolean => ymd >= period.from && ymd <= period.to;
  const runById = new Map(input.runs.map((r) => [r.id, r]));
  // A launched run counts on the day of its record (the one the dashboard shows), or the day it finished.
  const dayOf = (a: Automation): string => {
    const run = a.runId ? runById.get(a.runId) : undefined;
    return run?.date ?? toYmd(new Date(a.finishedAt ?? a.startedAt));
  };
  const automations = input.automations
    .filter((a) => a.finishedAt !== null && a.verdict !== null && !a.dryRun && !(a.runId && runById.get(a.runId)?.testMode))
    .map((a) => ({ a, date: dayOf(a) }))
    .filter(({ date }) => inPeriod(date))
    .sort((x, y) => (x.date === y.date ? x.a.finishedAt! - y.a.finishedAt! : x.date < y.date ? -1 : 1));

  const runs = input.runs.filter((r) => !r.testMode && inPeriod(r.date));
  const summary = summarize(runs, bugKeysByRun(automations.map(({ a }) => a)));

  const tickets = new Map<string, ReportTicket>();
  for (const { a, date } of automations.filter(({ a }) => a.kind === 'orchestrator')) {
    const key = a.target.toUpperCase();
    const ticket = tickets.get(key) ?? { key, title: '', verdicts: [], date, sites: [], fullCoverage: false };
    ticket.title = input.ticketTitles?.get(key) || ticketTitle(a.title) || ticket.title;
    ticket.verdicts.push(a.verdict!);
    ticket.date = date;
    const site = a.env || a.site.toUpperCase();
    if (site && !ticket.sites.includes(site)) ticket.sites.push(site);
    ticket.fullCoverage ||= a.fullCoverage;
    tickets.set(key, ticket);
  }

  const suiteRun = ({ a, date }: { a: Automation; date: string }): ReportSuiteRun => {
    const run = a.runId ? runById.get(a.runId) : undefined;
    return { date, target: a.target, verdict: a.verdict!, build: a.details?.build ?? '', passed: run?.passed ?? null, failed: run?.failed ?? null, blocked: run?.blocked ?? null };
  };

  const bugs: ReportBugRow[] = [];
  const seenKeys = new Set<string>();
  for (const { a, date } of automations) {
    for (const bug of a.details?.bugs ?? []) {
      const key = bug.key.trim().toUpperCase();
      if (key && seenKeys.has(key)) continue;
      if (key) seenKeys.add(key);
      bugs.push({ key, title: bug.title, severity: bug.severity, link: bug.link, foundIn: a.target, date });
    }
  }

  const launched = new Set(input.automations.map((a) => a.runId).filter(Boolean));
  const typeName = new Map(input.types.map((t) => [t.id, t.name]));
  const byType = new Map<string, ReportTypeRow>();
  for (const r of runs.filter((r) => !launched.has(r.id))) {
    const type = typeName.get(r.typeId) ?? r.typeId;
    const row = byType.get(type) ?? { type, runs: 0, results: { passed: 0, failed: 0, blocked: 0, progress: 0 } };
    row.runs++;
    row.results[r.result]++;
    byType.set(type, row);
  }

  return {
    period,
    who: input.who.trim(),
    generatedAt: now,
    appVersion: input.appVersion,
    summary,
    tcsCreated: input.tcsCreatedAt?.filter((at) => inPeriod(toYmd(new Date(at)))).length ?? null,
    tickets: [...tickets.values()].sort((x, y) => (x.date === y.date ? x.key.localeCompare(y.key) : x.date < y.date ? 1 : -1)),
    smokes: automations.filter(({ a }) => a.kind === 'smoke').map(suiteRun).reverse(),
    regressions: automations.filter(({ a }) => a.kind === 'regression').map(suiteRun).reverse(),
    bugs: bugs.reverse(),
    otherRuns: [...byType.values()].sort((x, y) => y.runs - x.runs || x.type.localeCompare(y.type)),
  };
}

/** Nothing to report: no runs, no launched runs and no test cases created in the period. */
export const isEmptyReport = (r: WorkReport): boolean =>
  r.summary.executions === 0 && r.tickets.length === 0 && r.smokes.length === 0 && r.regressions.length === 0 && !r.tcsCreated;

const VERDICT_ICON: Record<Verdict, string> = {
  GO: '✅', 'GO W/C': '⚠️', 'NO-GO': '❌', PASSED: '✅', 'PASSED W/F': '⚠️', FAILED: '❌', BLOCKED: '⛔',
};
const verdictText = (v: Verdict): string => `${VERDICT_ICON[v]} ${v}`;

/** "10 PASSED, 2 FAILED" from the final verdict of each ticket (or of each run). */
function verdictCounts(verdicts: readonly Verdict[]): string {
  const counts = new Map<Verdict, number>();
  for (const v of verdicts) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((x, y) => y[1] - x[1]).map(([v, n]) => `${n} ${v}`).join(', ');
}

const hours = (minutes: number, lang: Lang): string => {
  const h = Math.round((minutes / 60) * 10) / 10;
  return `${lang === 'en' ? h : String(h).replace('.', ',')} h`;
};

const TEXT = {
  es: {
    title: 'Informe de trabajo QA', of: (who: string) => `de ${who}`, generated: 'Generado', with: 'con QA Dashboard',
    summary: 'Resumen', executions: 'Ejecuciones', tcsCreated: 'TCs creados', cases: 'TCs ejecutados', passRate: 'Pass rate', bugs: 'Bugs', time: 'Tiempo',
    tickets: 'Tickets validados', ticket: 'Ticket', summaryCol: 'Resumen', verdict: 'Veredicto', history: 'Historial', site: 'Sitio', date: 'Fecha',
    full: 'cobertura completa', retests: (n: number) => `${n} ejecuciones`,
    smokes: 'Smokes', regressions: 'Regresiones', target: 'Test run', build: 'Build', cases3: 'Pass / Fail / Blocked',
    bugsTitle: 'Bugs reportados', key: 'Clave', severity: 'Severidad', foundIn: 'Encontrado en', noKey: 'sin clave',
    other: 'Otras ejecuciones registradas', type: 'Tipo', runs: 'Ejecuciones', results: 'Resultados',
    result: { passed: 'Passed', failed: 'Failed', blocked: 'Blocked', progress: 'En curso' } as Record<Result, string>,
    empty: 'No hay ejecuciones en este período.',
    basis: { cases: 'sobre los TCs', runs: 'sobre las ejecuciones', none: '' },
    note: 'Las ejecuciones en modo prueba no se cuentan. Un bug con la misma clave de Jira en varios reportes cuenta una vez.',
    tcsNote: 'TCs creados: los items [TC] de Jira creados en el período, uno por caso de testomat.io. Los que pasan de un sprint a otro cuentan solo en el que se crearon.',
    line: {
      tickets: (n: number, detail: string) => `${n} ${n === 1 ? 'ticket validado' : 'tickets validados'}${detail ? ` (${detail})` : ''}`,
      smokes: (n: number, detail: string) => `${n} ${n === 1 ? 'smoke' : 'smokes'} (${detail})`,
      regressions: (n: number, detail: string) => `${n} ${n === 1 ? 'regresión' : 'regresiones'} (${detail})`,
      bugs: (n: number) => `${n} ${n === 1 ? 'bug reportado' : 'bugs reportados'}`,
      tcsCreated: (n: number) => `${n} ${n === 1 ? 'TC creado' : 'TCs creados'}`,
      cases: (n: number, rate: number | null) => `${n} ${n === 1 ? 'TC ejecutado' : 'TCs ejecutados'}${rate === null ? '' : `, ${rate}% passed`}`,
      runs: (n: number, time: string) => `${n} ${n === 1 ? 'ejecución' : 'ejecuciones'} en total · ${time} de testing`,
    },
  },
  en: {
    title: 'QA work report', of: (who: string) => `by ${who}`, generated: 'Generated', with: 'with QA Dashboard',
    summary: 'Summary', executions: 'Runs', tcsCreated: 'TCs created', cases: 'TCs executed', passRate: 'Pass rate', bugs: 'Bugs', time: 'Time',
    tickets: 'Validated tickets', ticket: 'Ticket', summaryCol: 'Summary', verdict: 'Verdict', history: 'History', site: 'Site', date: 'Date',
    full: 'full coverage', retests: (n: number) => `${n} runs`,
    smokes: 'Smoke tests', regressions: 'Regressions', target: 'Test run', build: 'Build', cases3: 'Pass / Fail / Blocked',
    bugsTitle: 'Reported bugs', key: 'Key', severity: 'Severity', foundIn: 'Found in', noKey: 'no key',
    other: 'Other logged runs', type: 'Type', runs: 'Runs', results: 'Results',
    result: { passed: 'Passed', failed: 'Failed', blocked: 'Blocked', progress: 'In progress' } as Record<Result, string>,
    empty: 'No runs in this period.',
    basis: { cases: 'of the TCs', runs: 'of the runs', none: '' },
    note: 'Runs in test mode are not counted. A bug with the same Jira key in several reports counts once.',
    tcsNote: 'TCs created: the Jira [TC] items created in the period, one per testomat.io case. Those carried over to another sprint count only in the one they were created in.',
    line: {
      tickets: (n: number, detail: string) => `${n} ${n === 1 ? 'ticket' : 'tickets'} validated${detail ? ` (${detail})` : ''}`,
      smokes: (n: number, detail: string) => `${n} smoke ${n === 1 ? 'test' : 'tests'} (${detail})`,
      regressions: (n: number, detail: string) => `${n} ${n === 1 ? 'regression' : 'regressions'} (${detail})`,
      bugs: (n: number) => `${n} ${n === 1 ? 'bug' : 'bugs'} reported`,
      tcsCreated: (n: number) => `${n} ${n === 1 ? 'TC' : 'TCs'} created`,
      cases: (n: number, rate: number | null) => `${n} ${n === 1 ? 'TC' : 'TCs'} executed${rate === null ? '' : `, ${rate}% passed`}`,
      runs: (n: number, time: string) => `${n} ${n === 1 ? 'run' : 'runs'} in total · ${time} of testing`,
    },
  },
};

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The headline numbers, one per line, shared by the HTML file and the channel text. */
function headlines(r: WorkReport, lang: Lang): string[] {
  const t = TEXT[lang].line;
  const lines: string[] = [];
  if (r.tcsCreated !== null) lines.push(t.tcsCreated(r.tcsCreated));
  if (r.summary.cases > 0) lines.push(t.cases(r.summary.cases, r.summary.passRate));
  if (r.tickets.length > 0) lines.push(t.tickets(r.tickets.length, verdictCounts(r.tickets.map((x) => x.verdicts.at(-1)!))));
  if (r.smokes.length > 0) lines.push(t.smokes(r.smokes.length, verdictCounts(r.smokes.map((x) => x.verdict))));
  if (r.regressions.length > 0) lines.push(t.regressions(r.regressions.length, verdictCounts(r.regressions.map((x) => x.verdict))));
  if (r.summary.bugs > 0) lines.push(t.bugs(r.summary.bugs));
  if (r.summary.executions > 0) lines.push(t.runs(r.summary.executions, hours(r.summary.minutes, lang)));
  return lines;
}

/**
 * Short text for a team channel (Slack): *bold* title, one bullet per number and the tickets with
 * their final verdict. Plain text otherwise, so it also reads well in Teams or an email.
 */
export function workReportText(r: WorkReport, lang: Lang): string {
  const t = TEXT[lang];
  const head = `*${t.title} · ${capitalize(periodName(r.period, lang))}*${r.who ? ` (${r.who})` : ''}`;
  if (isEmptyReport(r)) return `${head}\n${t.empty}`;
  const lines = [head, ...headlines(r, lang).map((l) => `• ${l}`)];
  if (r.tickets.length > 0) {
    lines.push('', `*${t.tickets}*`);
    for (const x of r.tickets) {
      const history = x.verdicts.length > 1 ? ` (${x.verdicts.join(' → ')})` : '';
      lines.push(`• ${x.key}${x.title ? ` ${x.title}` : ''}: ${verdictText(x.verdicts.at(-1)!)}${history}`);
    }
  }
  const keyed = r.bugs.filter((b) => b.key);
  if (keyed.length > 0) lines.push('', `*${t.bugsTitle}*`, ...keyed.map((b) => `• ${b.key} ${b.title}${b.severity ? ` (${b.severity})` : ''}`));
  return lines.join('\n');
}

/** Text safe to put in HTML. */
export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Only http(s) links become links; anything else is shown as text. */
export const safeUrl = (url: string): string | null => (/^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : null);

const verdictClass = (v: Verdict): string =>
  v === 'GO' || v === 'PASSED' ? 'ok' : v === 'GO W/C' || v === 'PASSED W/F' ? 'warn' : 'bad';
const verdictTag = (v: Verdict): string => `<span class="v ${verdictClass(v)}">${esc(verdictText(v))}</span>`;
const num = (n: number | null): string => (n === null ? '–' : String(n));

/**
 * The report as a standalone HTML page: no scripts and nothing loaded from the network, so it opens
 * the same in any browser years from now, and prints cleanly to PDF.
 */
export function workReportHtml(r: WorkReport, lang: Lang, ticketBase = ''): string {
  const t = TEXT[lang];
  const period = capitalize(periodName(r.period, lang));
  const ticketLink = (key: string): string => {
    const url = ticketBase ? safeUrl(`${ticketBase}${key}`) : null;
    return url ? `<a href="${esc(url)}">${esc(key)}</a>` : esc(key);
  };
  const s = r.summary;
  const tiles = [
    [t.executions, String(s.executions)],
    ...(r.tcsCreated === null ? [] : [[t.tcsCreated, String(r.tcsCreated)]]),
    [t.cases, String(s.cases)],
    [t.passRate, s.passRate === null ? '–' : `${s.passRate}%`, s.passRate === null ? '' : `${s.passNumerator}/${s.passDenominator} ${t.basis[s.passRateBasis]}`],
    [t.bugs, String(s.bugs)],
    [t.time, hours(s.minutes, lang)],
  ];
  const table = (head: string[], rows: string[][]): string =>
    `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
      .map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`)
      .join('')}</tbody></table></div>`;
  const section = (title: string, count: number, body: string): string =>
    `<section><h2>${esc(title)} <span class="count">${count}</span></h2>${body}</section>`;

  const parts: string[] = [];
  if (isEmptyReport(r)) parts.push(`<p class="empty">${esc(t.empty)}</p>`);
  else {
    parts.push(
      `<section><h2>${esc(t.summary)}</h2><div class="tiles">${tiles
        .map(([label, value, sub]) => `<div class="tile"><div class="label">${esc(label!)}</div><div class="value">${esc(value!)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>`)
        .join('')}</div><ul class="lines">${headlines(r, lang).map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>`,
    );
    if (r.tickets.length > 0) {
      parts.push(section(t.tickets, r.tickets.length, table(
        [t.ticket, t.summaryCol, t.verdict, t.site, t.date],
        r.tickets.map((x) => [
          `<b>${ticketLink(x.key)}</b>`,
          `${esc(x.title)}${x.fullCoverage ? ` <span class="tag">${esc(t.full)}</span>` : ''}`,
          `${verdictTag(x.verdicts.at(-1)!)}${x.verdicts.length > 1 ? `<div class="sub">${esc(t.retests(x.verdicts.length))}: ${esc(x.verdicts.join(' → '))}</div>` : ''}`,
          esc(x.sites.join(', ')),
          esc(formatDmy(x.date, lang)),
        ]),
      )));
    }
    const suite = (title: string, items: ReportSuiteRun[], targetLabel: string): void => {
      if (items.length === 0) return;
      parts.push(section(title, items.length, table(
        [t.date, targetLabel, t.verdict, t.build, t.cases3],
        items.map((x) => {
          const url = safeUrl(x.target);
          return [
            esc(formatDmy(x.date, lang)),
            url ? `<a href="${esc(url)}">${esc(x.target)}</a>` : esc(x.target),
            verdictTag(x.verdict),
            esc(x.build || '–'),
            `${num(x.passed)} / ${num(x.failed)} / ${num(x.blocked)}`,
          ];
        }),
      )));
    };
    suite(t.smokes, r.smokes, t.site);
    suite(t.regressions, r.regressions, t.target);
    if (r.bugs.length > 0) {
      parts.push(section(t.bugsTitle, r.bugs.length, table(
        [t.key, t.summaryCol, t.severity, t.foundIn, t.date],
        r.bugs.map((b) => {
          const url = safeUrl(b.link);
          const key = b.key ? (url ? `<a href="${esc(url)}">${esc(b.key)}</a>` : ticketLink(b.key)) : `<span class="muted">${esc(t.noKey)}</span>`;
          return [`<b>${key}</b>`, esc(b.title), esc(b.severity || '–'), esc(b.foundIn), esc(formatDmy(b.date, lang))];
        }),
      )));
    }
    if (r.otherRuns.length > 0) {
      parts.push(section(t.other, r.otherRuns.reduce((n, x) => n + x.runs, 0), table(
        [t.type, t.runs, t.results],
        r.otherRuns.map((x) => [
          esc(x.type),
          String(x.runs),
          esc((Object.keys(x.results) as Result[]).filter((k) => x.results[k] > 0).map((k) => `${x.results[k]} ${t.result[k]}`).join(', ')),
        ]),
      )));
    }
  }

  const title = `${t.title} · ${period}${r.who ? ` · ${r.who}` : ''}`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { --fg: #1d2330; --muted: #5d6677; --line: #dfe3ea; --soft: #f4f6f9; --accent: #3b5bdb;
    --ok: #1c7c45; --ok-bg: #e5f5eb; --warn: #8a5a00; --warn-bg: #fff3d6; --bad: #b42318; --bad-bg: #fde8e6; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: var(--fg); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 980px; margin: 0 auto; padding: 32px 20px 48px; }
  header { border-bottom: 2px solid var(--fg); padding-bottom: 14px; margin-bottom: 8px; }
  .kicker { color: var(--accent); font-weight: 600; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
  h1 { font-size: 26px; margin: 4px 0 2px; }
  .meta { color: var(--muted); font-size: 13px; }
  h2 { font-size: 16px; margin: 28px 0 10px; }
  .count { color: var(--muted); font-weight: 500; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
  .tile { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: var(--soft); }
  .tile .label { color: var(--muted); font-size: 12px; }
  .tile .value { font-size: 22px; font-weight: 650; font-variant-numeric: tabular-nums; }
  .sub { color: var(--muted); font-size: 12px; }
  .lines { margin: 14px 0 0; padding-left: 20px; }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; color: var(--muted); font-weight: 600; border-bottom: 1px solid var(--fg); padding: 6px 8px; white-space: nowrap; }
  td { border-bottom: 1px solid var(--line); padding: 7px 8px; vertical-align: top; }
  a { color: var(--accent); text-decoration: none; }
  .v { display: inline-block; border-radius: 4px; padding: 1px 6px; font-weight: 600; font-size: 12px; white-space: nowrap; }
  .v.ok { color: var(--ok); background: var(--ok-bg); } .v.warn { color: var(--warn); background: var(--warn-bg); } .v.bad { color: var(--bad); background: var(--bad-bg); }
  .tag { display: inline-block; border: 1px solid var(--line); border-radius: 4px; padding: 0 5px; font-size: 11px; color: var(--muted); }
  .muted, .empty { color: var(--muted); }
  footer { margin-top: 32px; color: var(--muted); font-size: 12px; border-top: 1px solid var(--line); padding-top: 10px; }
  @media print { main { padding: 0; } section { break-inside: avoid; } a { color: inherit; } }
</style>
</head>
<body>
<main>
<header>
  <div class="kicker">${esc(t.title)}</div>
  <h1>${esc(period)}</h1>
  <div class="meta">${r.who ? `${esc(capitalize(t.of(r.who)))} · ` : ''}${esc(formatDmy(r.period.from, lang))} – ${esc(formatDmy(r.period.to, lang))}</div>
</header>
${parts.join('\n')}
<footer>${esc(t.note)}<br>${r.tcsCreated === null ? '' : `${esc(t.tcsNote)}<br>`}${esc(t.generated)} ${esc(dateTime(r.generatedAt, lang))} ${esc(t.with)} ${esc(r.appVersion)}</footer>
</main>
</body>
</html>
`;
}

/** GET /api/work-report: one period's report, ready to save and to paste. */
export interface WorkReportFile {
  /** File name to save it as (qa-report-2026-11.html). */
  name: string;
  period: ReportPeriod;
  /** "sprint 2026 Q4-6 (12/9-12/22)", "noviembre de 2026", "week of 11/30/2026 to 12/06/2026"… */
  label: string;
  empty: boolean;
  /** `tcsCreated` is null when Jira is not connected or could not say; `tcsExecuted` are the cases of the runs. */
  counts: { tcsCreated: number | null; tcsExecuted: number; tickets: number; smokes: number; regressions: number; bugs: number; runs: number };
  /** Why the created test cases are missing although Jira is connected; null otherwise. */
  jiraError: string | null;
  html: string;
  text: string;
}

/** GET /api/work-reports: the reports the app saved on its own, newest first. */
export interface SavedReportList {
  dir: string;
  items: Array<{ name: string; savedAt: number }>;
}
