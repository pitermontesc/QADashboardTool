import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { api } from '../api';
import { BUG_STEPS, type ActivityItem, type Automation, type BugStep, type JiraComment, type JiraStep, type Lang, type PreparedBug, type QaPerson, type ReportBug, type ReportBugEdit, type ReportModule, type StepStatus, type TestRun, type Verdict } from '../../shared/types';
import { PersonPicker } from './PersonPicker';
import { KIND_LABEL, VERDICT_TONE, elapsedMin, reportIn } from './Automations';
import { Icon } from './icons';
import { useModalDialog } from './ui';
import { useLang, useText } from '../i18n';
import { dateTime, shortLabel } from '../../shared/dates';
import { previousSmoke, smokeChanges, type ModuleState, type SmokeChanges } from '../../shared/smokeChanges';
import { esc, safeUrl } from '../../shared/workReport';
import { copyRich } from '../clipboard';

interface ReportDialogProps {
  automation: Automation;
  run: TestRun | undefined;
  /** Every run, to show which other reports list the same Jira bug. */
  automations: Automation[];
  onClose: () => void;
  /** Resolves false if the run could not be stopped (then the button can be used again). */
  onStop: (automation: Automation) => Promise<boolean>;
  /** The automation changed (translation or posted comment). */
  onUpdate: (automation: Automation) => void;
  onError: (error: unknown) => void;
  /**
   * A teammate's report, from the team folder: read only. Nothing in it can be stopped, edited,
   * translated or posted from this Mac, and its log is on theirs.
   */
  sharedBy?: string;
}

/** How often the activity of a running automation is refreshed. */
const ACTIVITY_POLL_MS = 4000;

const STATUS_TONE: Record<StepStatus, string> = { passed: 'ok', failed: 'bad', blocked: 'warn', skipped: 'muted' };

