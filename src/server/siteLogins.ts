import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { SiteLoginResult, SiteLoginView } from '../shared/siteLogin.js';

/**
 * Encrypts the saved passwords. The desktop app gives one backed by the macOS Keychain
 * (Electron's safeStorage); without it (the server started from a terminal) no password is kept.
 */
export interface SecretBox {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

/** Signs in to a site in the QA's Chrome; injectable so the tests never touch Chrome. */
export type ChromeLogin = (url: string, username: string, password: string) => Promise<SiteLoginResult>;

const fileSchema = z.object({
  version: z.literal(1),
  sites: z.record(z.string(), z.object({ username: z.string(), secret: z.string() })),
});
type LoginFile = z.infer<typeof fileSchema>;

/**
 * The sign-ins of the sites under test, in `site-logins.json` next to the data file. The usernames
 * are plain; each password is encrypted with the SecretBox, so the file is useless on another Mac
 * or user account. It is not part of the backups or the exports.
 */
export class SiteLoginStore {
  constructor(
    readonly file: string,
    private readonly box: SecretBox | undefined,
  ) {}

  get available(): boolean {
    return this.box?.available() ?? false;
  }

  private read(): LoginFile {
    if (!existsSync(this.file)) return { version: 1, sites: {} };
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(this.file, 'utf8')));
    return parsed.success ? parsed.data : { version: 1, sites: {} };
  }

  private write(data: LoginFile): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
    chmodSync(this.file, 0o600);
  }

  list(): SiteLoginView[] {
    return Object.entries(this.read().sites).map(([site, { username }]) => ({ site, username }));
  }

  has(site: string): boolean {
    return this.available && site in this.read().sites;
  }

  /** The site's username and password, or none if it has none or it cannot be decrypted here. */
  get(site: string): { username: string; password: string } | undefined {
    const saved = this.read().sites[site];
    if (!saved || !this.box?.available()) return undefined;
    try {
      return { username: saved.username, password: this.box.decrypt(Buffer.from(saved.secret, 'base64')) };
    } catch {
      return undefined;
    }
  }

  /** Saves a site's sign-in; without a password, keeps the one already saved (to change only the username). */
  save(site: string, username: string, password?: string): void {
    if (!this.box?.available()) throw new Error('unavailable');
    const data = this.read();
    const kept = data.sites[site]?.secret;
    if (!password && !kept) throw new Error('missing password');
    const secret = password ? this.box.encrypt(password).toString('base64') : kept!;
    data.sites[site] = { username, secret };
    this.write(data);
  }

  remove(site: string): boolean {
    const data = this.read();
    if (!(site in data.sites)) return false;
    delete data.sites[site];
    this.write(data);
    return true;
  }
}

/*
 * Sign-in in Chrome, done by the app and not by Claude (Claude does not type passwords). A JXA
 * script opens the site in a new tab of the front window, which reaches the sign-in page when the
 * session expired; it fills the form (Keycloak's, or any with a username and a password field, in
 * one page or two), submits it and checks that the tab is back on the site with no sign-in form.
 * The script goes to osascript through stdin, so the password never shows in the process list.
 */

/** Page code that says what the tab shows: a password field, only a username field, a code field, or none. */
export const PROBE = `(() => {
  const vis = (e) => !!e && e.offsetParent !== null;
  const any = (sel) => [...document.querySelectorAll(sel)].some(vis);
  if (any('input[type=password]')) return 'password';
  if (any('input[name=otp],input[autocomplete=one-time-code],#otp,#totp')) return 'otp';
  if (any('#username,input[name=username],input[type=email],input[autocomplete=username]')) return 'username';
  return 'none';
})()`;

/** Page code that fills the form and submits it; returns what the page says when it shows an error. */
export const fillCode = (username: string, password: string): string => `(() => {
  const vis = (e) => !!e && e.offsetParent !== null;
  const first = (sel) => [...document.querySelectorAll(sel)].find(vis);
  const set = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const pass = first('input[type=password]');
  const user = first('#username,input[name=username],input[type=email],input[autocomplete=username],input[type=text]');
  if (user) set(user, ${JSON.stringify(username)});
  if (pass) set(pass, ${JSON.stringify(password)});
  const form = (pass || user) && (pass || user).form;
  const button = first('#kc-login') || (form && [...form.querySelectorAll('[type=submit],button:not([type])')].find(vis));
  if (button) button.click();
  else if (form) form.requestSubmit ? form.requestSubmit() : form.submit();
  else return 'no-submit';
  return 'sent';
})()`;

