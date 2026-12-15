import { useEffect, useState } from 'react';
import { LANGUAGES, type Lang } from '../../shared/types';
import type { ReportSpan, SavedReportList, WorkReportFile } from '../../shared/workReport';
import { api } from '../api';
import { copyText } from '../clipboard';
import { download } from '../exporters';
import { useLang, useText } from '../i18n';

interface Choice { span: ReportSpan; back: number }

/** The periods offered: this and the last sprint (with a Jira board), week and month. */
const SPRINTS: readonly Choice[] = [{ span: 'sprint', back: 0 }, { span: 'sprint', back: 1 }];
const CALENDAR: readonly Choice[] = [
  { span: 'week', back: 0 },
  { span: 'week', back: 1 },
  { span: 'month', back: 0 },
  { span: 'month', back: 1 },
];

const TEXT = {
  es: {
    title: 'Informe de trabajo',
    hint: 'Lo que hiciste en un sprint, una semana o un mes: TCs creados y ejecutados, tickets validados con su veredicto, smokes, regresiones, bugs reportados y los números de todas tus ejecuciones. Guárdalo como registro o pega el resumen en el canal del equipo.',
    choice: { sprint: ['Este sprint', 'Sprint pasado'], week: ['Esta semana', 'Semana pasada'], month: ['Este mes', 'Mes pasado'] } as Record<ReportSpan, string[]>,
    period: 'Período',
    language: 'Idioma del informe',
    langName: { es: 'Español', en: 'English' } as Record<Lang, string>,
    save: 'Guardar informe (HTML)',
    copy: 'Copiar resumen para Slack',
    copied: 'Resumen copiado: pégalo en el canal',
    copyFailed: 'No se pudo copiar al portapapeles',
    saved: (name: string) => `Informe guardado: ${name}`,
    loading: 'Preparando el informe…',
    failed: 'No se pudo preparar el informe.',
    noTcs: (why: string) => `Sin los TCs creados: ${why}`,
    empty: 'No hay ejecuciones en este período.',
    counts: (c: WorkReportFile['counts']) =>
      [
        ...(c.tcsCreated === null ? [] : [`${c.tcsCreated} ${c.tcsCreated === 1 ? 'TC creado' : 'TCs creados'}`]),
        `${c.tcsExecuted} ${c.tcsExecuted === 1 ? 'TC ejecutado' : 'TCs ejecutados'}`,
        `${c.tickets} ${c.tickets === 1 ? 'ticket' : 'tickets'}`,
        `${c.smokes} ${c.smokes === 1 ? 'smoke' : 'smokes'}`,
        `${c.regressions} ${c.regressions === 1 ? 'regresión' : 'regresiones'}`,
        `${c.bugs} ${c.bugs === 1 ? 'bug' : 'bugs'}`,
        `${c.runs} ${c.runs === 1 ? 'ejecución' : 'ejecuciones'}`,
      ].join(' · '),
    auto: 'Copias automáticas',
    autoHint: 'Cuando termina un sprint, una semana o un mes en que hiciste algo, la app guarda su informe sola, una vez, en esta carpeta.',
    none: 'Todavía no hay: la primera se guarda al terminar esta semana.',
    folder: 'Carpeta',
  },
  en: {
    title: 'Work report',
    hint: 'What you did in a sprint, a week or a month: TCs created and executed, validated tickets with their verdict, smoke tests, regressions, reported bugs and the numbers of all your runs. Keep it as a record or paste the summary in the team channel.',
    choice: { sprint: ['This sprint', 'Last sprint'], week: ['This week', 'Last week'], month: ['This month', 'Last month'] } as Record<ReportSpan, string[]>,
    period: 'Period',
    language: 'Report language',
    langName: { es: 'Español', en: 'English' } as Record<Lang, string>,
    save: 'Save report (HTML)',
    copy: 'Copy summary for Slack',
    copied: 'Summary copied: paste it in the channel',
    copyFailed: 'Could not copy to the clipboard',
    saved: (name: string) => `Report saved: ${name}`,
    loading: 'Preparing the report…',
    failed: 'The report could not be prepared.',
    noTcs: (why: string) => `Without the TCs created: ${why}`,
    empty: 'No runs in this period.',
    counts: (c: WorkReportFile['counts']) =>
      [
        ...(c.tcsCreated === null ? [] : [`${c.tcsCreated} ${c.tcsCreated === 1 ? 'TC' : 'TCs'} created`]),
        `${c.tcsExecuted} ${c.tcsExecuted === 1 ? 'TC' : 'TCs'} executed`,
        `${c.tickets} ${c.tickets === 1 ? 'ticket' : 'tickets'}`,
        `${c.smokes} ${c.smokes === 1 ? 'smoke' : 'smokes'}`,
        `${c.regressions} ${c.regressions === 1 ? 'regression' : 'regressions'}`,
        `${c.bugs} ${c.bugs === 1 ? 'bug' : 'bugs'}`,
        `${c.runs} ${c.runs === 1 ? 'run' : 'runs'}`,
      ].join(' · '),
    auto: 'Automatic copies',
    autoHint: 'When a sprint, a week or a month in which you did something ends, the app keeps its report on its own, once, in this folder.',
    none: 'None yet: the first one is kept when this week ends.',
    folder: 'Folder',
  },
};

