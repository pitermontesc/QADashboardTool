import { HttpError } from './errors.js';

/*
 * One-line notices in Slack through an Incoming Webhook the tester creates for themselves (their own
 * DM or a private channel). The webhook URL is a secret: it is only sent to hooks.slack.com.
 */

const TIMEOUT_MS = 15_000;

/** Text for Slack's mrkdwn: one line, no emoji, and &, < and > escaped so a summary cannot make a link or a mention. */
export function slackText(text: string): string {
  return text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `[<https://…/browse/AVM-7416|AVM-7416>] [summary] [assignee] - bug found on [AVM-7266]`: exactly one line. */
export function bugSlackLine(site: string, key: string, summary: string, assignee: string, source: string): string {
  const url = `${site.replace(/\/+$/, '')}/browse/${encodeURIComponent(key)}`;
  return `[<${url}|${key}>] [${slackText(summary)}] [${slackText(assignee)}] - bug found on [${slackText(source)}]`;
}

/** Posts one message to the webhook; Slack's own answer on failure (invalid_payload, no_service…). */
export async function postSlack(webhook: string, text: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (!webhook) throw new HttpError(409, 'Add a Slack webhook in Types & settings first');
  let response: Response;
  try {
    response = await fetchImpl(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, 'Could not connect to Slack (check your connection)');
  }
  if (response.ok) return;
  const detail = (await response.text().catch(() => '')).trim().slice(0, 200);
  throw new HttpError(502, `Slack responded ${response.status}${detail ? `: ${detail}` : ''}`);
}
