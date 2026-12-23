import { findSite, isTestRunRef, isTicketKey, orchestratorCommand, regressionCommand, smokeCommand } from '../shared/orchestrator.js';
import type { QaConfig, QaSite, TesterApprovals } from '../shared/types.js';
import { HttpError } from './errors.js';

/*
 * Claude Code prompts for each skill, using the skills and sites from the settings. They go
 * as a process argument (never through a shell); inputs are validated anyway.
 */

/** "QA or STG", "QA, STG or PROD"… (translated to Spanish with the error message). */
export const orList = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;

/** QA orchestrator on a ticket, on the site its Jira status maps to; with full coverage, every agent of the skill runs whatever the ticket size. */
export function orchestratorPrompt(key: string, site: QaSite, qa: QaConfig, extra = '', fullCoverage = false, approvals: TesterApprovals | null = null): string {
  if (!isTicketKey(key)) throw new HttpError(400, `Invalid ticket: ${key}`);
  return `${orchestratorCommand(key, site, qa, fullCoverage, approvals)}${extra}`;
}

/** Regression runner; without a test run, the skill creates one (in test mode it reads the most recent one). */
export function regressionPrompt(run: string, qa: QaConfig, extra = '', dryRun = false): string {
  if (!isTestRunRef(run, qa.testRunHosts)) {
    throw new HttpError(400, `Invalid test run: paste its link (${qa.testRunHosts.join(', ') || 'no domains configured'}) or its ID (e.g. #b333fb92)`);
  }
  return `${regressionCommand(run, qa, dryRun)}${extra}`;
}

/** Smoke tester on one of the configured sites. */
export function smokePrompt(siteId: unknown, qa: QaConfig, extra = ''): string {
  const site = findSite(siteId, qa);
  if (!site) throw new HttpError(400, `That site does not exist: choose ${orList(qa.sites.map((s) => s.name))}`);
  return `${smokeCommand(site, qa)}${extra}`;
}
