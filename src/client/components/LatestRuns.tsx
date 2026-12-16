import { useMemo, useRef, useState } from 'react';
import { sortRuns } from '../../shared/stats';
import type { Settings, TestRun } from '../../shared/types';
import { useText } from '../i18n';
import { RunsTable } from './ui';

/** Runs on each page. */
export const LATEST_PAGE = 8;

const TEXT = {
  es: {
    title: 'Últimos registros', range: (from: number, to: number, total: number) => `${from}–${to} de ${total}`,
    pages: 'Páginas de registros', pagesFoot: 'Páginas de registros, al pie', newer: '← Más recientes', older: 'Más antiguos →',
  },
  en: {
    title: 'Latest runs', range: (from: number, to: number, total: number) => `${from}–${to} of ${total}`,
    pages: 'Pages of runs', pagesFoot: 'Pages of runs, at the end', newer: '← Newer', older: 'Older →',
  },
};

/**
 * Every run, newest first, a page at a time. The buttons are above and below the list: runs with
 * long notes make a page much taller than the window, and the ones above are out of sight at its end.
 */
export function LatestRuns({ runs, settings }: { runs: TestRun[]; settings: Settings }) {
  const t = useText(TEXT);
  const rows = useMemo(() => sortRuns(runs), [runs]);
  const [wanted, setWanted] = useState(0);
  // Runs may be deleted while an old page is open: it never stays past the last one.
  const lastPage = Math.max(0, Math.ceil(rows.length / LATEST_PAGE) - 1);
  const page = Math.min(wanted, lastPage);
  const from = page * LATEST_PAGE;
  const shown = rows.slice(from, from + LATEST_PAGE);
  const card = useRef<HTMLDivElement>(null);
  const pager = (foot: boolean) => {
    const go = (to: number) => {
      setWanted(to);
      // From the end of a page, the next one is read from its start.
      if (foot) card.current?.scrollIntoView({ block: 'start' });
    };
    return (
      <div className={foot ? 'pager pager-foot' : 'pager'} role="group" aria-label={foot ? t.pagesFoot : t.pages}>
        <span className="hint" aria-live={foot ? undefined : 'polite'}>{t.range(from + 1, from + shown.length, rows.length)}</span>
        <button className="btn small" disabled={page === 0} onClick={() => go(page - 1)}>{t.newer}</button>
        <button className="btn small" disabled={page === lastPage} onClick={() => go(page + 1)}>{t.older}</button>
      </div>
    );
  };

  return (
    <div className="card latest-runs" ref={card}>
      <div className="card-head">
        <h3 style={{ margin: 0 }}>{t.title}</h3>
        {lastPage > 0 && pager(false)}
      </div>
      <div className="tablewrap">
        <RunsTable runs={shown} settings={settings} />
      </div>
      {lastPage > 0 && pager(true)}
    </div>
  );
}
