import { RESULT_META, resultLabel } from '../../shared/defaults';
import { formatDmy } from '../../shared/dates';
import { parseJiraBoardUrl } from '../../shared/jiraBoard';
import { siteForStatus } from '../../shared/orchestrator';
import { isReleaseGate } from '../../shared/queue';
import type { JiraConnection, JiraState, QaConfig, Result, Settings, TestRun, TestType } from '../../shared/types';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from './icons';
import { useLang, useText } from '../i18n';

export function findType(settings: Settings, id: string): TestType {
  const unknown = settings.language === 'en' ? '(deleted type)' : '(tipo eliminado)';
  return settings.types.find((t) => t.id === id) ?? { id: '', name: unknown, major: false, color: '#888888' };
}

export function ResultPill({ result }: { result: Result }) {
  const { color } = RESULT_META[result];
  const label = resultLabel(result, useLang());
  return (
    <span className="pill" style={{ color, border: `1px solid ${color}` }}>
      {label}
    </span>
  );
}

/**
 * Style for text in a test type's color: the `.type-ink` class darkens it in light mode and
 * lightens it in dark mode, so every palette color stays readable (≥ 4.5:1) in both themes.
 */
export const typeInk = (color: string): CSSProperties => ({ '--type': color }) as CSSProperties;

export function TypeTag({ type }: { type: TestType }) {
  return (
    <span className="tag type-ink" style={typeInk(type.color)}>
      {type.major && <span className="star">★ </span>}
      {type.name}
    </span>
  );
}

export function TicketLink({ ticket, base }: { ticket: string; base: string }) {
  const title = useText({ es: 'Abrir en Jira', en: 'Open in Jira' });
  if (!ticket) return null;
  if (!/^https?:\/\//i.test(base)) return <>{ticket}</>;
  return (
    <a className="ticket-link" href={base + encodeURIComponent(ticket)} target="_blank" rel="noopener noreferrer" title={title}>
      {ticket}
    </a>
  );
}

export function Cases({ run }: { run: TestRun }) {
  if (run.passed === null && run.failed === null && run.blocked === null) return <span className="hint">—</span>;
  return (
    <>
      <span style={{ color: 'var(--ok)' }}>{run.passed ?? 0}</span> /{' '}
      <span style={{ color: 'var(--bad)' }}>{run.failed ?? 0}</span> /{' '}
      <span style={{ color: 'var(--warn)' }}>{run.blocked ?? 0}</span>
    </>
  );
}

interface RunsTableProps {
  runs: TestRun[];
  settings: Settings;
  /** Per-row actions cell; if omitted the table is read-only. */
  actions?: (run: TestRun) => ReactNode;
  /** Message when `runs` is empty; defaults to the "no runs yet" one. */
  empty?: string;
}

const TABLE_TEXT = {
  es: {
    empty: 'No hay registros todavía. Pulsa un ticket de Jira o “Nuevo registro” para empezar.',
    head: ['Fecha', 'Tipo', 'Título', 'Ticket', 'Amb.', 'Resultado', 'Casos P/F/B', 'Bugs', 'Min'],
    testMode: 'Modo prueba',
    testModeHint: 'Ensayo: no cuenta en los números ni en los gráficos del dashboard',
  },
  en: {
    empty: 'No runs yet. Click a Jira ticket or “New run” to get started.',
    head: ['Date', 'Type', 'Title', 'Ticket', 'Env.', 'Result', 'Cases P/F/B', 'Bugs', 'Min'],
    testMode: 'Test mode',
    testModeHint: 'Rehearsal: not counted in the dashboard numbers or charts',
  },
};

export function RunsTable({ runs, settings, actions, empty }: RunsTableProps) {
  const lang = useLang();
  const t = TABLE_TEXT[lang];
  if (runs.length === 0) {
    return <div className="empty-msg">{empty ?? t.empty}</div>;
  }
  return (
    <table>
      <thead>
        <tr>
          {t.head.map((label, i) => (
            <th key={label} title={i === 6 ? 'passed / failed / blocked' : undefined}>{label}</th>
          ))}
          {actions && <th />}
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => (
          <tr key={run.id}>
            <td className="num">{formatDmy(run.date, lang)}</td>
            <td><TypeTag type={findType(settings, run.typeId)} /></td>
            <td>
              {run.title}
              {run.testMode && <span className="test-mode" title={t.testModeHint}>{t.testMode}</span>}
              {run.notes && <div className="notes">{run.notes}</div>}
            </td>
            <td className="num"><TicketLink ticket={run.ticket} base={settings.ticketBase} /></td>
            <td>{run.env}</td>
            <td><ResultPill result={run.result} /></td>
            <td className="num"><Cases run={run} /></td>
            <td className="num">{run.bugs || ''}</td>
            <td className="num">{run.minutes || ''}</td>
            {actions && <td className="num acts">{actions(run)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const JIRA_TONE: Record<JiraConnection, string> = { none: 'muted', pending: 'warn', connected: 'ok', error: 'bad' };
const JIRA_TEXT = {
  es: { none: 'No conectado', pending: 'Sin probar', connected: 'Conectado', error: 'Error de conexión', loading: 'Conectando…' },
  en: { none: 'Not connected', pending: 'Not tested', connected: 'Connected', error: 'Connection error', loading: 'Connecting…' },
};

/** Jira connection status indicator, with the site and board as detail. */
export function JiraStatus({ jira, loading, detail = true }: { jira: JiraState; loading: boolean; detail?: boolean }) {
  const t = JIRA_TEXT[useLang()];
  const meta = loading ? { label: t.loading, tone: 'prog' } : { label: t[jira.connection], tone: JIRA_TONE[jira.connection] };
  const board = parseJiraBoardUrl(jira.board);
  const where = jira.site ? `${jira.site.replace(/^https?:\/\//, '').replace(/\.atlassian\.net$/, '')}${board ? ` · board ${board.boardId}` : ''}` : '';
  return (
    <span className={`status-pill tone-${meta.tone}${loading ? ' pulsing' : ''}`} role="status" title={jira.connection === 'error' ? jira.error ?? '' : where}>
      <i />
      {meta.label}
      {detail && where && jira.connection !== 'none' ? <span className="status-detail">{where}</span> : null}
    </span>
  );
}

/**
 * Color tone for a Jira ticket status. A status configured for a site takes that site's color (the
 * release gate's in the staging tone), so renaming statuses keeps the colors; any other status is
 * muted unless its name says it is done or blocked.
 */
export function ticketTone(status: string, qa: QaConfig): string {
  const site = siteForStatus(status, qa);
  if (site) return isReleaseGate(site) ? 'stage' : 'prog';
  const s = status.toLowerCase();
  if (/passed|done|closed|resuel/.test(s)) return 'ok';
  if (/block/.test(s)) return 'bad';
  return 'muted';
}

/** Keyboard shortcut rendered as keys (⌘N). */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl+';

/**
 * Opens a <dialog> as a modal when it mounts. Dialogs close by unmounting, which the browser does not
 * treat as a close, so focus would drop to the page: when it unmounts, focus goes back to whatever had
 * it before it opened (the button that opened it), if that is still on the page.
 */
export function useModalDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  // Read on the first render, before the dialog takes focus (StrictMode re-runs effects, not this).
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  useEffect(
    () => () => {
      if (opener?.isConnected) opener.focus();
    },
    [opener],
  );
  return ref;
}

export { Icon };

/** A button with a list of secondary actions. It closes on a choice, outside it and with Escape. */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent): void => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button ref={button} className="btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{label} <Icon name="chevron" size={13} /></button>
      {open && <div className="menu-list" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}
