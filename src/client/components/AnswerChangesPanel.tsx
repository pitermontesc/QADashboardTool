import { useState } from 'react';
import { relativeTime } from '../../shared/dates';
import { PERF_SITE_LABEL } from '../../shared/perfReport';
import { scenarioIn } from '../../shared/scenarios';
import type { AnswerChange, PerfState, Scenario } from '../../shared/types';
import { api } from '../api';
import { useLang, useText } from '../i18n';
import { useNow } from '../useNow';
import { Icon } from './icons';

const TEXT = {
  es: {
    changed: (n: number) => (n === 1 ? '1 respuesta cambió' : `${n} respuestas cambiaron`),
    intro: 'Comparadas con la última forma que aceptaste de cada respuesta: los nombres y tipos de sus campos, nunca sus valores. Nada cambia hasta que lo confirmes.',
    seen: (site: string, when: string) => `En ${site}, ${when}`,
    readsGone: (fields: string, script: string) => `El script lee ${fields}: cámbialo en ${script} y vuelve a comprobar el escenario.`,
    notRead: 'El script no lee estos campos. Revisa si el cambio importa para el escenario.',
    onlyAdded: 'Solo trae campos nuevos: no afecta al script.',
    gone: 'Ya no vienen',
    retyped: 'Cambiaron de tipo',
    added: 'Nuevos',
    more: (n: number) => `y ${n} más`,
    whole: '(la respuesta)',
    accept: 'Aceptar la respuesta nueva…',
    willAccept: (site: string) => `Las próximas comprobaciones en ${site} compararán esta llamada con la respuesta nueva.`,
    fixFirst: (fields: string) => `El script sigue leyendo ${fields}: acéptala cuando lo hayas cambiado, o la comprobación seguirá fallando.`,
    confirm: 'Confirmar', cancel: 'Cancelar', accepting: 'Aceptando…',
    done: (title: string) => `Respuesta aceptada en «${title}»`,
  },
  en: {
    changed: (n: number) => (n === 1 ? '1 answer changed' : `${n} answers changed`),
    intro: 'Compared with the last shape you accepted of each answer: the names and types of its fields, never their values. Nothing changes until you confirm it.',
    seen: (site: string, when: string) => `On ${site}, ${when}`,
    readsGone: (fields: string, script: string) => `The script reads ${fields}: change it in ${script} and check the scenario again.`,
    notRead: 'The script does not read these fields. Check whether the change matters to the scenario.',
    onlyAdded: 'It only brings new fields: the script is not affected.',
    gone: 'No longer there',
    retyped: 'Changed type',
    added: 'New',
    more: (n: number) => `and ${n} more`,
    whole: '(the answer)',
    accept: 'Accept the new answer…',
    willAccept: (site: string) => `The next checks on ${site} will compare this call with the new answer.`,
    fixFirst: (fields: string) => `The script still reads ${fields}: accept it once you changed it, or the check will keep failing.`,
    confirm: 'Confirm', cancel: 'Cancel', accepting: 'Accepting…',
    done: (title: string) => `Answer accepted in "${title}"`,
  },
};

type Texts = (typeof TEXT)['es'];

/** How a field reads on screen: `items[].id` for `$.items[].id`. */
export function fieldName(path: string, t: Pick<Texts, 'whole'>): string {
  return path === '$' ? t.whole : path.replace(/^\$\.?/, '');
}

/** At most 8 fields, and how many more. */
function fieldList(paths: readonly string[], t: Texts): string {
  const shown = paths.slice(0, 8).join(', ');
  return paths.length > 8 ? `${shown} ${t.more(paths.length - 8)}` : shown;
}

