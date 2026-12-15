import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isEmptyReport, periodFileName, reportPeriod, type ReportPeriod, type WorkReport } from '../shared/workReport.js';

/** File names the app writes in the reports folder. */
const REPORT_FILE = /^qa-report-((week|sprint)-)?\d{4}-\d{2}(-\d{2})?\.html$/;

export interface SavedReport {
  name: string;
  savedAt: number;
}

/** The last finished week and month, and sprint when the board gave one, whose reports are not in `dir` yet. */
export const unsavedPeriods = (dir: string, today: Date, sprint: ReportPeriod | null = null): ReportPeriod[] =>
  [reportPeriod('week', today, 1), reportPeriod('month', today, 1), ...(sprint ? [sprint] : [])].filter(
    (period) => !existsSync(path.join(dir, `${periodFileName(period)}.html`)),
  );

/**
 * Keeps a copy of the last finished week, month and sprint in `dir`: each one is written once, the first
 * time the app runs after it ends, and only if something was done in it; `build` gives null for one
 * that must wait for a later call. A file already there is
 * never rewritten, so a report keeps what it said when its period closed.
 */
export function saveFinishedReports(
  dir: string,
  build: (period: ReportPeriod) => WorkReport | null,
  render: (report: WorkReport) => string,
  today: Date = new Date(),
  sprint: ReportPeriod | null = null,
): string[] {
  const written: string[] = [];
  for (const period of unsavedPeriods(dir, today, sprint)) {
    const name = `${periodFileName(period)}.html`;
    const report = build(period);
    if (!report || isEmptyReport(report)) continue;
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, name), render(report), { flag: 'wx' });
    written.push(name);
  }
  return written;
}

/** The reports the app saved, newest first. */
export function listSavedReports(dir: string): SavedReport[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => REPORT_FILE.test(name))
    .map((name) => ({ name, savedAt: statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.savedAt - a.savedAt || b.name.localeCompare(a.name));
}