interface WorkReportCardProps {
  /** Jira is connected with a board, which gives the sprints. */
  bySprint: boolean;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A sprint's, a week's or a month's work report: save it as a file or copy its summary for the team channel. */
export function WorkReportCard({ bySprint, onNotice, onError }: WorkReportCardProps) {
  const appLang = useLang();
  const t = useText(TEXT);
  const choices = bySprint ? [...SPRINTS, ...CALENDAR] : CALENDAR;
  // The first one offered (this sprint, or this week without a board) until another is picked.
  const [picked, setPicked] = useState<Choice | null>(null);
  const { span, back } = choices.find((c) => c.span === picked?.span && c.back === picked.back) ?? choices[0]!;
  const [lang, setLang] = useState<Lang>(appLang);
  const [loaded, setLoaded] = useState<{ key: string; file: WorkReportFile } | null>(null);
  const [failed, setFailed] = useState('');
  const [saved, setSaved] = useState<SavedReportList | null>(null);

  const key = `${span}:${back}:${lang}`;
  // Only the report of the period and language shown counts: while another one loads, the buttons wait.
  const report = loaded?.key === key ? loaded.file : null;
  useEffect(() => {
    let current = true;
    api.workReport(span, back, lang).then(
      (file) => { if (current) setLoaded({ key: `${span}:${back}:${lang}`, file }); },
      (error: unknown) => {
        if (!current) return;
        setFailed(`${span}:${back}:${lang}`);
        onError(errorText(error));
      },
    );
    return () => { current = false; };
  }, [span, back, lang, onError]);
  useEffect(() => {
    api.savedReports().then(setSaved, () => setSaved(null));
  }, []);

  const save = (): void => {
    if (!report) return;
    download(report.name, report.html, 'text/html');
    onNotice(t.saved(report.name));
  };

  const copy = async (): Promise<void> => {
    if (!report) return;
    if (await copyText(report.text)) onNotice(t.copied);
    else onError(t.copyFailed);
  };

  return (
    <div className="card">
      <h3>{t.title}</h3>
      <p className="hint">{t.hint}</p>
      <div className="row" style={{ margin: 0, flexWrap: 'wrap', gap: 8 }}>
        <div className="seg" role="group" aria-label={t.period}>
          {choices.map((c) => (
            <button key={`${c.span}-${c.back}`} className={c.span === span && c.back === back ? 'on' : ''} aria-pressed={c.span === span && c.back === back} onClick={() => setPicked(c)}>
              {t.choice[c.span][c.back]}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label={t.language}>
          {LANGUAGES.map((l) => (
            <button key={l} className={l === lang ? 'on' : ''} aria-pressed={l === lang} onClick={() => setLang(l)}>
              {t.langName[l]}
            </button>
          ))}
        </div>
      </div>
      <p className="hint" aria-live="polite">
        {!report ? (failed === key ? t.failed : t.loading) : <><strong>{report.label.charAt(0).toUpperCase() + report.label.slice(1)}</strong> · {report.empty ? t.empty : t.counts(report.counts)}</>}
      </p>
      {report?.jiraError && <p className="hint">{t.noTcs(report.jiraError)}</p>}
      <div className="row" style={{ margin: 0 }}>
        <button className="btn" disabled={!report} onClick={save}>{t.save}</button>
        <button className="btn" disabled={!report} onClick={() => void copy()}>{t.copy}</button>
      </div>
      <div className="backups">
        <h4>{t.auto}</h4>
        <p className="hint">{t.autoHint}</p>
        {saved && saved.items.length === 0 && <p className="hint">{t.none}</p>}
        {saved && saved.items.length > 0 && (
          <ul className="backup-list" aria-label={t.auto}>
            {saved.items.slice(0, 5).map((item) => (
              <li key={item.name} className="backup-row"><div className="backup-main"><code>{item.name}</code></div></li>
            ))}
          </ul>
        )}
        {saved && <p className="hint path">{t.folder}: <code>{saved.dir}</code></p>}
      </div>
    </div>
  );
}