const TEXT = {
  es: {
    status: { passed: 'Passed', failed: 'Failed', blocked: 'Blocked', skipped: 'Sin probar' } as Record<StepStatus, string>,
    warning: 'Advertencia',
    changesTitle: 'Cambios desde el smoke anterior',
    changesOf: (when: string, verdict: string) => `Comparado con el smoke del ${when}${verdict ? ` (${verdict})` : ''} en este sitio.`,
    bundleChanged: (before: string, after: string) => `Bundle nuevo: ${before} → ${after}`,
    bundleSame: (bundle: string) => `Mismo bundle: ${bundle}`,
    noChanges: (n: number) => `Ningún módulo cambió de estado (${n} ${n === 1 ? 'módulo' : 'módulos'}).`,
    notThere: 'no estaba',
    gone: 'no se probó esta vez',
    stillWarning: (n: number, names: string) => `${n === 1 ? 'Sigue con advertencia' : `Siguen con advertencia (${n})`}: ${names}`,
    stepsOk: (done: number, total: number) => `${done}/${total} pasos OK`,
    title: (what: string) => `Reporte QA · ${what}`,
    start: 'Inicio', end: 'Fin', build: 'Build', running: 'En curso', close: 'Cerrar',
    dryRun: 'Modo prueba: sin crear ni marcar nada en Jira ni en testomat.io',
    fullCoverage: 'Cobertura completa: con todos los agentes del orquestador',
    sharedBy: (name?: string) => `Compartido por ${name} desde la carpeta del equipo (solo lectura)`,
    sharedRunning: (name?: string) => `Lo está corriendo ${name} en su Mac.`,
    stillRunning: 'Claude está trabajando en segundo plano. El reporte completo aparece aquí en cuanto envíe el resultado.',
    activity: 'Actividad en vivo', waiting: 'Esperando los primeros pasos de Claude…',
    elapsed: (min: number) => `${min} min`, stop: 'Detener', confirmStop: '¿Detener?', stopping: 'Deteniendo…',
    log: 'Log', finalMessage: 'Respuesta final de Claude',
    duration: 'Duración', modules: 'Módulos y pasos',
    noDetails: 'Esta ejecución no envió el detalle de módulos y pasos; solo trae el resumen.',
    bugs: 'Bugs encontrados', openBug: 'Abrir el bug', openBugOf: (key: string) => `Abrir ${key}`,
    bugsNoDetail: (n: number) => (n === 1 ? '1 reportado, sin detalle.' : `${n} reportados, sin detalle.`), none: 'Ninguno.',
    notes: 'Observaciones', external: 'Abrir reporte externo',
    translating: 'Traduciendo el reporte al español con Claude… Mientras tanto se muestra el original.',
    translateFailed: 'No se pudo traducir el reporte; se muestra el original.', retry: 'Reintentar',
    jira: (key: string) => `Comentario de QA para ${key}`,
    jiraPending: 'Claude no pudo publicarlo en Jira. Revísalo (puedes editarlo) y publícalo con tu cuenta de Jira.',
    jiraPendingSteps: 'Claude lo dejó listo con los cambios que siguen. Revisa el comentario (puedes editarlo) y los pasos, y publícalo todo con tu cuenta de Jira.',
    stepsTitle: 'Después del comentario',
    stepTransition: (key: string, to: string) => `Pasar ${key} a ${to}`,
    stepAssign: (key: string, name: string) => `Asignar ${key} a ${name}`,
    stepCreate: (type: string, summary: string, to: string) => `Crear ${type} «${summary}»${to ? `, enlazado a ${to}` : ''}`,
    stepDone: 'hecho', stepFailed: 'falló', stepPending: 'pendiente', itemOfStep: (n: number) => `el ítem del paso ${n}`,
    skippedSteps: 'No se harán (Claude los preparó fuera de este ticket o no se pudieron leer):',
    publishAll: (n: number) => `Publicar en Jira (comentario + ${n} ${n === 1 ? 'paso' : 'pasos'})`,
    confirmAll: '¿Publicar todo en Jira?',
    publishRest: (n: number) => `Publicar ${n === 1 ? 'el paso pendiente' : `los ${n} pasos pendientes`}`,
    confirmRest: '¿Publicar los pasos?',
    stepsLeft: 'El comentario está publicado; faltan pasos. Publicar de nuevo sigue desde el que falló, sin repetir los hechos.',
    jiraPosted: 'Publicado en Jira.', jiraPostedByClaude: 'Claude ya lo publicó en Jira.', openComment: 'Ver en Jira',
    publish: (key: string) => `Publicar en ${key}`, publishing: 'Publicando…', confirmPublish: (key: string) => `¿Publicar en ${key}?`,
    copy: 'Copiar', copied: 'Copiado',
    dismiss: 'Ya publicado / Descartar', confirmDismiss: '¿Descartar? No se publicará',
    dismissed: 'Descartado: la app no lo publicará (por ejemplo, porque ya se publicó otro comentario en el ticket).', restore: 'Recuperar',
    editBugs: 'Editar', bugKey: 'Clave de Jira', severity: 'Severidad', module: 'Módulo', bugTitle: 'Título', link: 'Link',
    linkPh: 'Vacío: se arma con la clave y tu sitio de Jira', addBug: 'Agregar bug', cancel: 'Cancelar', save: 'Guardar bugs', saving: 'Guardando…',
    removeBug: (n: number) => `Quitar el bug ${n}`, needsTitle: 'Cada bug necesita un título.',
    alsoIn: (where: string) => `También en ${where}: cuenta una sola vez en el dashboard`,
    copySlack: 'Copiar aviso para Slack', copySlackOf: (key: string) => `Copiar el aviso de ${key} para Slack`,
    foundOn: 'bug encontrado en', unassigned: 'Sin asignar',
    slackCopied: 'Aviso copiado: pégalo en Slack',
    slackNoAssignee: 'Aviso copiado sin el asignado: no se pudo leer de Jira',
    slackFailed: 'No se pudo copiar al portapapeles',
    verdict: 'Veredicto', returnTo: 'Devolver el ticket a', reviewHint: 'Antes de publicar puedes cambiar el veredicto (cambia la línea del veredicto, el paso de transición y el resultado del registro) y a quién vuelve el ticket.',
    wfTitle: 'Bugs a crear (PASSED W/F)',
    wfHint: 'El orquestador re-reprodujo estos hallazgos y dejó el bug listo. Elige cuáles crear: cada uno se crea en el sprint activo, asignado, enlazado (Relates) a este ticket, con su GIF de Descargas, y se avisa con una línea en tu Slack.',
    wfAssignee: 'Asignado a', wfDescription: 'Descripción', wfGif: (name: string) => `GIF: ${name}`, wfNoGif: 'Sin GIF',
    wfRepro: (finding: string, repro: string) => [finding, repro].filter(Boolean).join(' · '),
    wfPick: (summary: string) => `Crear «${summary}»`,
    wfCreate: (n: number) => (n === 1 ? 'Crear 1 bug en Jira' : `Crear ${n} bugs en Jira`),
    wfRetry: 'Reintentar los pasos pendientes', wfConfirm: '¿Crearlos en Jira?', wfCreating: 'Creando…',
    wfStep: { create: 'Crear', description: 'Descripción', link: 'Enlace', gif: 'GIF', check: 'Verificación', slack: 'Slack' } as Record<BugStep, string>,
    wfDone: 'hecho', wfFailed: 'falló', wfSkipped: 'omitido', wfPending: 'pendiente',
  },
  en: {
    status: { passed: 'Passed', failed: 'Failed', blocked: 'Blocked', skipped: 'Not tested' } as Record<StepStatus, string>,
    warning: 'Warning',
    changesTitle: 'Changes since the previous smoke',
    changesOf: (when: string, verdict: string) => `Compared with the smoke of ${when}${verdict ? ` (${verdict})` : ''} on this site.`,
    bundleChanged: (before: string, after: string) => `New bundle: ${before} → ${after}`,
    bundleSame: (bundle: string) => `Same bundle: ${bundle}`,
    noChanges: (n: number) => `No module changed state (${n} ${n === 1 ? 'module' : 'modules'}).`,
    notThere: 'not there',
    gone: 'not tested this time',
    stillWarning: (n: number, names: string) => `${n === 1 ? 'Still with a warning' : `Still with a warning (${n})`}: ${names}`,
    stepsOk: (done: number, total: number) => `${done}/${total} steps OK`,
    title: (what: string) => `QA report · ${what}`,
    start: 'Start', end: 'End', build: 'Build', running: 'Running', close: 'Close',
    dryRun: 'Test mode: nothing is created or marked in Jira or testomat.io',
    fullCoverage: 'Full coverage: with every orchestrator agent',
    sharedBy: (name?: string) => `Shared by ${name} through the team folder (read only)`,
    sharedRunning: (name?: string) => `${name} is running it on their Mac.`,
    stillRunning: 'Claude is working in the background. The full report shows up here as soon as it sends the result.',
    activity: 'Live activity', waiting: 'Waiting for Claude’s first steps…',
    elapsed: (min: number) => `${min} min`, stop: 'Stop', confirmStop: 'Stop?', stopping: 'Stopping…',
    log: 'Log', finalMessage: 'Claude’s final answer',
    duration: 'Duration', modules: 'Modules and steps',
    noDetails: 'This run did not send the module and step details; it only has the summary.',
    bugs: 'Bugs found', openBug: 'Open the bug', openBugOf: (key: string) => `Open ${key}`,
    bugsNoDetail: (n: number) => `${n} reported, no details.`, none: 'None.',
    notes: 'Notes', external: 'Open external report',
    translating: 'Translating the report into English with Claude… The original is shown meanwhile.',
    translateFailed: 'Could not translate the report; the original is shown.', retry: 'Retry',
    jira: (key: string) => `QA comment for ${key}`,
    jiraPending: 'Claude could not post it on Jira. Review it (you can edit it) and post it with your Jira account.',
    jiraPendingSteps: 'Claude left it ready with the changes that follow. Review the comment (you can edit it) and the steps, and publish it all with your Jira account.',
    stepsTitle: 'After the comment',
    stepTransition: (key: string, to: string) => `Move ${key} to ${to}`,
    stepAssign: (key: string, name: string) => `Assign ${key} to ${name}`,
    stepCreate: (type: string, summary: string, to: string) => `Create ${type} “${summary}”${to ? `, linked to ${to}` : ''}`,
    stepDone: 'done', stepFailed: 'failed', stepPending: 'pending', itemOfStep: (n: number) => `the item from step ${n}`,
    skippedSteps: 'Will not be made (Claude prepared them outside this ticket, or they could not be read):',
    publishAll: (n: number) => `Publish on Jira (comment + ${n} ${n === 1 ? 'step' : 'steps'})`,
    confirmAll: 'Publish it all on Jira?',
    publishRest: (n: number) => `Publish ${n === 1 ? 'the pending step' : `the ${n} pending steps`}`,
    confirmRest: 'Publish the steps?',
    stepsLeft: 'The comment is posted; steps are left. Publishing again goes on from the one that failed, without repeating the ones done.',
    jiraPosted: 'Posted on Jira.', jiraPostedByClaude: 'Claude already posted it on Jira.', openComment: 'View on Jira',
    publish: (key: string) => `Post on ${key}`, publishing: 'Posting…', confirmPublish: (key: string) => `Post on ${key}?`,
    copy: 'Copy', copied: 'Copied',
    dismiss: 'Already posted / Dismiss', confirmDismiss: 'Dismiss? It will not be posted',
    dismissed: 'Dismissed: the app will not post it (for example, because another comment was already posted on the ticket).', restore: 'Restore',
    editBugs: 'Edit', bugKey: 'Jira key', severity: 'Severity', module: 'Module', bugTitle: 'Title', link: 'Link',
    linkPh: 'Empty: built from the key and your Jira site', addBug: 'Add bug', cancel: 'Cancel', save: 'Save bugs', saving: 'Saving…',
    removeBug: (n: number) => `Remove bug ${n}`, needsTitle: 'Each bug needs a title.',
    alsoIn: (where: string) => `Also in ${where}: counted once on the dashboard`,
    copySlack: 'Copy Slack notice', copySlackOf: (key: string) => `Copy the Slack notice for ${key}`,
    foundOn: 'bug found on', unassigned: 'Unassigned',
    slackCopied: 'Notice copied: paste it in Slack',
    slackNoAssignee: 'Notice copied without the assignee: it could not be read from Jira',
    slackFailed: 'Could not copy to the clipboard',
    verdict: 'Verdict', returnTo: 'Return the ticket to', reviewHint: 'Before publishing you can change the verdict (it changes the verdict line, the transition step and the run’s result) and who the ticket goes back to.',
    wfTitle: 'Bugs to create (PASSED W/F)',
    wfHint: 'The orchestrator re-reproduced these findings and left each bug ready. Pick which to create: each one is created in the active sprint, assigned, linked (Relates) to this ticket, with its GIF from Downloads, and announced with one line in your Slack.',
    wfAssignee: 'Assigned to', wfDescription: 'Description', wfGif: (name: string) => `GIF: ${name}`, wfNoGif: 'No GIF',
    wfRepro: (finding: string, repro: string) => [finding, repro].filter(Boolean).join(' · '),
    wfPick: (summary: string) => `Create “${summary}”`,
    wfCreate: (n: number) => (n === 1 ? 'Create 1 bug on Jira' : `Create ${n} bugs on Jira`),
    wfRetry: 'Retry the pending steps', wfConfirm: 'Create them on Jira?', wfCreating: 'Creating…',
    wfStep: { create: 'Create', description: 'Description', link: 'Link', gif: 'GIF', check: 'Read-back', slack: 'Slack' } as Record<BugStep, string>,
    wfDone: 'done', wfFailed: 'failed', wfSkipped: 'skipped', wfPending: 'pending',
  },
};
type Text = typeof TEXT.es;

