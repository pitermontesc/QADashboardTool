import type { Lang } from './types.js';

/** Why the app could not sign in to a site in Chrome. */
export const LOGIN_FAILURES = ['unavailable', 'url-changed', 'chrome-closed', 'js-off', 'not-allowed', 'rejected', 'mfa', 'no-form', 'timeout', 'error'] as const;
export type LoginFailure = (typeof LOGIN_FAILURES)[number];

/** What a sign-in attempt did: signed in, found the session still open, or failed and why. */
export type SiteLoginResult =
  | { ok: true; state: 'signed-in' | 'already' }
  | { ok: false; reason: LoginFailure; detail?: string };

/** A site's saved sign-in, as the UI sees it: the password never leaves the server. */
export interface SiteLoginView {
  site: string;
  username: string;
  /** The site URL points to another address than when the password was saved: it is not used until typed again. */
  urlChanged?: true;
}

export interface SiteLoginList {
  /** False outside the desktop app: only it can encrypt with the macOS Keychain. */
  available: boolean;
  logins: SiteLoginView[];
}

const FAILURE_TEXT: Record<Lang, Record<LoginFailure, string>> = {
  es: {
    unavailable: 'Guardar contraseñas solo funciona en la app de escritorio (las cifra con el Llavero de macOS).',
    'url-changed': 'La URL del sitio cambió desde que se guardó la contraseña: escríbela de nuevo para usarla con la URL nueva.',
    'chrome-closed': 'Chrome no está abierto. Ábrelo y vuelve a intentarlo.',
    'js-off': 'Chrome no deja que la app rellene el formulario. Actívalo en Chrome: Ver → Opciones para desarrolladores → Permitir JavaScript desde eventos de Apple.',
    'not-allowed': 'macOS no deja que QA Dashboard controle Chrome. Actívalo en Ajustes del Sistema → Privacidad y seguridad → Automatización → QA Dashboard → Google Chrome.',
    rejected: 'El sitio no aceptó el usuario o la contraseña.',
    mfa: 'El sitio pide un segundo factor (código o aprobación): inicia sesión a mano.',
    'no-form': 'No se encontró el formulario de inicio de sesión en la página.',
    timeout: 'La página tardó demasiado en cargar.',
    error: 'No se pudo iniciar sesión.',
  },
  en: {
    unavailable: 'Saving passwords only works in the desktop app (it encrypts them with the macOS Keychain).',
    'url-changed': 'The site URL changed since the password was saved: type it again to use it with the new URL.',
    'chrome-closed': 'Chrome is not open. Open it and try again.',
    'js-off': 'Chrome does not let the app fill in the form. Turn it on in Chrome: View → Developer → Allow JavaScript from Apple Events.',
    'not-allowed': 'macOS does not let QA Dashboard control Chrome. Turn it on in System Settings → Privacy & Security → Automation → QA Dashboard → Google Chrome.',
    rejected: 'The site did not accept the username or password.',
    mfa: 'The site asks for a second factor (code or approval): sign in by hand.',
    'no-form': 'The sign-in form was not found on the page.',
    timeout: 'The page took too long to load.',
    error: 'Could not sign in.',
  },
};

/** A sign-in failure in the user's language, with what the page said when there is something. */
export function loginFailureText(result: Extract<SiteLoginResult, { ok: false }>, lang: Lang): string {
  const text = FAILURE_TEXT[lang][result.reason];
  return result.detail ? `${text} (${result.detail})` : text;
}