const ERROR_TEXT = `(() => {
  const e = document.querySelector('#input-error,.kc-feedback-text,.alert-error,[role=alert]');
  return e ? e.innerText.trim().slice(0, 200) : '';
})()`;

export function loginScript(url: string, username: string, password: string): string {
  const host = new URL(url).hostname;
  return `
function run() {
  const URL_ = ${JSON.stringify(url)};
  const HOST = ${JSON.stringify(host)};
  const PROBE = ${JSON.stringify(PROBE)};
  const FILL = ${JSON.stringify(fillCode(username, password))};
  const ERROR_TEXT = ${JSON.stringify(ERROR_TEXT)};
  const out = (o) => JSON.stringify(o);
  const chrome = Application('Google Chrome');
  if (!chrome.running()) return out({ ok: false, reason: 'chrome-closed' });
  if (chrome.windows.length === 0) chrome.Window().make();
  const win = chrome.windows[0];
  win.tabs.push(chrome.Tab({ url: URL_ }));
  const id = win.activeTab().id();
  const tab = () => win.tabs.byId(id);
  const settle = () => {
    for (let i = 0; i < 60; i++) { if (!tab().loading()) return true; delay(0.5); }
    return false;
  };
  const js = (code) => tab().execute({ javascript: code });
  const onSite = () => { const h = String(tab().url()).replace(/^[a-z]+:\\/\\//i, '').split(/[/:?#]/)[0]; return h === HOST || h.endsWith('.' + HOST); };
  const close = (o) => { try { tab().close(); } catch (e) {} return out(o); };
  try {
    if (!settle()) return close({ ok: false, reason: 'timeout' });
    delay(1.5);
    let state = js(PROBE);
    if (state === 'none') return close(onSite() ? { ok: true, state: 'already' } : { ok: false, reason: 'no-form', detail: String(tab().url()).slice(0, 200) });
    for (let round = 0; round < 2; round++) {
      if (state === 'otp') return close({ ok: false, reason: 'mfa' });
      const sentPassword = state === 'password';
      if (js(FILL) !== 'sent') return close({ ok: false, reason: 'no-form' });
      delay(1);
      if (!settle()) return close({ ok: false, reason: 'timeout' });
      delay(2);
      state = js(PROBE);
      if (state === 'none') return close(onSite() ? { ok: true, state: 'signed-in' } : { ok: false, reason: 'mfa', detail: String(tab().url()).slice(0, 200) });
      if (sentPassword && state !== 'otp') return close({ ok: false, reason: 'rejected', detail: js(ERROR_TEXT) || undefined });
    }
    return close({ ok: false, reason: 'rejected', detail: js(ERROR_TEXT) || undefined });
  } catch (e) {
    const m = String(e);
    if (/JavaScript.*(Apple|AppleScript)|turned off|desactivad/i.test(m)) return close({ ok: false, reason: 'js-off' });
    if (/-1743|not (allowed|authori[sz]ed)|no (está )?autorizad/i.test(m)) return close({ ok: false, reason: 'not-allowed' });
    return close({ ok: false, reason: 'error', detail: m.slice(0, 200) });
  }
}`;
}

/** Turns osascript's output (or its error) into a result. */
export function parseLoginOutput(code: number | null, stdout: string, stderr: string): SiteLoginResult {
  const line = stdout.trim().split('\n').at(-1) ?? '';
  try {
    const parsed = JSON.parse(line) as SiteLoginResult;
    if (typeof parsed === 'object' && parsed !== null && typeof parsed.ok === 'boolean') return parsed;
  } catch {
    // Not JSON: the script did not run to the end.
  }
  if (/-1743|not allowed to send Apple events|Not authorized/i.test(stderr)) return { ok: false, reason: 'not-allowed' };
  if (/JavaScript.*Apple/i.test(stderr)) return { ok: false, reason: 'js-off' };
  return { ok: false, reason: 'error', detail: (stderr.trim() || `osascript exit ${code}`).slice(0, 200) };
}

/** The real sign-in: runs the script with osascript (macOS only), at most 2 minutes. */
export const chromeLogin: ChromeLogin = (url, username, password) =>
  new Promise((resolve) => {
    if (process.platform !== 'darwin') return resolve({ ok: false, reason: 'unavailable' });
    const child = spawn('osascript', ['-l', 'JavaScript', '-'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), 120_000);
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', (err) => { clearTimeout(timer); resolve({ ok: false, reason: 'error', detail: err.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === null && !stdout ? { ok: false, reason: 'timeout' } : parseLoginOutput(code, stdout, stderr));
    });
    child.stdin.end(loginScript(url, username, password));
  });
