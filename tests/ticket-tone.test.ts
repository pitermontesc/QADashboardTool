import { describe, expect, it } from 'vitest';
import { ticketTone } from '../src/client/components/ui';
import { defaultQaConfig } from '../src/shared/orchestrator';

/**
 * Contract (v1.23.1): a ticket's status chip takes its color from the site its Jira status is
 * configured for, not from the status name, so renaming a status in Jira (and in Sites & skills)
 * keeps the colors: the release gate's status (STG) in the staging tone, any other site's in the
 * in-progress tone. A status no site uses is muted, or done / blocked when its name says so.
 */
describe('Ticket status colors', () => {
  const qa = defaultQaConfig();
  const renamed = {
    ...qa,
    sites: [
      { ...qa.sites[0]!, jiraStatus: 'Ready for Test' },
      { ...qa.sites[1]!, jiraStatus: 'Ready for Release' },
      { id: 'uat', name: 'UAT', url: 'https://uat.example.com', env: 'UAT', jiraStatus: 'Awaiting UAT' },
    ],
  };

  it('a status configured for a site takes that site\'s color, whatever its name', () => {
    expect([ticketTone('On Develop', qa), ticketTone('on staging', qa)]).toEqual(['prog', 'stage']);
    expect([ticketTone('Ready for Test', renamed), ticketTone('Ready for Release', renamed), ticketTone('Awaiting UAT', renamed)]).toEqual(['prog', 'stage', 'prog']);
  });

  it('a status no site uses is muted, or done / blocked by its name', () => {
    // The old names, after renaming them in the settings: no longer ready for the orchestrator.
    expect([ticketTone('On Develop', renamed), ticketTone('On Staging', renamed), ticketTone('Test', qa)]).toEqual(['muted', 'muted', 'muted']);
    expect([ticketTone('Passed QA', qa), ticketTone('Done', qa), ticketTone('Blocked', qa)]).toEqual(['ok', 'ok', 'bad']);
  });
});
