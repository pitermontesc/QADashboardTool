import { dateTime } from './dates.js';
import { isSlow, perfChange, perfLimitMs } from './perf.js';
import { KIND_LABEL, PRIORITY_LABEL, perfPlan, perfWrites } from './scenarios.js';
import type { Lang, PerfCall, PerfCheck, PerfSite, Scenario } from './types.js';
import { esc } from './workReport.js';

/** Where each site of a check is, when the check did not say it (checks from before v1.44.0 ran on test). */
export const PERF_SITE_HOST: Record<PerfSite, string> = { test: 'test.alpinedatasolutions.com', stage: 'staging.alpinevm.com' };
export const PERF_SITE_LABEL: Record<PerfSite, string> = { test: 'Test', stage: 'Stage' };

/** What a check found that a developer should look at. */
export interface PerfFindings {
  /** Calls that failed at least once. */
  failing: PerfCall[];
  /** Calls that answered but went over the scenario's limit at least once. */
  slow: PerfCall[];
  /** Calls whose median is clearly slower than their baseline (see perfChange), in %. */
  slower: { call: PerfCall; change: number }[];
}

export function perfFindings(check: PerfCheck, limitMs: number): PerfFindings {
  return {
    failing: check.calls.filter((c) => c.failed > 0),
    slow: check.calls.filter((c) => isSlow(c, limitMs)),
    slower: check.calls.flatMap((call) => {
      const change = call.failed > 0 ? null : perfChange(call);
      return change !== null && change > 0 ? [{ call, change }] : [];
    }),
  };
}

export const hasFindings = (f: PerfFindings): boolean => f.failing.length + f.slow.length + f.slower.length > 0;

const TEXT = {
  es: {
    title: (scenario: string) => `Performance: ${scenario}`,
    fail: (n: number, of: number) => `${n} de ${of} ${of === 1 ? 'llamada falla' : n === 1 ? 'llamadas falla' : 'llamadas fallan'}`,
    slow: (n: number) => `${n} ${n === 1 ? 'pasa' : 'pasan'} del límite`,
    slower: (n: number) => `${n} más ${n === 1 ? 'lenta' : 'lentas'} que su referencia`,
    clean: 'sin observaciones',
    site: 'Sitio', checked: 'Comprobado', scenario: 'Escenario', script: 'Script', results: 'Resultados de JMeter',
    howChecked: (writes: boolean, n: number) => `1 usuario, ${writes ? 'una vez' : 'durante 1 minuto'} · ${n} ${n === 1 ? 'llamada' : 'llamadas'}`,
    limit: (ms: number) => `límite ${ms} ms`, sla: 'SLA',
    onMac: 'en la Mac de QA',
    findings: 'Observaciones',
    failingH: 'Llamadas que fallan', slowH: (ms: number) => `Llamadas que pasan del límite (${ms} ms)`, slowerH: 'Más lentas que su referencia',
    failed: (bad: number, n: number) => `falló ${bad} de ${n} ${n === 1 ? 'vez' : 'veces'}`,
    codes: 'HTTP', answer: 'primera respuesta',
    slowLine: (max: number, median: number) => `máximo ${max} ms · mediana ${median} ms`,
    slowerLine: (median: number, ref: number, p: number) => `mediana ${median} ms frente a ${ref} ms de referencia (+${p} %)`,
    user: 'Lo que hace el usuario', goal: 'Por qué importa', pre: 'Precondiciones', data: 'Datos de prueba',
    all: 'Todas las llamadas', call: 'Llamada', times: 'Veces', fails: 'Fallos', median: 'Mediana', max: 'Máximo', ref: 'Referencia', size: 'Tamaño',
    repro: 'Cómo repetirlo', reproText: 'En el repositorio avm-perf, con el usuario de prueba del sitio:',
    notes: 'Notas',
    note1: 'Es una comprobación con 1 usuario: pocas muestras por llamada y no es una prueba de carga. Los tiempos se midieron desde la Mac de QA.',
    noRef: 'Las referencias se midieron en Test, así que en Stage no hay con qué comparar.',
    writes: 'El escenario escribe: la comprobación lo hizo una vez y lo que creó o cambió se quedó en el sitio.',
  },
  en: {
    title: (scenario: string) => `Performance: ${scenario}`,
    fail: (n: number, of: number) => `${n} of ${of} ${of === 1 ? 'call' : 'calls'} ${n === 1 ? 'fails' : 'fail'}`,
    slow: (n: number) => `${n} over the limit`,
    slower: (n: number) => `${n} slower than ${n === 1 ? 'its baseline' : 'their baselines'}`,
    clean: 'no findings',
    site: 'Site', checked: 'Checked', scenario: 'Scenario', script: 'Script', results: 'JMeter results',
    howChecked: (writes: boolean, n: number) => `1 user, ${writes ? 'once' : 'for 1 minute'} · ${n} ${n === 1 ? 'call' : 'calls'}`,
    limit: (ms: number) => `limit ${ms} ms`, sla: 'SLA',
    onMac: 'on the QA\'s Mac',
    findings: 'Findings',
    failingH: 'Failing calls', slowH: (ms: number) => `Calls over the limit (${ms} ms)`, slowerH: 'Slower than their baseline',
    failed: (bad: number, n: number) => `failed ${bad} of ${n} ${n === 1 ? 'time' : 'times'}`,
    codes: 'HTTP', answer: 'first answer',
    slowLine: (max: number, median: number) => `max ${max} ms · median ${median} ms`,
    slowerLine: (median: number, ref: number, p: number) => `median ${median} ms against a ${ref} ms baseline (+${p}%)`,
    user: 'What the user does', goal: 'Why it matters', pre: 'Preconditions', data: 'Test data',
    all: 'All calls', call: 'Call', times: 'Times', fails: 'Failed', median: 'Median', max: 'Max', ref: 'Baseline', size: 'Size',
    repro: 'How to repeat it', reproText: 'In the avm-perf repository, with the site\'s test user:',
    notes: 'Notes',
    note1: 'This is a 1-user check: few samples per call, and not a load test. The times were measured from the QA\'s Mac.',
    noRef: 'The baselines were measured on Test, so on Stage there is nothing to compare with.',
    writes: 'The scenario writes: the check did it once, and what it created or changed stayed on the site.',
  },
};

