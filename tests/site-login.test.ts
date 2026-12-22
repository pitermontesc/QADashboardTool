import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ChromeLogin, SecretBox } from '../src/server/siteLogins';
import { loginScript, parseLoginOutput } from '../src/server/siteLogins';
import type { SiteLoginResult } from '../src/shared/siteLogin';
import type { Automation } from '../src/shared/types';
import { startServer } from './helpers';

/**
 * Contract (v1.27.0): the QA saves a username and password per site. The password is kept
 * encrypted (never as plain text on disk) and never comes back through the API. When a queued run
 * ends BLOCKED because the site's session expired, the app signs in to that site in Chrome with the
 * saved username and password, and the queue goes on by itself; if it cannot, the site stays paused
 * saying why. It signs in on its own at most once every 15 minutes per site, so it never loops.
 *
 * Contract (v1.40.0): a saved password is bound to the address (scheme, host and port) its site had
 * when it was saved. If the site's URL is changed to another address, the app never sends that
 * password there: it does not sign in (on its own or when tried), the list says the URL changed, and
 * keeping the password while changing the username is refused until the QA types it again. A
 * password saved before v1.40.0 is bound to its site's URL when the app starts.
 */

/** Stands in for the Keychain: reversible, and the password is never in its output. */
const box: SecretBox = {
  available: () => true,
  encrypt: (text) => Buffer.from(`enc:${text.split('').reverse().join('')}`),
  decrypt: (data) => data.toString().slice(4).split('').reverse().join(''),
};
const PASSWORD = 'S3cret"pa$$\\word';

describe('Saved site sign-ins', () => {
  const logins: { url: string; username: string; password: string }[] = [];
  let answer: SiteLoginResult = { ok: true, state: 'signed-in' };
  const chromeLogin: ChromeLogin = async (url, username, password) => {
    logins.push({ url, username, password });
    return answer;
  };
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer({ secrets: box, chromeLogin });
  });
  afterAll(() => srv.close());
  afterEach(() => {
    logins.length = 0;
    answer = { ok: true, state: 'signed-in' };
  });
  const file = () => path.join(path.dirname(srv.file), 'site-logins.json');

  it('keeps the password encrypted, only readable by this user, and never sends it back', async () => {
    const saved = await srv.call('PUT', '/api/site-logins/qa', { username: 'qa.tester', password: PASSWORD });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ available: true, logins: [{ site: 'qa', username: 'qa.tester' }] });
    expect(JSON.stringify((await srv.call('GET', '/api/site-logins')).body)).not.toContain('S3cret');
    const onDisk = readFileSync(file(), 'utf8');
    expect(onDisk).toContain('qa.tester');
    expect(onDisk).not.toContain('S3cret');
    // Not just encoded: what is on disk is what the Keychain box encrypted.
    expect(onDisk).not.toContain(Buffer.from(PASSWORD).toString('base64'));
    expect(onDisk).toContain(box.encrypt(PASSWORD).toString('base64'));
    expect(statSync(file()).mode & 0o777).toBe(0o600);
    // Nor in the state the UI loads, nor in a backup.
    expect(JSON.stringify((await srv.call('GET', '/api/state')).body)).not.toContain('S3cret');
  });

  it('changes the username without asking for the password again, and deletes it', async () => {
    await srv.call('PUT', '/api/site-logins/qa', { username: 'qa.tester', password: PASSWORD });
    expect((await srv.call('PUT', '/api/site-logins/qa', { username: 'other.tester' })).body.logins).toEqual([{ site: 'qa', username: 'other.tester' }]);
    await srv.call('POST', '/api/site-logins/qa/test', {});
    expect(logins).toEqual([{ url: 'https://test.alpinedatasolutions.com', username: 'other.tester', password: PASSWORD }]);
    expect((await srv.call('DELETE', '/api/site-logins/qa')).body.logins).toEqual([]);
    expect((await srv.call('POST', '/api/site-logins/qa/test', {})).status).toBe(404);
  });

  it('refuses a sign-in with no password, no username or for a site that does not exist', async () => {
    expect((await srv.call('PUT', '/api/site-logins/stg', { username: 'qa.tester' })).status).toBe(400);
    expect((await srv.call('PUT', '/api/site-logins/stg', { username: ' ', password: 'x' })).status).toBe(400);
    expect((await srv.call('PUT', '/api/site-logins/prod', { username: 'qa.tester', password: 'x' })).status).toBe(404);
    expect((await srv.call('GET', '/api/site-logins')).body.logins).toEqual([]);
  });

  it('tries the saved sign-in on its site URL and says what happened', async () => {
    await srv.call('PUT', '/api/site-logins/stg', { username: 'stg.tester', password: PASSWORD });
    answer = { ok: false, reason: 'rejected', detail: 'Invalid username or password.' };
    expect((await srv.call('POST', '/api/site-logins/stg/test', {})).body).toEqual(answer);
    expect(logins).toEqual([{ url: 'https://staging.alpinevm.com', username: 'stg.tester', password: PASSWORD }]);
    await srv.call('DELETE', '/api/site-logins/stg');
  });

  it('without the Keychain (server started from a terminal) keeps no password', async () => {
    const plain = await startServer({ chromeLogin });
    try {
      expect((await plain.call('GET', '/api/site-logins')).body).toEqual({ available: false, logins: [] });
      expect((await plain.call('PUT', '/api/site-logins/qa', { username: 'qa.tester', password: PASSWORD })).status).toBe(409);
    } finally {
      await plain.close();
    }
  });
});

