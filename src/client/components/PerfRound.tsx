import { perfProgress, perfSeconds, stopsRound } from '../../shared/perf';
import { perfPlan } from '../../shared/scenarios';
import { PERF_SITE_LABEL } from '../../shared/perfReport';
import type { PerfState, Scenario } from '../../shared/types';
import { useText } from '../i18n';
import { useNow } from '../useNow';
import { PerfProblemNote, StopButton } from './PerfCheckPanel';

const TEXT = {
  es: {
    one: (title: string) => `Comprobando: ${title}`,
    many: (n: number, total: number, title: string) => `Comprobando ${n} de ${total}: ${title}`,
    on: (site: string) => `en ${site}`,
    left: (min: number) => (min < 1 ? 'Falta menos de un minuto' : `Faltan unos ${min} min`),
    meanwhile: 'Puedes seguir usando la app; te avisa al terminar.',
    stop: 'Detener', stopAll: 'Detener todo',
    live: 'Ver en vivo', liveHint: 'Ver lo que hace cada escenario, línea por línea',
  },
  en: {
    one: (title: string) => `Checking: ${title}`,
    many: (n: number, total: number, title: string) => `Checking ${n} of ${total}: ${title}`,
    on: (site: string) => `on ${site}`,
    left: (min: number) => (min < 1 ? 'Less than a minute left' : `About ${min} min left`),
    meanwhile: 'You can keep using the app; it tells you when it ends.',
    stop: 'Stop', stopAll: 'Stop all',
    live: 'See it live', liveHint: 'See what each scenario does, line by line',
  },
};

/** The round in progress, always in view; when it could not go on, why and how to fix it. */
export function PerfRound({ items, perf, onStopAll, onLive }: { items: readonly Scenario[]; perf: PerfState; onStopAll: () => Promise<void>; onLive?: () => void }) {
  const t = useText(TEXT);
  const now = useNow(1000);
  const byId = new Map(items.map((s) => [s.id, s]));
  const progress = perfProgress(perf, (id) => perfSeconds(byId.has(id) ? perfPlan(byId.get(id)!) : null), now);
  if (!progress) {
    const blocked = Object.values(perf.problems).find(stopsRound);
    return blocked ? <div className="card perf-round blocked"><PerfProblemNote code={blocked} site={perf.round?.site} /></div> : null;
  }
  const title = byId.get(perf.running!.scenarioId)?.title ?? '';
  const { position, total, fraction, secondsLeft } = progress;
  return (
    <div className="card perf-round">
      <span className="spinner" />
      <div className="perf-round-text">
        <b role="status">{total > 1 ? t.many(position, total, title) : t.one(title)}</b>
        <span className="hint">{t.on(PERF_SITE_LABEL[perf.round?.site ?? 'test'])} · {t.left(Math.round(secondsLeft / 60))}. {t.meanwhile}</span>
      </div>
      {onLive && (
        <button type="button" className="btn small" title={t.liveHint} onClick={onLive}>
          {t.live}
        </button>
      )}
      <StopButton key={perf.round?.startedAt} label={total > 1 ? t.stopAll : t.stop} onStop={onStopAll} />
      <span className="perf-progress" aria-hidden><i style={{ width: `${fraction * 100}%` }} /></span>
    </div>
  );
}