const STATE_TONE: Record<ModuleState, string> = { ...STATUS_TONE, warning: 'warn' };

function StatusPill({ status, warning = false, t }: { status: StepStatus; warning?: boolean; t: Text }) {
  const state: ModuleState = status === 'passed' && warning ? 'warning' : status;
  return (
    <span className={`status-pill tone-${STATE_TONE[state]}`}>
      <i />
      {state === 'warning' ? t.warning : t.status[status]}
    </span>
  );
}

const stateLabel = (state: ModuleState, t: Text): string => (state === 'warning' ? t.warning : t.status[state]);

/** What changed on the site since its previous smoke: the bundle, and each module that changed state. */
function SmokeChangesBlock({ changes, moduleCount, t, lang }: { changes: SmokeChanges; moduleCount: number; t: Text; lang: Lang }) {
  const { previous, build, changed, stillWarning } = changes;
  return (
    <section className="rep-changes">
      <h3 className="rep-h">{t.changesTitle}</h3>
      <p className="hint">{t.changesOf(dateTime(previous.startedAt, lang), previous.verdict ?? '')}</p>
      {build.before && build.after && (
        <p className={build.before === build.after ? 'hint' : 'rep-changes-build'}>
          {build.before === build.after ? t.bundleSame(build.after) : t.bundleChanged(build.before, build.after)}
        </p>
      )}
      {changed.length === 0 ? (
        <p className="hint">{t.noChanges(moduleCount)}</p>
      ) : (
        <ul className="rep-changes-list">
          {changed.map((c, i) => (
            <li key={i}>
              <span className="rep-changes-name">{c.name}</span>
              <span className={c.before ? `tone-${STATE_TONE[c.before]}` : 'hint'}>{c.before ? stateLabel(c.before, t) : t.notThere}</span>
              <span aria-hidden="true">→</span>
              <b className={c.after ? `tone-${STATE_TONE[c.after]}` : 'hint'}>{c.after ? stateLabel(c.after, t) : t.gone}</b>
            </li>
          ))}
        </ul>
      )}
      {stillWarning.length > 0 && <p className="hint">{t.stillWarning(stillWarning.length, stillWarning.join(', '))}</p>}
    </section>
  );
}

