import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPORT_SPANS, isEmptyReport, periodFileName, reportPeriod, type ReportPeriod, type WorkReport } from '../shared/workReport.js';

/** File names the app writes in the reports folder. */
const REPORT_FILE = /^qa-report-(week-)?\d{4}-\d{2}(-\d{2})?\.html$/;

export interface SavedReport {
  name: string;
  savedAt: number;
}

/**
 * Keeps a copy of the last finished week and month in `dir`: each one is written once, the first
 * time the app runs after it ends, and only if something was tested in it. A file already there is
 * never rewritten, so a report keeps what it said when its period closed.
 */
export function saveFinishedReports(
  dir: string,
  build: (period: ReportPeriod) => WorkReport,
  render: (report: WorkReport) => string,
  today: Date = new Date(),
): string[] {
  const written: string[] = [];
  for (const span of REPORT_SPANS) {
    const period = reportPeriod(span, today, 1);
    const name = `${periodFileName(period)}.html`;
    const file = path.join(dir, name);
    if (existsSync(file)) continue;
    const report = build(period);
    if (isEmptyReport(report)) continue;
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, render(report), { flag: 'wx' });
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
