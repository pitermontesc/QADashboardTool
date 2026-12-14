import { candidateReason } from '../../shared/queue';
import type { NextStep, Streak } from '../../shared/momentum';
import type { JiraTicket } from '../../shared/types';
import { useLang, useText } from '../i18n';
import { Icon } from './icons';

const TEXT = {
  es: {
    yourDay: 'Tu día',
    goalOf: (n: number, goal: number) => `${n} de ${goal} ${goal === 1 ? 'registro' : 'registros'}`,
    goalMet: 'Meta del día cumplida',
    goalLeft: (k: number) => (k === 1 ? 'Te falta 1 para la meta' : `Te faltan ${k} para la meta`),
    todayLine: (cases: number, bugs: number) => `${cases} casos · ${bugs} ${bugs === 1 ? 'bug' : 'bugs'} hoy`,
    goalLabel: (n: number, goal: number) => `Meta diaria: ${n} de ${goal}`,
    streak: (n: number): string => (n === 1 ? 'día seguido' : 'días seguidos'),
    streakNone: 'Sin racha',
    streakSafe: 'Hoy ya cuenta',
    streakKeep: 'Registra algo hoy para mantenerla',
    streakStart: 'Registra algo hoy para empezar una',
    record: (n: number) => `Récord: ${n} ${n === 1 ? 'día' : 'días'}`,
    isRecord: '¡Es tu récord!',
    streakTitle: 'Días seguidos con al menos un registro. Los fines de semana sin registros no la cortan; las ejecuciones en modo prueba no cuentan.',
    next: 'Siguiente paso',
    validateTitle: (key: string, site: string) => `Validar ${key} en ${site}`,
    validate: 'Validar',
    logTitle: (key: string) => `Registrar un test de ${key}`,
    log: 'Registrar',
    clearTitle: 'Todo al día',
    clearHint: 'Ningún ticket te espera. Buen momento para un smoke o una sesión exploratoria.',
    starting: 'Iniciando…',
  },
  en: {
    yourDay: 'Your day',
    goalOf: (n: number, goal: number) => `${n} of ${goal} ${goal === 1 ? 'run' : 'runs'}`,
    goalMet: 'Daily goal met',
    goalLeft: (k: number) => `${k} more to reach your goal`,
    todayLine: (cases: number, bugs: number) => `${cases} cases · ${bugs} ${bugs === 1 ? 'bug' : 'bugs'} today`,
    goalLabel: (n: number, goal: number) => `Daily goal: ${n} of ${goal}`,
    streak: (n: number): string => (n === 1 ? 'day in a row' : 'days in a row'),
    streakNone: 'No streak',
    streakSafe: 'Today already counts',
    streakKeep: 'Log something today to keep it',
    streakStart: 'Log something today to start one',
    record: (n: number) => `Best: ${n} ${n === 1 ? 'day' : 'days'}`,
    isRecord: 'Your best ever!',
    streakTitle: 'Days in a row with at least one run. Weekends without runs do not break it; runs in test mode do not count.',
    next: 'Next step',
    validateTitle: (key: string, site: string) => `Validate ${key} on ${site}`,
    validate: 'Validate',
    logTitle: (key: string) => `Log a test for ${key}`,
    log: 'Log test',
    clearTitle: 'All caught up',
    clearHint: 'No ticket is waiting for you. A good time for a smoke test or an exploratory session.',
    starting: 'Starting…',
  },
};

/** Ring that fills toward the daily goal. */
function GoalRing({ done, goal, label }: { done: number; goal: number; label: string }) {
  const r = 30;
  const length = 2 * Math.PI * r;
  const fraction = Math.min(1, done / Math.max(1, goal));
  return (
    <svg className={`goal-ring${done >= goal ? ' met' : ''}`} viewBox="0 0 76 76" width="76" height="76" role="img" aria-label={label}>
      <circle className="track" cx="38" cy="38" r={r} />
      <circle
        className="fill"
        cx="38"
        cy="38"
        r={r}
        strokeDasharray={`${length * fraction} ${length}`}
        transform="rotate(-90 38 38)"
      />
      <text x="38" y="38" dominantBaseline="central" textAnchor="middle">
        {done >= goal ? '✓' : `${done}/${goal}`}
      </text>
    </svg>
  );
}

