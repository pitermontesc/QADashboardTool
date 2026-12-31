import { useEffect, useState, type FormEvent } from 'react';
import { APPROVAL_TEXT_MAX, MIN_QA_PLUGIN, orchestratorCommand } from '../../shared/orchestrator';
import { APPROVAL_DATA, type ApprovalData, type ApprovalDefaults, type JiraTicket, type QaConfig, type QaPerson, type QaSite, type SetupState, type TesterApprovals } from '../../shared/types';
import { api } from '../api';
import { useText } from '../i18n';
import { Icon } from './icons';
import { PersonPicker } from './PersonPicker';
import { useModalDialog } from './ui';

const TEXT = {
  es: {
    legend: 'Cambios de datos que el orquestador puede hacer en el sitio',
    legendHint: 'Son tus respuestas a sus preguntas: corre sin supervisión y no puede preguntarte. Lo que no marques queda prohibido, y los flujos que lo necesiten quedan BLOCKED con el paso para desbloquearlos.',
    data: {
      create: 'Crear datos de prueba con prefijo PIT (WOs, servicios, POs, partes, sources…)',
      receive: 'Recibir POs PIT',
      close: 'Cerrar WOs y POs PIT (nunca enviar email ni imprimir)',
      massUpload: 'Usar mass upload con archivos PIT',
      setting: 'Cambiar un ajuste de shop o sitio en UN solo shop y restaurarlo al terminar',
    } as Record<ApprovalData, string>,
    settingNote: 'Qué ajuste (opcional)', settingPh: 'p. ej. Require Reason for Repair on Service Lines, Soar Transport',
    other: 'Otro (opcional)', otherPh: 'p. ej. Move to External Work en la WO PIT W9256727',
    cleanHint: (max: number) => `Hasta ${max} caracteres; comillas, corchetes y punto y coma se quitan.`,
    chromeHint: 'No hace falta confirmar que Chrome está libre: la app corre una ejecución a la vez por sitio, y si el sitio está ocupado esta espera en la cola.',
  },
  en: {
    legend: 'Data changes the orchestrator may make on the site',
    legendHint: 'These are your answers to its questions: it runs unattended and cannot ask you. Anything you leave unchecked stays forbidden, and the flows that need it end BLOCKED with the step to unblock them.',
    data: {
      create: 'Create PIT-prefixed test data (WOs, services, POs, parts, sources…)',
      receive: 'Receive PIT POs',
      close: 'Close PIT WOs and POs (never email or print)',
      massUpload: 'Use mass upload with PIT files',
      setting: 'Change a shop or site setting in ONE shop and restore it afterwards',
    } as Record<ApprovalData, string>,
    settingNote: 'Which setting (optional)', settingPh: 'e.g. Require Reason for Repair on Service Lines, Soar Transport',
    other: 'Other (optional)', otherPh: 'e.g. Move to External Work on PIT WO W9256727',
    cleanHint: (max: number) => `Up to ${max} characters; quotes, brackets and semicolons are removed.`,
    chromeHint: 'No need to confirm that Chrome is free: the app runs one run at a time per site, and if the site is busy this one waits in the queue.',
  },
};

