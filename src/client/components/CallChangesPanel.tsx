import { useState } from 'react';
import { relativeTime } from '../../shared/dates';
import { PERF_SITE_LABEL } from '../../shared/perfReport';
import { scenarioIn } from '../../shared/scenarios';
import { PERF_SITES, type CallChange, type CallFilesOutcome, type CallsState, type PerfSite, type PerfState, type Scenario } from '../../shared/types';
import { api } from '../api';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';

const TEXT = {
  es: {
    title: 'Llamadas de la app',
    allThere: 'Todas las llamadas de los escenarios siguen en la app.',
    changed: (n: number) => (n === 1 ? '1 llamada ya no está en la app' : `${n} llamadas ya no están en la app`),
    intro: 'La app cambia sus llamadas de una versión a otra. Revisa cada una: nada cambia hasta que lo confirmes.',
    site: (site: string, bundle: string, when: string) => `${site}: ${bundle}, ${when}`,
    notRead: (site: string, why: string) => `${site}: no se pudo leer (${why})`,
    checkNow: 'Comprobar ahora', checking: 'Comprobando…',
    checkHint: 'Lee el código público de la app de Test y de Stage (sin iniciar sesión) y busca las llamadas de cada escenario',
    goneBoth: 'Ya no está en Test ni en Stage',
    goneTest: 'Ya no está en Test (Stage aún la hace)',
    goneStage: 'Aún no está en Stage (Test sí la hace)',
    whyBoth: 'La app ya no hace esta llamada: cámbiala por la nueva o quítala del escenario.',
    whyTest: 'La versión nueva de Test ya no la hace. Cámbiala cuando Stage se actualice, o guárdala si el script pide las dos versiones.',
    whyStage: 'Stage corre una versión anterior de la app: normalmente no hay nada que hacer.',
    words: (w: string) => `No está en el código: ${w}`,
    change: 'Cambiar…', keep: 'Guardar así', keepHint: 'Ocultarla hasta que cambien los sitios que no la tienen',
    choose: 'Cambiarla por', other: 'Otra ruta', remove: 'Quitar la llamada del escenario',
    willChange: (title: string) => `Se cambia el escenario «${title}»:`,
    willClear: 'Su tiempo de referencia se borra (se midió con la llamada anterior). Luego se actualiza su archivo en performance/ y el plan que se genera de él; si el plan está escrito a mano, te lo dice.',
    confirm: 'Confirmar el cambio', cancel: 'Cancelar', applying: 'Cambiando…',
    kept: (n: number) => (n === 1 ? '1 llamada guardada así' : `${n} llamadas guardadas así`), showKept: 'Mostrarlas otra vez',
    done: (title: string) => `Escenario «${title}» cambiado`,
    rebuilt: (plans: string) => `Plan regenerado: ${plans}`,
    byHand: (files: string) => `Cambia a mano el plan de ${files}: está escrito a mano`,
    notInFiles: 'Su archivo en performance/ no tenía esa llamada',
    filesProblem: (why: string) => `performance/ no se cambió: ${why}`,
    problem: {
      'no-folder': 'No hay carpeta performance/: clona avm-perf para comprobar las llamadas.',
      'no-script': 'Tu copia de performance/ no tiene tools/callcheck.py: actualízala (git pull).',
      'no-python': 'Falta Python 3. Instálalo desde Terminal con xcode-select --install.',
    },
  },
  en: {
    title: 'Calls of the app',
    allThere: 'Every call of the scenarios is still in the app.',
    changed: (n: number) => (n === 1 ? '1 call is no longer in the app' : `${n} calls are no longer in the app`),
    intro: 'The app changes its calls from one version to the next. Review each one: nothing changes until you confirm it.',
    site: (site: string, bundle: string, when: string) => `${site}: ${bundle}, ${when}`,
    notRead: (site: string, why: string) => `${site}: could not be read (${why})`,
    checkNow: 'Check now', checking: 'Checking…',
    checkHint: "Reads the public code of Test's and Stage's app (no sign-in) and looks for each scenario's calls",
    goneBoth: 'No longer on Test or Stage',
    goneTest: 'No longer on Test (Stage still makes it)',
    goneStage: 'Not on Stage yet (Test makes it)',
    whyBoth: 'The app no longer makes this call: change it for the new one or remove it from the scenario.',
    whyTest: "Test's new version no longer makes it. Change it when Stage is updated, or keep it if the script asks both versions.",
    whyStage: 'Stage runs an earlier version of the app: usually there is nothing to do.',
    words: (w: string) => `Not in the code: ${w}`,
    change: 'Change…', keep: 'Keep as is', keepHint: 'Hide it until the sites missing it change',
    choose: 'Change it to', other: 'Another path', remove: 'Remove the call from the scenario',
    willChange: (title: string) => `The scenario "${title}" changes:`,
    willClear: 'Its reference time is cleared (it was measured on the old call). Then its file in performance/ and the plan built from it are updated; if the plan is written by hand, it tells you.',
    confirm: 'Confirm the change', cancel: 'Cancel', applying: 'Changing…',
    kept: (n: number) => (n === 1 ? '1 call kept as is' : `${n} calls kept as is`), showKept: 'Show them again',
    done: (title: string) => `Scenario "${title}" changed`,
    rebuilt: (plans: string) => `Plan rebuilt: ${plans}`,
    byHand: (files: string) => `Change the plan of ${files} by hand: it is written by hand`,
    notInFiles: 'Its file in performance/ did not have that call',
    filesProblem: (why: string) => `performance/ was not changed: ${why}`,
    problem: {
      'no-folder': 'There is no performance/ folder: clone avm-perf to check the calls.',
      'no-script': 'Your copy of performance/ has no tools/callcheck.py: update it (git pull).',
      'no-python': 'Python 3 is missing. Install it from Terminal with xcode-select --install.',
    },
  },
};