describe('A saved password is bound to the URL of its site', () => {
  const logins: string[] = [];
  const chromeLogin: ChromeLogin = async (url) => {
    logins.push(url);
    return { ok: true, state: 'signed-in' };
  };
  let srv: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => {
    srv = await startServer({ secrets: box, chromeLogin });
  });
  afterAll(() => srv.close());
  afterEach(() => {
    logins.length = 0;
  });
  /** Changes the URL of a site in the settings, as the QA does in Settings. */
  const moveSite = async (site: string, url: string) => {
    const { settings } = (await srv.call('GET', '/api/state')).body;
    const sites = settings.qa.sites.map((s: { id: string }) => (s.id === site ? { ...s, url } : s));
    expect((await srv.call('PUT', '/api/settings', { ...settings, qa: { ...settings.qa, sites } })).status).toBe(200);
  };

  it('is never sent to another address after the site URL changes, until the QA types it again', async () => {
    await srv.call('PUT', '/api/site-logins/qa', { username: 'qa.tester', password: PASSWORD });
    await moveSite('qa', 'https://elsewhere.example.com');

    expect((await srv.call('POST', '/api/site-logins/qa/test', {})).body).toEqual({ ok: false, reason: 'url-changed' });
    expect((await srv.call('GET', '/api/site-logins')).body.logins).toEqual([{ site: 'qa', username: 'qa.tester', urlChanged: true }]);
    // Changing only the username would carry the old password to the new address.
    expect((await srv.call('PUT', '/api/site-logins/qa', { username: 'other.tester' })).status).toBe(400);
    expect(logins).toEqual([]);

    // Typed again, it is bound to the new address.
    await srv.call('PUT', '/api/site-logins/qa', { username: 'qa.tester', password: PASSWORD });
    expect((await srv.call('GET', '/api/site-logins')).body.logins).toEqual([{ site: 'qa', username: 'qa.tester' }]);
    expect((await srv.call('POST', '/api/site-logins/qa/test', {})).body).toEqual({ ok: true, state: 'signed-in' });
    expect(logins).toEqual(['https://elsewhere.example.com']);

    // Nor does it go back to the first address by itself.
    await moveSite('qa', 'https://test.alpinedatasolutions.com');
    expect((await srv.call('POST', '/api/site-logins/qa/test', {})).body).toEqual({ ok: false, reason: 'url-changed' });
    expect(logins).toHaveLength(1);
    await srv.call('DELETE', '/api/site-logins/qa');
  });

  it('counts http and another port as another address, but not another path on the same one', async () => {
    await srv.call('PUT', '/api/site-logins/stg', { username: 'stg.tester', password: PASSWORD });
    await moveSite('stg', 'https://staging.alpinevm.com/app/');
    expect((await srv.call('POST', '/api/site-logins/stg/test', {})).body).toEqual({ ok: true, state: 'signed-in' });
    await moveSite('stg', 'http://staging.alpinevm.com');
    expect((await srv.call('POST', '/api/site-logins/stg/test', {})).body).toEqual({ ok: false, reason: 'url-changed' });
    await moveSite('stg', 'https://staging.alpinevm.com:8443');
    expect((await srv.call('POST', '/api/site-logins/stg/test', {})).body).toEqual({ ok: false, reason: 'url-changed' });
    expect(logins).toEqual(['https://staging.alpinevm.com/app/']);
    await moveSite('stg', 'https://staging.alpinevm.com');
    await srv.call('DELETE', '/api/site-logins/stg');
  });

  it('binds a password saved before to the site URL the app starts with', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'qa-dash-'));
    const secret = box.encrypt(PASSWORD).toString('base64');
    writeFileSync(path.join(dir, 'site-logins.json'), JSON.stringify({ version: 1, sites: { qa: { username: 'qa.tester', secret } } }));
    const old = await startServer({ secrets: box, chromeLogin }, dir);
    try {
      expect((await old.call('GET', '/api/site-logins')).body.logins).toEqual([{ site: 'qa', username: 'qa.tester' }]);
      expect((await old.call('POST', '/api/site-logins/qa/test', {})).body).toEqual({ ok: true, state: 'signed-in' });
      const { settings } = (await old.call('GET', '/api/state')).body;
      const sites = settings.qa.sites.map((s: { id: string }) => (s.id === 'qa' ? { ...s, url: 'https://elsewhere.example.com' } : s));
      await old.call('PUT', '/api/settings', { ...settings, qa: { ...settings.qa, sites } });
      expect((await old.call('POST', '/api/site-logins/qa/test', {})).body).toEqual({ ok: false, reason: 'url-changed' });
      expect(logins).toEqual(['https://test.alpinedatasolutions.com']);
    } finally {
      await old.close();
    }
  });
});