/** The data changes, the setting note and "other": the part of the approvals the single and "Validate all" dialogs share. */
export function ApprovalFields({ value, onChange, queueHint = false }: { value: ApprovalDefaults; onChange: (next: ApprovalDefaults) => void; queueHint?: boolean }) {
  const t = useText(TEXT);
  const toggle = (item: ApprovalData): void => {
    const data = value.data.includes(item) ? value.data.filter((d) => d !== item) : APPROVAL_DATA.filter((d) => d === item || value.data.includes(d));
    onChange({ ...value, data });
  };
  return (
    <div className="approvals">
      <fieldset>
        <legend>{t.legend}</legend>
        <p className="hint wrap">{t.legendHint}</p>
        {APPROVAL_DATA.map((item) => (
          <label key={item} className="check">
            <input type="checkbox" checked={value.data.includes(item)} onChange={() => toggle(item)} />
            <span>{t.data[item]}</span>
          </label>
        ))}
        {value.data.includes('setting') && (
          <label className="f">
            {t.settingNote}
            <input value={value.settingNote} maxLength={APPROVAL_TEXT_MAX} placeholder={t.settingPh} onChange={(e) => onChange({ ...value, settingNote: e.target.value })} />
          </label>
        )}
        <label className="f">
          {t.other}
          <input value={value.other} maxLength={APPROVAL_TEXT_MAX} placeholder={t.otherPh} onChange={(e) => onChange({ ...value, other: e.target.value })} />
        </label>
        <p className="hint">{t.cleanHint(APPROVAL_TEXT_MAX)}</p>
      </fieldset>
      {queueHint && <p className="hint wrap">{t.chromeHint}</p>}
    </div>
  );
}

/** The plugin is older than the app needs: it will not read the approvals. */
export function PluginWarning({ setup }: { setup: SetupState | null }) {
  const t = useText({
    es: { old: (v: string) => `Tu plugin avm-qa-skills es ${v}: el orquestador lee estas aprobaciones desde la ${MIN_QA_PLUGIN}. Actualízalo (Tipos y ajustes → Preparar esta Mac).` },
    en: { old: (v: string) => `Your avm-qa-skills plugin is ${v}: the orchestrator reads these approvals from ${MIN_QA_PLUGIN} on. Update it (Types & settings → Set up this Mac).` },
  });
  const plugin = setup?.checks.find((c) => c.id === 'plugin');
  if (plugin?.status !== 'invalid') return null;
  return <p className="callout warn approvals-old" role="note"><Icon name="alert" size={14} /> {t.old(plugin.detail)}</p>;
}

const DIALOG_TEXT = {
  es: {
    title: (key: string) => `Antes de lanzar el orquestador en ${key}`,
    titleFull: (key: string) => `Antes de lanzar la cobertura completa en ${key}`,
    sub: 'Lo que respondes viaja en el prompt: el orquestador corre solo y no vuelve a preguntarlo.',
    remember: 'Se guardan: desde ahora ▷ Ejecutar lanza directo con ellas, y el developer sale de Jira en cada ticket. Para cambiarlas, usa ⚙ en la tarjeta del ticket.',
    full: 'Cobertura completa',
    fullHint: 'Todos los agentes del orquestador aunque el ticket sea chico. Tarda más y usa más tokens.',
    dev: 'Devolver el ticket a',
    devFrom: { assignee: 'Su asignado actual en Jira.', changelog: 'A quien se lo quitaron al asignártelo (historial de Jira).', none: 'Jira no muestra a nadie: el orquestador lo busca en el historial.' },
    devLoading: 'Buscando en Jira a quién devolverlo…',
    devFailed: 'No se pudo leer de Jira: el orquestador lo busca en el historial, o elígelo tú.',
    devOffline: 'Sin Jira conectado, el orquestador lo busca en el historial del ticket.',
    devUse: 'También recibe los bugs de PASSED W/F.',
    prompt: 'Lo que recibe Claude', cancel: 'Cancelar', launch: 'Lanzar', launching: 'Lanzando…', close: 'Cerrar',
  },
  en: {
    title: (key: string) => `Before launching the orchestrator on ${key}`,
    titleFull: (key: string) => `Before launching full coverage on ${key}`,
    sub: 'What you answer travels in the prompt: the orchestrator runs on its own and does not ask again.',
    remember: 'They are saved: from now on ▷ Run launches with them directly, and the developer comes from Jira for each ticket. To change them, use ⚙ on the ticket card.',
    full: 'Full coverage',
    fullHint: 'Every orchestrator agent even on a small ticket. It takes longer and uses more tokens.',
    dev: 'Return the ticket to',
    devFrom: { assignee: 'Its current assignee in Jira.', changelog: 'Who it was taken from when it was assigned to you (Jira history).', none: 'Jira shows nobody: the orchestrator looks it up in the history.' },
    devLoading: 'Looking up in Jira who to return it to…',
    devFailed: 'Could not read it from Jira: the orchestrator looks it up in the history, or choose one.',
    devOffline: 'Without Jira connected, the orchestrator looks it up in the ticket history.',
    devUse: 'They also get the PASSED W/F bugs.',
    prompt: 'What Claude receives', cancel: 'Cancel', launch: 'Launch', launching: 'Launching…', close: 'Close',
  },
};

