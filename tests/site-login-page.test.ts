// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PROBE, fillCode } from '../src/server/siteLogins';

/**
 * Contract: the page code the app runs in the Chrome tab finds the sign-in form (Keycloak's, in one
 * page or two), fills the saved username and password exactly as saved, and submits it; it tells a
 * second-factor page and a signed-in page apart, so neither counts as a sign-in form.
 */
const run = (code: string): unknown => new Function(`return ${code}`)();

describe('Sign-in page code', () => {
  beforeAll(() => {
    // jsdom lays nothing out; every element counts as visible unless it is inside a hidden one.
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      // As in a browser, an element inside a hidden one is hidden too.
      get(this: HTMLElement) { return this.closest('[hidden]') ? null : document.body; },
    });
  });
  afterEach(() => { document.body.innerHTML = ''; });

  const submitted = (): Promise<Record<string, string>> =>
    new Promise((resolve) => {
      document.querySelector('form')!.addEventListener('submit', (e) => {
        e.preventDefault();
        resolve(Object.fromEntries(new FormData(e.target as HTMLFormElement) as unknown as Iterable<[string, string]>));
      });
    });

  it('fills and submits the Keycloak form with the username and password as saved', async () => {
    document.body.innerHTML = `<form id="kc-form-login" action="/login" method="post">
      <input id="username" name="username" type="text"><input id="password" name="password" type="password">
      <input type="hidden" name="credentialId" value=""><input id="kc-login" name="login" type="submit" value="Sign In"></form>`;
    expect(run(PROBE)).toBe('password');
    const sent = submitted();
    expect(run(fillCode('qa.tester', 'S3cret"pa$$\\word'))).toBe('sent');
    expect(await sent).toMatchObject({ username: 'qa.tester', password: 'S3cret"pa$$\\word' });
  });

  it('handles a form that asks the username first', async () => {
    document.body.innerHTML = '<form><input name="username" type="email"><button>Next</button></form>';
    expect(run(PROBE)).toBe('username');
    const sent = submitted();
    expect(run(fillCode('qa@example.com', 'x'))).toBe('sent');
    expect(await sent).toEqual({ username: 'qa@example.com' });
  });

  it('does not take a code page, a hidden form or the signed-in app for a sign-in form', () => {
    document.body.innerHTML = '<form><input id="otp" name="otp" type="text"><input type="submit"></form>';
    expect(run(PROBE)).toBe('otp');
    document.body.innerHTML = '<main><h1>Work Orders</h1><form hidden><input type="password"></form></main>';
    expect(run(PROBE)).toBe('none');
    expect(run(fillCode('qa.tester', 'x'))).toBe('no-submit');
  });
});