function ModuleBlock({ module, t }: { module: ReportModule; t: Text }) {
  const done = module.steps.filter((s) => s.status === 'passed').length;
  return (
    <details className={`rep-module tone-${module.warning && module.status === 'passed' ? 'warn' : STATUS_TONE[module.status]}`} open={module.status !== 'passed' || module.warning}>
      <summary>
        <span className="rep-module-name">{module.name}</span>
        <span className="hint">
          {module.steps.length > 0 && t.stepsOk(done, module.steps.length)}
          {module.minutes !== null && ` · ${module.minutes} min`}
        </span>
        <StatusPill status={module.status} warning={module.warning} t={t} />
      </summary>
      {module.notes && <p className="rep-notes">{module.notes}</p>}
      {module.steps.length > 0 && (
        <ol className="rep-steps">
          {module.steps.map((step, i) => (
            <li key={i} className={`tone-${STATUS_TONE[step.status]}`}>
              <i aria-hidden="true" />
              <div>
                <span>{step.name}</span>
                {step.notes && <span className="hint">{step.notes}</span>}
              </div>
              <span className="rep-step-status">{t.status[step.status]}</span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

/** What Claude is doing: polled while it runs and once more when it finishes. */
function useActivity(a: Automation, enabled: boolean): { items: ActivityItem[]; logFile: string } {
  const [activity, setActivity] = useState<{ items: ActivityItem[]; logFile: string }>({ items: [], logFile: a.logFile });
  const running = a.finishedAt === null;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = (): void => {
      api.getActivity(a.id).then((next) => alive && setActivity(next)).catch(() => undefined);
    };
    load();
    const timer = running ? setInterval(load, ACTIVITY_POLL_MS) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [a.id, running, enabled]);
  return activity;
}

/** QA comment for Jira: can be reviewed, edited, copied and posted with one click. */
function JiraCommentBlock({ automation, comment, t, onUpdate, onError }: {
  automation: Automation; comment: JiraComment; t: Text; onUpdate: (a: Automation) => void; onError: (e: unknown) => void;
}) {
  const [body, setBody] = useState(comment.body);
  const [state, setState] = useState<'idle' | 'armed' | 'posting'>('idle');
  const [dismissArmed, setDismissArmed] = useState(false);
  const setDismissed = async (dismissed: boolean): Promise<void> => {
    if (dismissed && !dismissArmed) {
      setDismissArmed(true);
      return;
    }
    setDismissArmed(false);
    try {
      onUpdate(await api.dismissJiraComment(automation.id, dismissed));
    } catch (error) {
      onError(error);
    }
  };
  const [copied, setCopied] = useState(false);
  const publish = async (): Promise<void> => {
    if (state !== 'armed') {
      setState('armed');
      return;
    }
    setState('posting');
    try {
      onUpdate(await api.postJiraComment(automation.id, body));
    } catch (error) {
      onError(error);
    }
    setState('idle');
  };
  const pendingSteps = comment.steps.filter((s) => !s.done).length;
  const open = !comment.dismissed && (!comment.posted || pendingSteps > 0);
  // The verdict and the developer can change until anything is published.
  const reviewable = automation.kind === 'orchestrator' && !comment.posted && !comment.dismissed && !comment.steps.some((s) => s.done) && state === 'idle';
  const assign = comment.steps.find((s): s is Extract<JiraStep, { op: 'assign' }> => s.op === 'assign' && s.key === comment.key);
  const dev: QaPerson | null = assign ? { name: assign.name || assign.accountId, accountId: assign.accountId } : automation.approvals?.dev ?? null;
  const [revising, setRevising] = useState(false);
  const revise = async (verdict: Verdict, person: QaPerson | null): Promise<void> => {
    setRevising(true);
    try {
      const updated = await api.reviseVerdict(automation.id, verdict, person, body);
      setBody(updated.details?.jiraComment?.body ?? body);
      onUpdate(updated);
    } catch (error) {
      onError(error);
    }
    setRevising(false);
  };
  const status = comment.posted
    ? pendingSteps > 0 ? t.stepsLeft : comment.url ? t.jiraPosted : t.jiraPostedByClaude
    : comment.dismissed ? t.dismissed : comment.steps.length > 0 ? t.jiraPendingSteps : t.jiraPending;
  const label = state === 'posting'
    ? t.publishing
    : comment.posted
      ? state === 'armed' ? t.confirmRest : t.publishRest(pendingSteps)
      : comment.steps.length === 0
        ? state === 'armed' ? t.confirmPublish(comment.key) : t.publish(comment.key)
        : state === 'armed' ? t.confirmAll : t.publishAll(comment.steps.length);
  return (
    <>
      <h3 className="rep-h">{t.jira(comment.key)}</h3>
      <div className={`rep-jira${open ? '' : ' posted'}`}>
        <p className="hint">
          {status}
          {comment.url && (
            <> <a href={comment.url} target="_blank" rel="noopener noreferrer">{t.openComment}</a></>
          )}
        </p>
        {reviewable && (
          <div className="rep-review">
            <label className="f">
              {t.verdict}
              <select
                value={automation.verdict ?? ''}
                disabled={revising}
                onChange={(e) => void revise(e.target.value as Verdict, null)}
              >
                {(['PASSED', 'PASSED W/F', 'FAILED', 'BLOCKED'] as const).map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <PersonPicker label={t.returnTo} person={dev} canSearch={!revising} onError={onError} onChange={(person) => void revise(automation.verdict ?? 'PASSED', person)} />
            <p className="hint">{t.reviewHint}</p>
          </div>
        )}
        <textarea
          aria-label={t.jira(comment.key)}
          value={body}
          readOnly={comment.posted || comment.dismissed}
          rows={10}
          onChange={(e) => setBody(e.target.value)}
        />
        {comment.steps.length > 0 && <JiraSteps steps={comment.steps} t={t} />}
        {comment.skippedSteps.length > 0 && (
          <div className="rep-jira-skipped">
            <p className="hint">{t.skippedSteps}</p>
            <ul>{comment.skippedSteps.map((why) => <li key={why}>{why}</li>)}</ul>
          </div>
        )}
        <div className="rep-jira-actions">
          <button
            type="button"
            className="btn small"
            onClick={() => {
              void navigator.clipboard?.writeText(body).then(() => setCopied(true), () => undefined);
            }}
          >
            {copied ? t.copied : t.copy}
          </button>
          {!comment.posted && comment.dismissed && (
            <button type="button" className="btn small" onClick={() => void setDismissed(false)}>{t.restore}</button>
          )}
          {!comment.posted && !comment.dismissed && (
            <button type="button" className="btn small" onClick={() => void setDismissed(true)}>
              {dismissArmed ? t.confirmDismiss : t.dismiss}
            </button>
          )}
          {open && (
            <button type="button" className="btn small primary" disabled={state === 'posting' || !body.trim()} onClick={() => void publish()}>
              {label}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** The Jira changes after the comment, in order, with how each went; `$tc1` shows as the key it got. */
function JiraSteps({ steps, t }: { steps: JiraStep[]; t: Text }) {
  const made = new Map(steps.flatMap((s) => (s.op === 'create' && s.result ? [[s.ref, s.result] as const] : [])));
  const name = (key: string): string => {
    const at = steps.findIndex((s) => s.op === 'create' && s.ref === key);
    return made.get(key) ?? (at >= 0 ? t.itemOfStep(at + 1) : key);
  };
  return (
    <div className="rep-jira-steps">
      <p className="hint">{t.stepsTitle}</p>
      <ol>
        {steps.map((s, i) => {
          const what =
            s.op === 'transition' ? t.stepTransition(name(s.key), s.to)
            : s.op === 'assign' ? t.stepAssign(name(s.key), s.name || s.accountId)
            : t.stepCreate(s.issueType, s.summary, s.relatesTo ? name(s.relatesTo) : '');
          const tone = s.done ? 'ok' : s.error ? 'bad' : 'muted';
          return (
            <li key={i}>
              <span className={`status-pill tone-${tone}`}><i />{s.done ? t.stepDone : s.error ? t.stepFailed : t.stepPending}</span>{' '}
              {what}
              {s.op === 'create' && s.result && <> · <b>{s.result}</b></>}
              {s.error && <div className="text-bad">{s.error}</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A step still to do or to retry; a Slack notice skipped for lack of a webhook too. */
const bugStepPending = (bug: PreparedBug, step: BugStep): boolean => {
  const state = bug.steps[step];
  return !state || state.status === 'failed' || (step === 'slack' && state.status === 'skipped');
};

/** PASSED W/F bugs the orchestrator prepared: the tester picks, edits and creates them on Jira. */
function PreparedBugsBlock({ automation, bugs, t, onUpdate, onError }: {
  automation: Automation; bugs: PreparedBug[]; t: Text; onUpdate: (a: Automation) => void; onError: (e: unknown) => void;
}) {
  const [draft, setDraft] = useState(() => bugs.map((b) => ({ include: !b.key, summary: b.summary, assignee: b.assigneeAccountId ? { name: b.assigneeName || b.assigneeAccountId, accountId: b.assigneeAccountId } : null as QaPerson | null })));
  const [state, setState] = useState<'idle' | 'armed' | 'creating'>('idle');
  const set = (i: number, change: Partial<(typeof draft)[number]>): void => setDraft((d) => d.map((x, j) => (j === i ? { ...x, ...change } : x)));
  const toCreate = bugs.flatMap((b, i) => (!b.key && draft[i]?.include && draft[i].summary.trim() && draft[i].assignee ? [i] : []));
  const toRetry = bugs.flatMap((b, i) => (b.key && BUG_STEPS.some((s) => bugStepPending(b, s)) ? [i] : []));
  const send = [...toCreate, ...toRetry].sort((a, b) => a - b);
  const go = async (): Promise<void> => {
    if (state !== 'armed') {
      setState('armed');
      return;
    }
    setState('creating');
    try {
      onUpdate(await api.createPreparedBugs(automation.id, send.map((index) => {
        const d = draft[index]!;
        const b = bugs[index]!;
        return { index, summary: (b.key ? b.summary : d.summary).trim(), assignee: d.assignee ?? { name: b.assigneeName, accountId: b.assigneeAccountId } };
      })));
    } catch (error) {
      onError(error);
    }
    setState('idle');
  };
  const tone = (status: string | undefined): string => (status === 'done' ? 'ok' : status === 'failed' ? 'bad' : 'muted');
  const word = (status: string | undefined): string => (status === 'done' ? t.wfDone : status === 'failed' ? t.wfFailed : status === 'skipped' ? t.wfSkipped : t.wfPending);
  return (
    <>
      <h3 className="rep-h">{t.wfTitle} <span className="hint">({bugs.length})</span></h3>
      <p className="hint">{t.wfHint}</p>
      <div className="rep-wfbugs">
        {bugs.map((b, i) => {
          const d = draft[i]!;
          return (
            <div key={i} className="rep-wfbug">
              <div className="rep-wfbug-head">
                {b.key ? (
                  <b>{b.key}</b>
                ) : (
                  <input type="checkbox" checked={d.include} aria-label={t.wfPick(b.summary)} onChange={(e) => set(i, { include: e.target.checked })} />
                )}
                {b.key ? (
                  <span>{b.summary}</span>
                ) : (
                  <input type="text" value={d.summary} aria-label={`${t.bugTitle} ${i + 1}`} maxLength={255} onChange={(e) => set(i, { summary: e.target.value })} />
                )}
                <span className="hint">{t.wfRepro(b.finding, b.repro)}</span>
              </div>
              {b.key ? (
                <p className="hint">{t.wfAssignee}: {b.assigneeName || b.assigneeAccountId}</p>
              ) : (
                <PersonPicker label={t.wfAssignee} person={d.assignee} canSearch onError={onError} onChange={(person) => set(i, { assignee: person })} />
              )}
              <p className="hint">{b.gifFile ? t.wfGif(b.gifFile) : t.wfNoGif}</p>
              {b.descriptionMd && (
                <details>
                  <summary className="hint">{t.wfDescription}</summary>
                  <pre>{b.descriptionMd}</pre>
                </details>
              )}
              {Object.keys(b.steps).length > 0 && (
                <ul className="rep-wfbug-steps">
                  {BUG_STEPS.map((step) => {
                    const s = b.steps[step];
                    return (
                      <li key={step} title={s?.note || undefined}>
                        <span className={`status-pill tone-${tone(s?.status)}`}><i />{t.wfStep[step]}: {word(s?.status)}</span>
                        {s?.note && <span className={s.status === 'failed' ? 'text-bad' : 'hint'}> {s.note}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {send.length > 0 && (
        <div className="rep-jira-actions">
          <div className="spacer" />
          <button type="button" className="btn small primary" disabled={state === 'creating'} onClick={() => void go()}>
            {state === 'creating' ? t.wfCreating : state === 'armed' ? t.wfConfirm : toCreate.length > 0 ? t.wfCreate(toCreate.length) : t.wfRetry}
          </button>
        </div>
      )}
    </>
  );
}

/** Bugs found: a list that can be edited once the run finished (add the Jira key or link, fix a title, add or remove bugs). */
function BugsBlock({ automation, automations, bugs, count, t, onUpdate, onError, readOnly }: {
  automation: Automation; automations: Automation[]; bugs: ReportBug[] | null; count: number; t: Text;
  onUpdate: (a: Automation) => void; onError: (e: unknown) => void; readOnly: boolean;
}) {
  const lang = useLang();
  /** Other reports that list the same Jira key, e.g. "Smoke QA · 19 Nov". */
  const alsoIn = (key: string): string =>
    key
      ? automations
          .filter((o) => o.id !== automation.id && o.details?.bugs.some((b) => b.key.trim().toUpperCase() === key.trim().toUpperCase()))
          .map((o) => `${KIND_LABEL[lang][o.kind]} ${o.target} · ${shortLabel(new Date(o.startedAt), lang)}`)
          .join(', ')
      : '';
  const [draft, setDraft] = useState<ReportBugEdit[] | null>(null);
  const [saving, setSaving] = useState(false);
  /** The bug whose Slack notice is being copied or was just copied, and how it went. */
  const [slack, setSlack] = useState<{ index: number; note: string } | null>(null);
  // Where it was found: the ticket for the orchestrator, the run ("Smoke QA") otherwise.
  const foundOn = automation.kind === 'orchestrator' ? automation.target : `${KIND_LABEL[lang][automation.kind]} ${automation.target}`;
  /**
   * Copies "[KEY] [title] [assignee] - bug found on [where]", the line the orchestrator sends by Slack
   * for each bug it creates, with whoever Jira has it assigned to now and the key linked to the bug.
   */
  const copySlack = async (index: number, bug: ReportBug): Promise<void> => {
    setSlack({ index, note: '' });
    const key = bug.key.trim().toUpperCase();
    let assignee: string | null;
    try {
      assignee = (await api.jiraAssignee(key)).assignee?.name ?? t.unassigned;
    } catch {
      assignee = null;
    }
    const parts = (keyPart: string, esc: (v: string) => string) =>
      [keyPart, esc(bug.title.trim()), ...(assignee ? [esc(assignee)] : [])].map((p) => `[${p}]`).join(' ') + ` - ${t.foundOn} [${esc(foundOn)}]`;
    const text = parts(key, (v) => v);
    const link = safeUrl(bug.link.trim());
    const html = parts(link ? `<a href="${esc(link)}">${esc(key)}</a>` : esc(key), esc);
    const copied = await copyRich(text, html);
    setSlack({ index, note: !copied ? t.slackFailed : assignee ? t.slackCopied : t.slackNoAssignee });
  };
  const set = (index: number, patch: Partial<ReportBug>): void =>
    setDraft((d) => d && d.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  const missingTitle = draft?.some((b) => !b.title.trim()) ?? false;
  const save = async (): Promise<void> => {
    if (!draft) return;
    setSaving(true);
    try {
      onUpdate(await api.updateReportBugs(automation.id, lang, draft));
      setDraft(null);
    } catch (error) {
      onError(error);
    }
    setSaving(false);
  };
  const field = (index: number, name: keyof ReportBug, label: string, extra: { placeholder?: string; list?: string; wide?: boolean } = {}) => (
    <label className={`f${extra.wide ? ' wide' : ''}`}>
      {label}
      <input
        value={draft?.[index]?.[name] ?? ''}
        placeholder={extra.placeholder}
        list={extra.list}
        onChange={(e) => set(index, { [name]: name === 'key' ? e.target.value.toUpperCase() : e.target.value })}
      />
    </label>
  );

  return (
    <>
      <h3 className="rep-h rep-h-row">
        {t.bugs} <span className="hint">({draft ? draft.length : count})</span>
        {!draft && !readOnly && (
          <button type="button" className="btn small" onClick={() => setDraft((bugs ?? []).map((b, i) => ({ ...b, from: i })))}>
            <Icon name="edit" size={14} /> {t.editBugs}
          </button>
        )}
      </h3>
      {draft ? (
        <div className="rep-bugs-edit">
          {draft.map((_, i) => (
            <div key={i} className="rep-bug-edit">
              <div className="rep-bug-grid">
                {field(i, 'key', t.bugKey, { placeholder: 'AVM-123' })}
                {field(i, 'severity', t.severity, { list: 'rep-severities' })}
                {field(i, 'module', t.module)}
                {field(i, 'title', t.bugTitle, { wide: true })}
                {field(i, 'link', t.link, { placeholder: t.linkPh, wide: true })}
              </div>
              <button type="button" className="icon-btn danger" aria-label={t.removeBug(i + 1)} title={t.removeBug(i + 1)}
                onClick={() => setDraft((d) => d && d.filter((_, j) => j !== i))}>
                <Icon name="trash" size={15} />
              </button>
            </div>
          ))}
          <datalist id="rep-severities">{['Critical', 'High', 'Medium', 'Low'].map((s) => <option key={s} value={s} />)}</datalist>
          <div className="rep-jira-actions">
            <button type="button" className="btn small"
              onClick={() => setDraft((d) => [...(d ?? []), { from: null, key: '', title: '', severity: '', module: '', link: '' }])}>
              <Icon name="plus" size={14} /> {t.addBug}
            </button>
            <div className="spacer" />
            {missingTitle && <span className="hint">{t.needsTitle}</span>}
            <button type="button" className="btn small" disabled={saving} onClick={() => setDraft(null)}>{t.cancel}</button>
            <button type="button" className="btn small primary" disabled={saving || missingTitle} onClick={() => void save()}>
              {saving ? t.saving : t.save}
            </button>
          </div>
        </div>
      ) : bugs && bugs.length > 0 ? (
        <ul className="rep-bugs">
          {bugs.map((b, i) => (
            <li key={i}>
              {b.severity && <span className="rep-sev">{b.severity}</span>}
              <div>
                <span>
                  {b.key && <b>{b.key} · </b>}
                  {b.title}
                </span>
                {b.module && <span className="hint">{b.module}</span>}
                {alsoIn(b.key) && <span className="hint rep-also">{t.alsoIn(alsoIn(b.key))}</span>}
                {slack?.index === i && slack.note && <span className="hint" role="status">{slack.note}</span>}
              </div>
              {/* A teammate's report (read only) has nothing to do but read: the notice is theirs to send. */}
              {b.key.trim() && !readOnly && (
                <button type="button" className="icon-btn" aria-label={t.copySlackOf(b.key.trim())} title={t.copySlack}
                  disabled={slack?.index === i && !slack.note} onClick={() => void copySlack(i, b)}>
                  <Icon name="copy" size={14} />
                </button>
              )}
              {b.link && (
                <a className="icon-btn" href={b.link} target="_blank" rel="noopener noreferrer" aria-label={b.key ? t.openBugOf(b.key) : t.openBug} title={t.openBug}>
                  <Icon name="external" size={14} />
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rep-empty">{count ? t.bugsNoDetail(count) : t.none}</p>
      )}
    </>
  );
}

/** Requests the report's translation if Claude wrote it in another language. */
function useTranslation(a: Automation, onUpdate: (a: Automation) => void, enabled: boolean): { failed: boolean; retry: () => void } {
  const lang = useLang();
  const [attempt, setAttempt] = useState(0);
  // The attempt that failed: a new attempt, report or language starts without the error.
  const [failedOn, setFailedOn] = useState('');
  const current = `${a.id} ${lang} ${attempt}`;
  const pending = enabled && reportIn(a, lang).pending;
  const translated = useEffectEvent((next: Automation) => onUpdate(next));
  useEffect(() => {
    if (!pending) return;
    let alive = true;
    api.translateAutomation(a.id, lang).then(
      (next) => alive && translated(next),
      () => alive && setFailedOn(`${a.id} ${lang} ${attempt}`),
    );
    return () => {
      alive = false;
    };
  }, [a.id, lang, pending, attempt]);
  return { failed: pending && failedOn === current, retry: () => setAttempt((n) => n + 1) };
}

function Activity({ items, t, live }: { items: ActivityItem[]; t: Text; live: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (live) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [items, live]);
  const shown = items.filter((i) => i.kind !== 'start');
  if (shown.length === 0) return <p className="rep-empty">{live ? t.waiting : '—'}</p>;
  return (
    <ol ref={list} className="rep-activity">
      {shown.map((item, i) => (
        <li key={i} className={`act-${item.kind}`}>
          {item.kind === 'tool' ? <Icon name="arrow" size={12} /> : item.kind === 'result' ? <Icon name="check" size={12} /> : <i />}
          <span>{item.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** QA report of a Claude automation: verdict, timings, modules with their steps, and bugs found. */
export function ReportDialog({ automation: a, run, automations, onClose, onStop, onUpdate, onError, sharedBy }: ReportDialogProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const shared = sharedBy !== undefined;
  const activity = useActivity(a, !shared);
  const report = reportIn(a, lang);
  const { summary, details } = report;
  // A smoke is compared with the previous one on its site; not a teammate's, which this Mac's runs do not follow.
  const previous = !shared && details ? previousSmoke(a, automations) : null;
  const previousDetails = previous ? reportIn(previous, lang).details : null;
  const changes = details && previous && previousDetails ? smokeChanges(details, previousDetails, previous) : null;
  // A teammate's report is shown as they have it: it is not translated from this Mac.
  const pending = report.pending && !shared;
  const translation = useTranslation(a, onUpdate, !shared);
  const [stopState, setStopState] = useState<'idle' | 'armed' | 'stopping'>('idle');
  const dialog = useModalDialog();
  const running = a.finishedAt === null;
  const minutes = run?.minutes ?? (a.finishedAt ? Math.max(1, Math.round((a.finishedAt - a.startedAt) / 60_000)) : null);
  const bugCount = details?.bugs.length || run?.bugs || 0;
  const stats = [
    { label: 'Passed', value: run?.passed, tone: 'ok' },
    { label: 'Failed', value: run?.failed, tone: 'bad' },
    { label: 'Blocked', value: run?.blocked, tone: 'warn' },
    { label: 'Bugs', value: bugCount, tone: bugCount ? 'bad' : '' },
    { label: t.duration, value: minutes === null ? null : `${minutes} min`, tone: '' },
  ];

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="report-title" className="report-dialog">
      <div className="report">
        <div className="dialog-head">
          <div>
            <h2 id="report-title">{t.title(`${KIND_LABEL[lang][a.kind]} ${a.target}`)}</h2>
            <p className="hint">
              {a.env} · {t.start} {dateTime(a.startedAt, lang)}
              {a.finishedAt !== null && ` · ${t.end} ${dateTime(a.finishedAt, lang)}`}
              {details?.build && ` · ${t.build} ${details.build}`}
            </p>
            {a.dryRun && <p className="hint rep-dry">{t.dryRun}</p>}
            {a.fullCoverage && <p className="hint rep-full">{t.fullCoverage}</p>}
            {shared && <p className="hint rep-shared">{t.sharedBy(sharedBy)}</p>}
          </div>
          {running ? (
            <span className="status-pill tone-prog pulsing"><i />{t.running}</span>
          ) : (
            <span className={`status-pill rep-verdict tone-${a.verdict ? VERDICT_TONE[a.verdict] : 'muted'}`}><i />{a.verdict}</span>
          )}
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        {running ? (
          <>
            <div className="rep-live">
              <span className="status-pill tone-prog pulsing"><i />{t.running} · {t.elapsed(elapsedMin(a))}</span>
              <span className="hint">{shared ? t.sharedRunning(sharedBy) : t.stillRunning}</span>
              <div className="spacer" />
              {!shared && <button
                className="btn small danger"
                disabled={stopState === 'stopping'}
                onClick={() => {
                  if (stopState === 'armed') {
                    setStopState('stopping');
                    void onStop(a).then((stopped) => {
                      if (!stopped) setStopState('idle');
                    });
                  } else setStopState('armed');
                }}
              >
                {stopState === 'stopping' ? t.stopping : stopState === 'armed' ? t.confirmStop : t.stop}
              </button>}
            </div>
            {!shared && (
              <>
                <h3 className="rep-h">{t.activity}</h3>
                <Activity items={activity.items} t={t} live />
              </>
            )}
          </>
        ) : (
          <>
            <div className="rep-stats">
              {stats.map((s) => (
                <div key={s.label} className={s.tone ? `tone-${s.tone}` : ''}>
                  <b>{s.value ?? '—'}</b>
                  <span>{s.label}</span>
                </div>
              ))}
            </div>

            {pending && (
              <p className="rep-translating hint">
                {translation.failed ? (
                  <>
                    {t.translateFailed}{' '}
                    <button type="button" className="link-btn" onClick={translation.retry}>{t.retry}</button>
                  </>
                ) : (
                  <><span className="spinner" /> {t.translating}</>
                )}
              </p>
            )}

            {summary && <p className="rep-summary">{summary}</p>}

            {changes && details && <SmokeChangesBlock changes={changes} moduleCount={details.modules.length} t={t} lang={lang} />}

            <h3 className="rep-h">{t.modules} {details && details.modules.length > 0 && <span className="hint">({details.modules.length})</span>}</h3>
            {details && details.modules.length > 0 ? (
              <div className="rep-modules">
                {details.modules.map((m, i) => <ModuleBlock key={i} module={m} t={t} />)}
              </div>
            ) : (
              <p className="rep-empty">{t.noDetails}</p>
            )}

            <BugsBlock automation={a} automations={automations} bugs={details?.bugs ?? null} count={bugCount} t={t} onUpdate={onUpdate} onError={onError} readOnly={shared} />

            {details?.notes && (
              <>
                <h3 className="rep-h">{t.notes}</h3>
                <p className="rep-notes">{details.notes}</p>
              </>
            )}

            {details?.jiraComment && !shared && (
              <JiraCommentBlock key={details.jiraComment.posted ? 'posted' : details.jiraComment.dismissed ? 'dismissed' : 'draft'} automation={a} comment={details.jiraComment} t={t} onUpdate={onUpdate} onError={onError} />
            )}

            {(details?.preparedBugs?.length ?? 0) > 0 && !shared && !a.dryRun && (
              <PreparedBugsBlock automation={a} bugs={details!.preparedBugs!} t={t} onUpdate={onUpdate} onError={onError} />
            )}

            {activity.items.some((i) => i.kind !== 'start') && (
              <details className="rep-log">
                <summary>{t.activity} · {t.log}</summary>
                <Activity items={activity.items} t={t} live={false} />
                {activity.logFile && <p className="hint"><code>{activity.logFile}</code></p>}
              </details>
            )}
          </>
        )}

        <div className="actions">
          <div className="spacer" />
          {a.link && (
            <a className="btn" href={a.link} target="_blank" rel="noopener noreferrer">
              <Icon name="external" /> {t.external}
            </a>
          )}
          <button type="button" className="btn primary" onClick={onClose}>{t.close}</button>
        </div>
      </div>
    </dialog>
  );
}