interface LaunchApprovalsDialogProps {
  ticket: JiraTicket;
  site: QaSite;
  qa: QaConfig;
  fullCoverage: boolean;
  defaults: ApprovalDefaults;
  jiraConnected: boolean;
  setup: SetupState | null;
  onLaunch: (approvals: TesterApprovals, fullCoverage: boolean) => Promise<boolean>;
  onClose: () => void;
  onError: (error: unknown) => void;
}

/** Asks for the approvals of one orchestrator run before it is launched. */
export function LaunchApprovalsDialog({ ticket, site, qa, fullCoverage, defaults, jiraConnected, setup, onLaunch, onClose, onError }: LaunchApprovalsDialogProps) {
  const t = useText(DIALOG_TEXT);
  const dialog = useModalDialog();
  const [value, setValue] = useState<ApprovalDefaults>(defaults);
  const [dev, setDev] = useState<QaPerson | null>(null);
  const [devState, setDevState] = useState<'loading' | 'assignee' | 'changelog' | 'none' | 'failed' | 'chosen' | 'offline'>(jiraConnected ? 'loading' : 'offline');
  const [launching, setLaunching] = useState(false);
  const [full, setFull] = useState(fullCoverage);

  useEffect(() => {
    if (!jiraConnected) return;
    let alive = true;
    api.ticketDeveloper(ticket.key).then(
      (found) => {
        if (!alive) return;
        // The tester may have chosen one already while Jira answered.
        setDev((current) => current ?? found.dev);
        setDevState((current) => (current === 'chosen' ? current : found.source));
      },
      () => alive && setDevState((current) => (current === 'chosen' ? current : 'failed')),
    );
    return () => {
      alive = false;
    };
  }, [ticket.key, jiraConnected]);

  const approvals: TesterApprovals = { ...value, dev };
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (launching) return;
    setLaunching(true);
    if (await onLaunch(approvals, full)) onClose();
    else setLaunching(false);
  };
  const devHint =
    devState === 'loading' ? t.devLoading
    : devState === 'failed' ? t.devFailed
    : devState === 'offline' ? t.devOffline
    : devState === 'chosen' ? t.devUse
    : `${t.devFrom[devState]} ${t.devUse}`;

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="approvals-title" className="narrow">
      <form onSubmit={(e) => void submit(e)}>
        <div className="dialog-head">
          <div>
            <h2 id="approvals-title">{full ? t.titleFull(ticket.key) : t.title(ticket.key)}</h2>
            <p className="hint wrap">{ticket.summary}</p>
            <p className="hint wrap">{t.sub}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <ApprovalFields value={value} onChange={setValue} />

        <PersonPicker
          label={t.dev}
          person={dev}
          canSearch={jiraConnected}
          onError={onError}
          hint={devHint}
          onChange={(person) => {
            setDev(person);
            setDevState('chosen');
          }}
        />

        <label className="check approvals-full">
          <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
          <span>{t.full}<span className="hint">{t.fullHint}</span></span>
        </label>

        <p className="hint wrap">{t.remember}</p>

        <PluginWarning setup={setup} />

        <details className="hint cmd-preview">
          <summary>{t.prompt}</summary>
          <code>{orchestratorCommand(ticket.key, site, qa, full, approvals)}</code>
        </details>

        <div className="actions">
          <div className="spacer" />
          <button type="button" className="btn" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="btn primary" disabled={launching}>
            <Icon name="play" /> {launching ? t.launching : t.launch}
          </button>
        </div>
      </form>
    </dialog>
  );
}