export interface PerfReport {
  /** File name: 2026-12-23-1416-wo-list-stage.html. */
  name: string;
  title: string;
  /** One line: "2 of 14 calls fail · 1 over the limit". */
  summary: string;
  /** Plain text with Markdown marks, to paste in Jira or Slack. */
  text: string;
  /** The report's body, to copy with its format. */
  fragment: string;
  /** A whole page, to save as a file. */
  html: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const stamp = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
};

/** The report of a scenario's last check, for the developers. `scenario` comes already in `lang`. */
export function perfReport(scenario: Scenario, check: PerfCheck, lang: Lang): PerfReport {
  const t = TEXT[lang];
  const limitMs = perfLimitMs(scenario.sla);
  const f = perfFindings(check, limitMs);
  const site: PerfSite = check.site ?? 'test';
  const host = check.where || PERF_SITE_HOST[site];
  const writes = perfWrites(scenario);
  const plan = perfPlan(scenario) ?? check.plan;
  const parts = [
    f.failing.length ? t.fail(f.failing.length, check.calls.length) : '',
    f.slow.length ? t.slow(f.slow.length) : '',
    f.slower.length ? t.slower(f.slower.length) : '',
  ].filter(Boolean);
  const summary = parts.join(' · ') || t.clean;
  const title = t.title(scenario.title);
  const meta: [string, string][] = [
    [t.site, `${PERF_SITE_LABEL[site]} (${host})`],
    [t.checked, `${dateTime(check.finishedAt, lang)} · ${t.howChecked(writes, check.calls.length)}`],
    [t.scenario, [scenario.module, PRIORITY_LABEL[lang][scenario.priority], KIND_LABEL[lang][scenario.kind]].filter(Boolean).join(' · ')],
    [t.sla, `${scenario.sla || '—'} (${t.limit(limitMs)})`],
    [t.script, scenario.script || plan],
    ...(check.folder ? [[t.results, `performance/${check.folder} (${t.onMac})`] as [string, string]] : []),
  ];
  const command = `python3 tools/check.py ${plan}${writes ? ' --writes' : ''}${site === 'test' ? '' : ` --site ${site}`}`;
  const failLine = (c: PerfCall): string =>
    [t.failed(c.failed, c.times), c.codes?.length ? `${t.codes} ${c.codes.join(', ')}` : '', c.why ? `${t.answer}: ${c.why}` : ''].filter(Boolean).join(' · ');
  const notes = [t.note1, site !== 'test' ? t.noRef : '', writes ? t.writes : ''].filter(Boolean);
  const ref = (c: PerfCall): string => (site === 'test' && c.referenceMs !== null ? `${c.referenceMs} ms` : '—');

  // Plain text: Markdown marks, which Jira and Slack read.
  const text = [
    `**${title}** — ${summary}`,
    '',
    ...meta.map(([k, v]) => `- ${k}: ${v}`),
    '',
    ...(hasFindings(f)
      ? [
          `**${t.findings}**`,
          ...(f.failing.length ? ['', `${t.failingH}:`, ...f.failing.map((c) => `- \`${c.name}\` — ${failLine(c)}`)] : []),
          ...(f.slow.length ? ['', `${t.slowH(limitMs)}:`, ...f.slow.map((c) => `- \`${c.name}\` — ${t.slowLine(c.maxMs, c.medianMs)}`)] : []),
          ...(f.slower.length ? ['', `${t.slowerH}:`, ...f.slower.map(({ call: c, change }) => `- \`${c.name}\` — ${t.slowerLine(c.medianMs, c.referenceMs ?? 0, change)}`)] : []),
          '',
        ]
      : []),
    `**${t.user}**`,
    ...(scenario.goal ? [`${t.goal}: ${scenario.goal}`] : []),
    ...(scenario.preconditions ? [`${t.pre}: ${scenario.preconditions}`] : []),
    ...scenario.steps.map((s, i) => `${i + 1}. ${s}`),
    ...(scenario.testData ? [`${t.data}: ${scenario.testData}`] : []),
    '',
    `**${t.all}**`,
    `| ${t.call} | ${t.times} | ${t.fails} | ${t.median} | ${t.max} | ${t.ref} | ${t.size} |`,
    '|---|---|---|---|---|---|---|',
    ...check.calls.map((c) => `| \`${c.name}\` | ${c.times} | ${c.failed} | ${c.medianMs} ms | ${c.maxMs} ms | ${ref(c)} | ${c.kb} KB |`),
    '',
    `**${t.repro}**`,
    `${t.reproText} \`${command}\``,
    '',
    `**${t.notes}**`,
    ...notes.map((n) => `- ${n}`),
  ].join('\n');

  const li = (items: string[]): string => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
  const code = (s: string): string => `<code>${esc(s)}</code>`;
  const fragment = [
    `<h1>${esc(title)}</h1>`,
    `<p class="sum"><b>${esc(summary)}</b></p>`,
    `<table class="meta">${meta.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`,
    ...(hasFindings(f)
      ? [
          `<h2>${esc(t.findings)}</h2>`,
          ...(f.failing.length ? [`<h3>${esc(t.failingH)}</h3>`, li(f.failing.map((c) => `${code(c.name)} — ${esc(failLine(c))}`))] : []),
          ...(f.slow.length ? [`<h3>${esc(t.slowH(limitMs))}</h3>`, li(f.slow.map((c) => `${code(c.name)} — ${esc(t.slowLine(c.maxMs, c.medianMs))}`))] : []),
          ...(f.slower.length ? [`<h3>${esc(t.slowerH)}</h3>`, li(f.slower.map(({ call: c, change }) => `${code(c.name)} — ${esc(t.slowerLine(c.medianMs, c.referenceMs ?? 0, change))}`))] : []),
        ]
      : []),
    `<h2>${esc(t.user)}</h2>`,
    ...(scenario.goal ? [`<p><b>${esc(t.goal)}:</b> ${esc(scenario.goal)}</p>`] : []),
    ...(scenario.preconditions ? [`<p><b>${esc(t.pre)}:</b> ${esc(scenario.preconditions)}</p>`] : []),
    ...(scenario.steps.length ? [`<ol>${scenario.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`] : []),
    ...(scenario.testData ? [`<p><b>${esc(t.data)}:</b> ${esc(scenario.testData)}</p>`] : []),
    `<h2>${esc(t.all)}</h2>`,
    `<table class="calls"><thead><tr>${[t.call, t.times, t.fails, t.median, t.max, t.ref, t.size].map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>`,
    ...check.calls.map((c) => `<tr${c.failed > 0 ? ' class="bad"' : isSlow(c, limitMs) ? ' class="warn"' : ''}><td>${code(c.name)}</td><td>${c.times}</td><td>${c.failed}</td><td>${c.medianMs} ms</td><td>${c.maxMs} ms</td><td>${esc(ref(c))}</td><td>${c.kb} KB</td></tr>`),
    '</tbody></table>',
    `<h2>${esc(t.repro)}</h2>`,
    `<p>${esc(t.reproText)} ${code(command)}</p>`,
    `<h2>${esc(t.notes)}</h2>`,
    li(notes.map(esc)),
  ].join('\n');

  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
body{font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#161a23;background:#fff;max-width:960px;margin:32px auto;padding:0 20px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}h3{font-size:15px;margin:16px 0 6px}
.sum{color:#c2412f;margin:0 0 16px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #e2e5ec;vertical-align:top}
.meta th{width:170px;color:#5b6475;font-weight:600}.calls th{background:#f5f6f9}tr.bad td{background:#fdecea}tr.warn td{background:#fff6e0}
code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;background:#f1f3f7;padding:1px 5px;border-radius:4px;overflow-wrap:anywhere}
@media (prefers-color-scheme:dark){body{background:#111318;color:#e6e8ee}th,td{border-color:#2a2f3a}.meta th{color:#9aa3b2}.calls th{background:#1a1d24}code{background:#1f232c}tr.bad td{background:#3a1d1a}tr.warn td{background:#3a311a}.sum{color:#f08a7a}}
</style></head><body>
${fragment}
</body></html>
`;
  return { name: `${stamp(check.finishedAt)}-${plan}${site === 'test' ? '' : `-${site}`}.html`, title, summary, text, fragment, html };
}