/** What the change means for the scenario, and how much it matters. */
function meaning(c: AnswerChange, t: Texts): { why: string; tone: 'bad' | 'warn' | 'muted' } {
  if (c.read.length) return { why: t.readsGone(c.read.map((p) => fieldName(p, t)).join(', '), c.script.replace(/^performance\//, '')), tone: 'bad' };
  if (c.gone.length || c.retyped.length) return { why: t.notRead, tone: 'warn' };
  return { why: t.onlyAdded, tone: 'muted' };
}

interface Props {
  answers: readonly AnswerChange[];
  items: readonly Scenario[];
  onPerf: (next: PerfState) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** The answers of the scenarios' calls that no longer have the shape the QA accepted, for the QA to confirm (v1.47.0). */
export function AnswerChangesPanel({ answers, items, onPerf, onNotice, onError }: Props) {
  const t = useText(TEXT);
  const lang = useLang();
  const now = useNow();
  if (answers.length === 0) return null;
  const byId = new Map(items.map((s) => [s.id, s]));
  const titleOf = (id: string): string => {
    const s = byId.get(id);
    return s ? scenarioIn(s, lang).scenario.title : '';
  };

  return (
    <div className="card scn-calls scn-answers">
      <div className="scn-calls-top">
        <span className="scn-calls-icon text-warn">
          <Icon name="alert" size={15} />
        </span>
        <div className="scn-calls-text">
          <b role="status">{t.changed(answers.length)}</b>
          <span className="hint">{t.intro}</span>
        </div>
      </div>
      {answers.map((c) => (
        <AnswerRow
          key={`${c.site} ${c.scenarioId} ${c.call}`}
          change={c}
          title={titleOf(c.scenarioId)}
          when={t.seen(PERF_SITE_LABEL[c.site], relativeTime(c.at, now, lang))}
          t={t}
          onAccept={async () => {
            try {
              onPerf(await api.acceptAnswer({ scenarioId: c.scenarioId, site: c.site, call: c.call }));
              onNotice(t.done(titleOf(c.scenarioId)));
            } catch (e) {
              onError(e instanceof Error ? e.message : String(e));
            }
          }}
        />
      ))}
    </div>
  );
}

function AnswerRow({ change, title, when, t, onAccept }: { change: AnswerChange; title: string; when: string; t: Texts; onAccept: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const { why, tone } = meaning(change, t);
  const site = PERF_SITE_LABEL[change.site];
  const name = (p: string) => fieldName(p, t);

  return (
    <div className="scn-call">
      <div className="scn-call-head">
        <div className="scn-call-what">
          <b>{title}</b>
          <code>{change.call}</code>
          <span className={`scn-call-where tone-${tone}`}>{when}</span>
        </div>
        {!open && (
          <div className="scn-call-actions">
            <button type="button" className="btn small" onClick={() => setOpen(true)}>
              {t.accept}
            </button>
          </div>
        )}
      </div>
      <p className="hint">{why}</p>
      <ul className="scn-answer-fields">
        {change.gone.length > 0 && (
          <li>
            {t.gone}: <code>{fieldList(change.gone.map(name), t)}</code>
          </li>
        )}
        {change.retyped.length > 0 && (
          <li>
            {t.retyped}:{' '}
            <code>
              {fieldList(
                change.retyped.map((r) => `${name(r.path)} (${r.was} → ${r.now})`),
                t,
              )}
            </code>
          </li>
        )}
        {change.added.length > 0 && (
          <li>
            {t.added}: <code>{fieldList(change.added.map(name), t)}</code>
          </li>
        )}
      </ul>
      {open && (
        <div className="scn-call-confirm">
          <p>{t.willAccept(site)}</p>
          {change.read.length > 0 && <p className="hint">{t.fixFirst(change.read.map(name).join(', '))}</p>}
          <div className="scn-call-actions">
            <button
              type="button"
              className="btn small primary"
              disabled={working}
              onClick={() => {
                setWorking(true);
                void onAccept().finally(() => setWorking(false));
              }}
            >
              {working ? t.accepting : t.confirm}
            </button>
            <button type="button" className="btn small" disabled={working} onClick={() => setOpen(false)}>
              {t.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
