import { useEffect, useState } from 'react';
import { LANGUAGES, type Lang } from '../../shared/types';
import type { ReportSpan, SavedReportList, WorkReportFile } from '../../shared/workReport';
import { api } from '../api';
import { copyText } from '../clipboard';
import { download } from '../exporters';
import { useLang, useText } from '../i18n';

/** The periods offered: this and the last week, this and the last month. */
const CHOICES: ReadonlyArray<{ span: ReportSpan; back: number }> = [
  { span: 'week', back: 0 },
  { span: 'week', back: 1 },
  { span: 'month', back: 0 },
  { span: 'month', back: 1 },
];

const TEXT = {
  es: {
    title: 'Informe de trabajo',
    hint: 'Lo que probaste en una semana o un mes: tickets validados con su veredicto, smokes, regresiones, bugs reportados y los números de todas tus ejecuciones. Guárdalo como registro o pega el resumen en el canal del equipo.',
    choice: (c: { span: ReportSpan; back: number }): string =>
      c.span === 'week' ? (c.back === 0 ? 'Esta semana' : 'Semana pasada') : c.back === 0 ? 'Este mes' : 'Mes pasado',
    period: 'Período',
    language: 'Idioma del informe',
    langName: { es: 'Español', en: 'English' } as Record<Lang, string>,
    save: 'Guardar informe (HTML)',
    copy: 'Copiar resumen para Slack',
    copied: 'Resumen copiado: pégalo en el canal',
    copyFailed: 'No se pudo copiar al portapapeles',
    saved: (name: string) => `Informe guardado: ${name}`,
    loading: 'Preparando el informe…',
    empty: 'No hay ejecuciones en este período.',
    counts: (c: WorkReportFile['counts']) =>
      [
        `${c.tickets} ${c.tickets === 1 ? 'ticket' : 'tickets'}`,
        `${c.smokes} ${c.smokes === 1 ? 'smoke' : 'smokes'}`,
        `${c.regressions} ${c.regressions === 1 ? 'regresión' : 'regresiones'}`,
        `${c.bugs} ${c.bugs === 1 ? 'bug' : 'bugs'}`,
        `${c.runs} ${c.runs === 1 ? 'ejecución' : 'ejecuciones'}`,
      ].join(' · '),
    auto: 'Copias automáticas',
    autoHint: 'Cuando termina una semana o un mes en que probaste algo, la app guarda su informe sola, una vez, en esta carpeta.',
    none: 'Todavía no hay: la primera se guarda al terminar esta semana.',
    folder: 'Carpeta',
  },
  en: {
    title: 'Work report',
    hint: 'What you tested in a week or a month: validated tickets with their verdict, smoke tests, regressions, reported bugs and the numbers of all your runs. Keep it as a record or paste the summary in the team channel.',
    choice: (c: { span: ReportSpan; back: number }): string =>
      c.span === 'week' ? (c.back === 0 ? 'This week' : 'Last week') : c.back === 0 ? 'This month' : 'Last month',
    period: 'Period',
    language: 'Report language',
    langName: { es: 'Español', en: 'English' } as Record<Lang, string>,
    save: 'Save report (HTML)',
    copy: 'Copy summary for Slack',
    copied: 'Summary copied: paste it in the channel',
    copyFailed: 'Could not copy to the clipboard',
    saved: (name: string) => `Report saved: ${name}`,
    loading: 'Preparing the report…',
    empty: 'No runs in this period.',
    counts: (c: WorkReportFile['counts']) =>
      [
        `${c.tickets} ${c.tickets === 1 ? 'ticket' : 'tickets'}`,
        `${c.smokes} ${c.smokes === 1 ? 'smoke' : 'smokes'}`,
        `${c.regressions} ${c.regressions === 1 ? 'regression' : 'regressions'}`,
        `${c.bugs} ${c.bugs === 1 ? 'bug' : 'bugs'}`,
        `${c.runs} ${c.runs === 1 ? 'run' : 'runs'}`,
      ].join(' · '),
    auto: 'Automatic copies',
    autoHint: 'When a week or a month in which you tested something ends, the app keeps its report on its own, once, in this folder.',
    none: 'None yet: the first one is kept when this week ends.',
    folder: 'Folder',
  },
};

interface WorkReportCardProps {
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A week's or a month's work report: save it as a file or copy its summary for the team channel. */
export function WorkReportCard({ onNotice, onError }: WorkReportCardProps) {
  const appLang = useLang();
  const t = useText(TEXT);
  const [choice, setChoice] = useState(0);
  const [lang, setLang] = useState<Lang>(appLang);
  const [loaded, setLoaded] = useState<{ key: string; file: WorkReportFile } | null>(null);
  const [saved, setSaved] = useState<SavedReportList | null>(null);

  const { span, back } = CHOICES[choice]!;
  const key = `${span}:${back}:${lang}`;
  // Only the report of the period and language shown counts: while another one loads, the buttons wait.
  const report = loaded?.key === key ? loaded.file : null;
  useEffect(() => {
    let current = true;
    api.workReport(span, back, lang).then(
      (file) => { if (current) setLoaded({ key: `${span}:${back}:${lang}`, file }); },
      (error: unknown) => { if (current) onError(errorText(error)); },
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
          {CHOICES.map((c, i) => (
            <button key={`${c.span}-${c.back}`} className={i === choice ? 'on' : ''} aria-pressed={i === choice} onClick={() => setChoice(i)}>
              {t.choice(c)}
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
        {!report ? t.loading : <><strong>{report.label.charAt(0).toUpperCase() + report.label.slice(1)}</strong> · {report.empty ? t.empty : t.counts(report.counts)}</>}
      </p>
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