type Texts = (typeof TEXT)['es'];

/** Where a call is missing, as the QA reads it, and how much it matters. */
function whereGone(sites: readonly PerfSite[], t: Texts): { label: string; why: string; tone: 'bad' | 'warn' | 'muted' } {
  if (sites.includes('test') && sites.includes('stage')) return { label: t.goneBoth, why: t.whyBoth, tone: 'bad' };
  if (sites.includes('test')) return { label: t.goneTest, why: t.whyTest, tone: 'warn' };
  return { label: t.goneStage, why: t.whyStage, tone: 'muted' };
}

/** What the QA reads after a change: the scenario, and what happened in performance/. */
export function appliedNotice(title: string, files: CallFilesOutcome, t: Texts): string {
  const parts = [t.done(title)];
  if ('problem' in files) parts.push(t.filesProblem(files.message));
  else {
    if (files.rebuilt.length) parts.push(t.rebuilt(files.rebuilt.join(', ')));
    if (files.byHand.length) parts.push(t.byHand(files.byHand.join(', ')));
    if (files.notInFiles) parts.push(t.notInFiles);
    for (const e of files.errors) parts.push(e);
  }
  return parts.join(' · ');
}

interface Props {
  calls: CallsState;
  items: readonly Scenario[];
  onPerf: (next: PerfState) => void;
  onScenario: (next: Scenario) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** Whether the scenarios' calls are still in each site's app, and what the QA confirms for the ones that are not (v1.46.0). */
export function CallChangesPanel({ calls, items, onPerf, onScenario, onNotice, onError }: Props) {
  const t = useText(TEXT);
  const lang = useLang();
  const now = useNow();
  const [asking, setAsking] = useState(false);
  const byId = new Map(items.map((s) => [s.id, s]));
  const titleOf = (id: string): string => {
    const s = byId.get(id);
    return s ? scenarioIn(s, lang).scenario.title : '';
  };
  const run = async (action: () => Promise<PerfState>): Promise<void> => {
    try {
      onPerf(await action());
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
  };
  const checkNow = async (): Promise<void> => {
    setAsking(true);
    await run(() => api.checkCalls());
    setAsking(false);
  };
  const busy = calls.running || asking;
  const sites = PERF_SITES.flatMap((site) => {
    const s = calls.sites[site];
    if (!s) return [];
    if (s.error) return [t.notRead(PERF_SITE_LABEL[site], s.error)];
    return [t.site(PERF_SITE_LABEL[site], s.bundle, relativeTime(s.checkedAt, now, lang))];
  });
  const hasError = PERF_SITES.some((site) => calls.sites[site]?.error);
  const quiet = calls.changes.length === 0 && !calls.problem && !hasError;

  return (
    <div className={`card scn-calls${quiet ? ' quiet' : ''}`}>
      <div className="scn-calls-top">
        <span className={`scn-calls-icon ${quiet ? 'text-ok' : 'text-warn'}`}>
          <Icon name={quiet ? 'check' : 'alert'} size={15} />
        </span>
        <div className="scn-calls-text">
          <b role="status">{calls.problem ? t.title : calls.changes.length ? t.changed(calls.changes.length) : t.allThere}</b>
          {calls.problem ? <span className="hint">{t.problem[calls.problem]}</span> : sites.length > 0 && <span className="hint">{sites.join(' · ')}</span>}
        </div>
        <button type="button" className="btn small" title={t.checkHint} disabled={busy} onClick={() => void checkNow()}>
          {busy ? <span className="spinner" /> : <Icon name="refresh" size={13} />} {busy ? t.checking : t.checkNow}
        </button>
      </div>
      {calls.changes.length > 0 && <p className="hint scn-calls-intro">{t.intro}</p>}
      {calls.changes.map((c) => (
        <CallRow
          key={`${c.scenarioId} ${c.method} ${c.path}`}
          change={c}
          title={titleOf(c.scenarioId)}
          t={t}
          onKeep={() => run(() => api.keepCall(c))}
          onApply={async (to) => {
            try {
              const result = await api.applyCall(c, to);
              onScenario(result.scenario);
              onPerf(result.perf);
              onNotice(appliedNotice(titleOf(c.scenarioId), result.files, t));
            } catch (e) {
              onError(e instanceof Error ? e.message : String(e));
            }
          }}
        />
      ))}
      {calls.kept > 0 && (
        <p className="hint scn-calls-kept">
          {t.kept(calls.kept)} ·{' '}
          <button type="button" className="link" onClick={() => void run(() => api.showKeptCalls())}>
            {t.showKept}
          </button>
        </p>
      )}
    </div>
  );
}

function CallRow({ change, title, t, onKeep, onApply }: { change: CallChange; title: string; t: Texts; onKeep: () => Promise<void>; onApply: (to: string | null) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string>(change.suggestions[0] ?? 'other');
  const [other, setOther] = useState(change.path);
  const [working, setWorking] = useState(false);
  const where = whereGone(change.sites, t);
  const to = choice === 'remove' ? null : choice === 'other' ? other.trim() : choice;
  const valid = to === null || (/^\/api\/[^\s?#]*$/.test(to) && to !== change.path);
  const act = async (action: () => Promise<void>): Promise<void> => {
    setWorking(true);
    await action();
    setWorking(false);
  };

  return (
    <div className="scn-call">
      <div className="scn-call-head">
        <div className="scn-call-what">
          <b>{title}</b>
          <code>
            {change.method} {change.path}
          </code>
          <span className={`scn-call-where tone-${where.tone}`}>{where.label}</span>
        </div>
        {!open && (
          <div className="scn-call-actions">
            <button type="button" className="btn small" disabled={working} onClick={() => setOpen(true)}>
              {t.change}
            </button>
            <button type="button" className="btn small" title={t.keepHint} disabled={working} onClick={() => void act(onKeep)}>
              {t.keep}
            </button>
          </div>
        )}
      </div>
      <p className="hint">
        {where.why}
        {change.words.length > 0 && <> {t.words(change.words.join(', '))}.</>}
      </p>
      {open && (
        <fieldset className="scn-call-form" disabled={working}>
          <legend>{t.choose}</legend>
          {change.suggestions.map((s) => (
            <label key={s} className="check">
              <input type="radio" name={`to-${change.scenarioId}-${change.path}`} checked={choice === s} onChange={() => setChoice(s)} />
              <code>
                {change.method} {s}
              </code>
            </label>
          ))}
          <label className="check">
            <input type="radio" name={`to-${change.scenarioId}-${change.path}`} checked={choice === 'other'} onChange={() => setChoice('other')} />
            {t.other}
            <input type="text" className="scn-call-other" aria-label={t.other} value={other} onChange={(e) => {
              setOther(e.target.value);
              setChoice('other');
            }} />
          </label>
          <label className="check">
            <input type="radio" name={`to-${change.scenarioId}-${change.path}`} checked={choice === 'remove'} onChange={() => setChoice('remove')} />
            {t.remove}
          </label>
          <div className="scn-call-confirm">
            <p>
              {t.willChange(title)}{' '}
              <code>
                {change.method} {change.path}
              </code>{' '}
              →{' '}
              {to === null ? <b>{t.remove.toLowerCase()}</b> : <code>{change.method} {to || '…'}</code>}
            </p>
            <p className="hint">{t.willClear}</p>
            <div className="scn-call-actions">
              <button type="button" className="btn small primary" disabled={!valid || working} onClick={() => void act(() => onApply(to))}>
                {working ? t.applying : t.confirm}
              </button>
              <button type="button" className="btn small" onClick={() => setOpen(false)}>
                {t.cancel}
              </button>
            </div>
          </div>
        </fieldset>
      )}
    </div>
  );
}