function Flame() {
  return (
    <svg className="flame" viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path d="M12 2.5c.6 3.2-1.4 5-3 6.9C7.6 11 6.5 12.7 6.5 15a5.5 5.5 0 0 0 11 0c0-2.5-1.2-4.2-2.3-5.6-.3 1.4-1 2.4-2 2.9.4-3.4-.2-6.7-1.2-9.8Z" />
    </svg>
  );
}

interface TodayPanelProps {
  runsToday: number;
  casesToday: number;
  bugsToday: number;
  goal: number;
  streak: Streak;
  step: NextStep;
  /** Ticket whose orchestrator is being launched. */
  launching: string | null;
  now: number;
  onOrchestrate: (ticket: JiraTicket) => void;
  onTicket: (ticket: JiraTicket) => void;
}

/** The top of the dashboard: progress toward today's goal, the streak, and the one thing to do next. */
export function TodayPanel({ runsToday, casesToday, bugsToday, goal, streak, step, launching, now, onOrchestrate, onTicket }: TodayPanelProps) {
  const lang = useLang();
  const t = useText(TEXT);
  const left = Math.max(0, goal - runsToday);
  return (
    <div className="card today-panel">
      <div className="tp-goal">
        <GoalRing done={runsToday} goal={goal} label={t.goalLabel(runsToday, goal)} />
        <div>
          <div className="tp-eyebrow">{t.yourDay}</div>
          <div className="tp-big">{t.goalOf(runsToday, goal)}</div>
          <div className={left === 0 ? 'tp-sub text-ok' : 'tp-sub'}>{left === 0 ? t.goalMet : t.goalLeft(left)}</div>
          <div className="tp-sub">{t.todayLine(casesToday, bugsToday)}</div>
        </div>
      </div>

      <div className={`tp-streak${streak.current > 0 ? ' lit' : ''}`} title={t.streakTitle}>
        <Flame />
        <div>
          <div className="tp-big">
            {streak.current > 0 ? <><b>{streak.current}</b> {t.streak(streak.current)}</> : t.streakNone}
          </div>
          <div className="tp-sub">{streak.today ? t.streakSafe : streak.current > 0 ? t.streakKeep : t.streakStart}</div>
          {streak.best > 1 && streak.current === streak.best ? (
            <div className="tp-sub tp-record">{t.isRecord}</div>
          ) : streak.best > 0 && <div className="tp-sub">{t.record(streak.best)}</div>}
        </div>
      </div>

      <div className="tp-next">
        <div className="tp-eyebrow">{t.next}</div>
        {step.kind === 'validate' ? (
          <>
            <div className="tp-next-row">
              <div className="tp-next-text">
                <div className="tp-big">{t.validateTitle(step.candidate.ticket.key, step.candidate.site.name)}</div>
                <div className="tp-sub tp-summary">{step.candidate.ticket.summary}</div>
                <div className="tp-sub">{candidateReason(step.candidate, lang, now)}</div>
              </div>
              <button
                className="btn primary"
                onClick={() => onOrchestrate(step.candidate.ticket)}
                disabled={launching !== null}
              >
                <Icon name="play" size={14} /> {launching === step.candidate.ticket.key ? t.starting : t.validate}
              </button>
            </div>
          </>
        ) : step.kind === 'log' ? (
          <div className="tp-next-row">
            <div className="tp-next-text">
              <div className="tp-big">{t.logTitle(step.ticket.key)}</div>
              <div className="tp-sub tp-summary">{step.ticket.summary}</div>
            </div>
            <button className="btn primary" onClick={() => onTicket(step.ticket)}>
              <Icon name="plus" size={14} /> {t.log}
            </button>
          </div>
        ) : (
          <div className="tp-next-row">
            <div className="tp-next-text">
              <div className="tp-big">{t.clearTitle}</div>
              <div className="tp-sub">{t.clearHint}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
