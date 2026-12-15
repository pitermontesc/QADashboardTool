import type { Automation } from '../../shared/types';
import { useLang, useText } from '../i18n';
import { KIND_LABEL, elapsedMin } from './Automations';

const TEXT = {
  es: {
    running: 'En curso', many: (n: number) => `${n} en curso`,
    queued: (n: number) => `${n} en cola`, see: 'Ver el progreso',
  },
  en: {
    running: 'Running', many: (n: number) => `${n} running`,
    queued: (n: number) => `${n} queued`, see: 'See progress',
  },
};

interface RunningIndicatorProps {
  active: Automation[];
  queued: number;
  onClick: () => void;
}

/**
 * What is running and queued, in the header. Where it does not fit, the header hides its parts one by one
 * (`run-…`, see fitHeader): the tooltip and the accessible name always say it all.
 */
export function RunningIndicator({ active, queued, onClick }: RunningIndicatorProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const [one] = active;
  const kind = one ? KIND_LABEL[lang][one.kind] : '';
  const what = !one ? '' : active.length > 1 ? t.many(active.length) : one.target || kind;
  const minutes = one && active.length === 1 ? `${elapsedMin(one)} min` : '';
  // A ticket says by itself that it is the orchestrator; "STG" needs its "Smoke".
  const single = active.length === 1 && one!.target !== '';
  const full = [
    active.length === 1 && t.running, active.length > 0 && (single ? `${kind} ${what}` : what), minutes, queued > 0 && t.queued(queued),
  ].filter(Boolean).join(' · ');

  return (
    <button className="running-indicator" onClick={onClick} title={`${full} · ${t.see}`} aria-label={full}>
      <i className="run-dot" />
      <span>
        {active.length === 1 && <span className="run-lead">{t.running} · </span>}
        {single && <span className={one!.kind === 'orchestrator' ? 'run-lead' : undefined}>{kind} </span>}
        {what}
        {minutes && <span className="run-min"> · {minutes}</span>}
        {queued > 0 && (active.length > 0 ? <span className="run-queued"> · {t.queued(queued)}</span> : t.queued(queued))}
      </span>
    </button>
  );
}
