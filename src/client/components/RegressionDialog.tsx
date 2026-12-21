import { useState, type FormEvent } from 'react';
import { isTestRunRef, regressionCommand } from '../../shared/orchestrator';
import type { QaConfig } from '../../shared/types';
import { Icon } from './icons';
import { useModalDialog } from './ui';
import { useText } from '../i18n';

const TEXT = {
  es: {
    title: 'Ejecutar regresión', sub: (site: string) => `Corre Claude Code en segundo plano con el skill de regresión contra ${site}.`, close: 'Cerrar',
    run: 'Test run', optional: '(opcional)', placeholder: (host: string) => `https://app.${host}/projects/…/launch/… o #b333fb92`,
    emptyHint: 'Sin test run, se creará uno nuevo en testomat.io con todos los casos de la suite de regresión (más de 1,000). Para continuar uno que ya existe, pega su link o su ID.',
    emptyDryHint: 'Sin test run, el modo prueba lee el run de regresión más reciente y no crea ninguno. Si no hay ninguno, reporta BLOCKED.',
    givenHint: 'Se usará este test run; no se creará otro.',
    invalid: (hosts: string) => `Pega el link del test run (${hosts}) o su ID (p. ej. #b333fb92).`,
    cancel: 'Cancelar', opening: 'Iniciando…', open: 'Ejecutar', openDry: 'Ejecutar en modo prueba',
    dryRun: 'Modo prueba: solo lectura en Jira y testomat.io',
    dryRunHint: 'Valida los casos en el navegador como siempre, pero no crea el epic, las tareas, los bugs ni el comentario en Jira, y no crea test runs ni marca resultados en testomat.io. El reporte queda en el dashboard y dice qué habría creado.',
  },
  en: {
    title: 'Run regression', sub: (site: string) => `Runs Claude Code in the background with the regression skill against ${site}.`, close: 'Close',
    run: 'Test run', optional: '(optional)', placeholder: (host: string) => `https://app.${host}/projects/…/launch/… or #b333fb92`,
    emptyHint: 'Without a test run, a new one is created in testomat.io with every case of the regression suite (more than 1,000). To continue an existing one, paste its link or its ID.',
    emptyDryHint: 'Without a test run, test mode reads the most recent regression run and creates none. If there is none, it reports BLOCKED.',
    givenHint: 'This test run will be used; no other is created.',
    invalid: (hosts: string) => `Paste the test run link (${hosts}) or its ID (e.g. #b333fb92).`,
    cancel: 'Cancel', opening: 'Starting…', open: 'Run', openDry: 'Run in test mode',
    dryRun: 'Test mode: read-only in Jira and testomat.io',
    dryRunHint: 'Validates the test cases in the browser as usual, but does not create the epic, tasks, bugs or comment in Jira, and does not create test runs or mark results in testomat.io. The report stays in the dashboard and says what it would have created.',
  },
};

interface RegressionDialogProps {
  qa: QaConfig;
  onLaunch: (run: string, dryRun: boolean) => Promise<boolean>;
  onClose: () => void;
}

/** Asks for the test run (a link on the configured domains, or an ID) and launches the regression runner. */
export function RegressionDialog({ qa, onLaunch, onClose }: RegressionDialogProps) {
  const t = useText(TEXT);
  const dialog = useModalDialog();
  const [run, setRun] = useState('');
  const [dryRun, setDryRun] = useState(false);
  const [launching, setLaunching] = useState(false);
  const value = run.trim();
  const valid = isTestRunRef(value, qa.testRunHosts);
  // The site configured in Settings ("The regression runs on"), e.g. "STG (staging.alpinevm.com)".
  const site = qa.sites.find((s) => s.id === qa.regressionSiteId);
  const host = site ? site.url.replace(/^https?:\/\//i, '').replace(/\/.*$/, '') : '';
  const siteLabel = site ? (host ? `${site.name || site.id} (${host})` : site.name || site.id) : qa.regressionSiteId;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!valid || launching) return;
    setLaunching(true);
    if (await onLaunch(value, dryRun)) onClose();
    else setLaunching(false);
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="regression-title" className="narrow">
      <form onSubmit={submit}>
        <div className="dialog-head">
          <div>
            <h2 id="regression-title">{t.title}</h2>
            <p className="hint wrap">{t.sub(siteLabel)}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <label className="f">
          {t.run} <span className="hint">{t.optional}</span>
          <input
            autoFocus
            placeholder={t.placeholder(qa.testRunHosts[0] ?? 'testomat.io')}
            value={run}
            onChange={(e) => setRun(e.target.value)}
            aria-invalid={!valid}
          />
        </label>
        {!valid ? (
          <p className="hint text-bad">{t.invalid(qa.testRunHosts.join(', '))}</p>
        ) : value ? (
          <p className="hint">{t.givenHint}</p>
        ) : dryRun ? (
          <p className="hint">{t.emptyDryHint}</p>
        ) : (
          <p className="hint text-warn">{t.emptyHint}</p>
        )}

        <label className="check">
          <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
          <span>
            {t.dryRun}
            <span className="hint">{t.dryRunHint}</span>
          </span>
        </label>

        <p className="hint cmd-preview">
          <code>{regressionCommand(value, qa, dryRun)}</code>
        </p>

        <div className="actions">
          <div className="spacer" />
          <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="btn primary" disabled={!valid || launching}>
            <Icon name="play" /> {launching ? t.opening : dryRun ? t.openDry : t.open}
          </button>
        </div>
      </form>
    </dialog>
  );
}