describe('An expired session with a saved sign-in', () => {
  const tickets = ['AVM-1', 'AVM-2'];
  const jira: typeof fetch = async () =>
    Response.json({
      issues: tickets.map((key) => ({ key, fields: { summary: key, status: { name: 'On Develop' }, issuetype: { name: 'Bug' }, priority: { name: 'High' }, created: new Date().toISOString() } })),
    });
  const EXPIRED = 'La sesion SSO de test.alpinedatasolutions.com expiro y la corrida no tiene credenciales.';

  const setup = async (answer: SiteLoginResult) => {
    const logins: string[] = [];
    let release: () => void = () => undefined;
    const signedIn = new Promise<void>((resolve) => (release = resolve));
    const srv = await startServer({
      fetchImpl: jira,
      secrets: box,
      launchClaude: async () => ({ pid: null, logFile: '', stop: () => undefined }),
      chromeLogin: async (url) => {
        logins.push(url);
        setTimeout(release, 0);
        return answer;
      },
    });
    await srv.call('PUT', '/api/jira/config', { site: 'https://example.atlassian.net', email: 'qa@example.com', jql: '', token: 'x' });
    await srv.call('POST', '/api/jira/refresh', {});
    await srv.call('PUT', '/api/site-logins/qa', { username: 'qa.tester', password: PASSWORD });
    const state = async () => (await srv.call('GET', '/api/state')).body;
    const inProgress = async (): Promise<string[]> => (await state()).automations.filter((a: Automation) => a.finishedAt === null).map((a: Automation) => a.target);
    const finish = async (target: string, summary: string) => {
      const a = (await state()).automations.find((x: Automation) => x.target === target && x.finishedAt === null);
      expect(a, `${target} should be running`).toBeTruthy();
      await srv.call('POST', `/api/automation/${a.id}/result`, { verdict: 'BLOCKED', summary });
    };
    /** Waits until the sign-in answered and the app acted on it. */
    const afterSignIn = async () => {
      await signedIn;
      await new Promise((r) => setTimeout(r, 20));
    };
    return { srv, logins, state, inProgress, finish, afterSignIn };
  };

  it('signs in to the site and the queue goes on by itself, with the blocked run first', async () => {
    const t = await setup({ ok: true, state: 'signed-in' });
    try {
      await t.srv.call('POST', '/api/queue', { keys: tickets });
      await t.finish('AVM-1', EXPIRED);
      await t.afterSignIn();
      expect(t.logins).toEqual(['https://test.alpinedatasolutions.com']);
      expect((await t.state()).queue.paused.qa).toBeUndefined();
      expect(await t.inProgress()).toEqual(['AVM-1']);

      // A second expiry soon after is not signed in again: the site pauses for the QA, as before.
      await t.finish('AVM-1', EXPIRED);
      expect(t.logins).toHaveLength(1);
      expect((await t.state()).queue.paused.qa).toMatch(/^La sesión de QA expiró en Chrome .*pulsa Reanudar/);
    } finally {
      await t.srv.close();
    }
  });

  it('if the sign-in fails, the site stays paused saying why', async () => {
    const t = await setup({ ok: false, reason: 'js-off' });
    try {
      await t.srv.call('POST', '/api/queue', { keys: tickets });
      await t.finish('AVM-1', EXPIRED);
      await t.afterSignIn();
      const paused = (await t.state()).queue.paused.qa;
      expect(paused).toMatch(/^La sesión de QA expiró y la app no pudo iniciar sesión: Chrome no deja que la app rellene el formulario\. .*Permitir JavaScript desde eventos de Apple\..*pulsa Reanudar/);
      expect(await t.inProgress()).toEqual([]);
      expect((await t.state()).queue.items.map((q: { target: string }) => q.target)).toEqual(['AVM-1', 'AVM-2']);
    } finally {
      await t.srv.close();
    }
  });

  it('a site whose URL changed after the password was saved pauses as before, without trying', async () => {
    const t = await setup({ ok: true, state: 'signed-in' });
    try {
      const { settings } = await t.state();
      const sites = settings.qa.sites.map((s: { id: string }) => (s.id === 'qa' ? { ...s, url: 'https://elsewhere.example.com' } : s));
      await t.srv.call('PUT', '/api/settings', { ...settings, qa: { ...settings.qa, sites } });
      await t.srv.call('POST', '/api/queue', { keys: tickets });
      await t.finish('AVM-1', EXPIRED);
      expect(t.logins).toEqual([]);
      expect((await t.state()).queue.paused.qa).toMatch(/^La sesión de QA expiró en Chrome/);
    } finally {
      await t.srv.close();
    }
  });

  it('a site with no saved sign-in pauses as before, without trying', async () => {
    const t = await setup({ ok: true, state: 'signed-in' });
    try {
      await t.srv.call('DELETE', '/api/site-logins/qa');
      await t.srv.call('POST', '/api/queue', { keys: tickets });
      await t.finish('AVM-1', EXPIRED);
      expect(t.logins).toEqual([]);
      expect((await t.state()).queue.paused.qa).toMatch(/^La sesión de QA expiró en Chrome/);
    } finally {
      await t.srv.close();
    }
  });
});

describe('The Chrome sign-in script', () => {
  it('carries the password only inside the script, as a literal that cannot break out of it', () => {
    const script = loginScript('https://test.alpinedatasolutions.com/app', 'qa.tester', PASSWORD);
    // The script is valid JavaScript (osascript runs it as JXA), whatever quotes the password has.
    expect(() => new Function(script)).not.toThrow();
    expect(script).toContain('"test.alpinedatasolutions.com"');
  });

  it('reads the script result, and the errors macOS and Chrome give', () => {
    expect(parseLoginOutput(0, '{"ok":true,"state":"signed-in"}\n', '')).toEqual({ ok: true, state: 'signed-in' });
    expect(parseLoginOutput(1, '', 'execution error: Not authorized to send Apple events to Google Chrome. (-1743)')).toEqual({ ok: false, reason: 'not-allowed' });
    expect(parseLoginOutput(1, '', 'boom')).toEqual({ ok: false, reason: 'error', detail: 'boom' });
  });
});
