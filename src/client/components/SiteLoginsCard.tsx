import { useEffect, useState } from 'react';
import type { QaSite } from '../../shared/types';
import { loginFailureText, type SiteLoginList } from '../../shared/siteLogin';
import { api } from '../api';
import { useLang, useText } from '../i18n';
import { Icon } from './icons';

const TEXT = {
  es: {
    title: 'Inicio de sesión en los sitios',
    hint: 'Claude no escribe contraseñas. Si una ejecución de la cola termina porque la sesión de un sitio expiró, la app inicia sesión por ti en tu Chrome con el usuario guardado aquí y la cola sigue sola. Si no puede, pausa el sitio y te dice por qué.',
    setup: 'Una vez, en Chrome: Ver → Opciones para desarrolladores → Permitir JavaScript desde eventos de Apple. La primera vez macOS pregunta si QA Dashboard puede controlar Chrome: acepta.',
    stored: 'Las contraseñas se guardan cifradas con el Llavero de macOS en site-logins.json, junto a los datos; nunca vuelven a la pantalla, no van en los respaldos y solo sirven en esta Mac.',
    unavailable: 'Guardar contraseñas solo funciona en la app de escritorio: abre QA Dashboard desde Aplicaciones.',
    site: 'Sitio', username: 'Usuario', password: 'Contraseña',
    savedPh: '•••••••• guardada', newPh: 'Contraseña', againPh: 'Escríbela de nuevo',
    urlChanged: (name: string, url: string) => `La URL de ${name} cambió a ${url} desde que guardaste la contraseña. La app no la usa con la URL nueva hasta que la escribas de nuevo.`,
    save: 'Guardar', test: 'Probar', remove: 'Borrar',
    removeLabel: (name: string) => `Borrar el inicio de sesión de ${name}`,
    testing: 'Probando…',
    saved: (name: string) => `Inicio de sesión de ${name} guardado.`,
    removed: (name: string) => `Inicio de sesión de ${name} borrado.`,
    signedIn: (name: string) => `La app inició sesión en ${name}.`,
    already: (name: string) => `La sesión de ${name} ya estaba abierta: no hizo falta iniciarla.`,
  },
  en: {
    title: 'Sign-in to the sites',
    hint: 'Claude does not type passwords. If a queued run ends because a site’s session expired, the app signs in for you in your Chrome with the username saved here, and the queue goes on by itself. If it cannot, it pauses the site and tells you why.',
    setup: 'Once, in Chrome: View → Developer → Allow JavaScript from Apple Events. The first time, macOS asks whether QA Dashboard may control Chrome: allow it.',
    stored: 'Passwords are kept encrypted with the macOS Keychain in site-logins.json, next to the data; they never come back to the screen, are not in the backups and only work on this Mac.',
    unavailable: 'Saving passwords only works in the desktop app: open QA Dashboard from Applications.',
    site: 'Site', username: 'Username', password: 'Password',
    savedPh: '•••••••• saved', newPh: 'Password', againPh: 'Type it again',
    urlChanged: (name: string, url: string) => `The ${name} URL changed to ${url} since you saved the password. The app does not use it with the new URL until you type it again.`,
    save: 'Save', test: 'Try', remove: 'Delete',
    removeLabel: (name: string) => `Delete the ${name} sign-in`,
    testing: 'Trying…',
    saved: (name: string) => `${name} sign-in saved.`,
    removed: (name: string) => `${name} sign-in deleted.`,
    signedIn: (name: string) => `The app signed in to ${name}.`,
    already: (name: string) => `The ${name} session was still open: no sign-in was needed.`,
  },
};

interface SiteLoginsCardProps {
  sites: QaSite[];
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Username and password per site, so the app can sign in when a session expires. */
export function SiteLoginsCard({ sites, onNotice, onError }: SiteLoginsCardProps) {
  const t = useText(TEXT);
  const lang = useLang();
  const [list, setList] = useState<SiteLoginList | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { username: string; password: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const apply = (next: SiteLoginList): void => {
    setList(next);
    setDrafts(Object.fromEntries(next.logins.map((l) => [l.site, { username: l.username, password: '' }])));
  };
  useEffect(() => {
    api.siteLogins().then(apply, (error: unknown) => onError(errorText(error)));
  }, [onError]);

  const savedFor = (site: string) => list?.logins.find((l) => l.site === site);
  const draftFor = (site: string) => drafts[site] ?? { username: '', password: '' };
  const setDraft = (site: string, patch: Partial<{ username: string; password: string }>): void =>
    setDrafts((d) => ({ ...d, [site]: { ...draftFor(site), ...d[site], ...patch } }));

  const act = async (site: QaSite, what: 'save' | 'test' | 'remove'): Promise<void> => {
    setBusy(`${what}:${site.id}`);
    try {
      if (what === 'save') {
        const { username, password } = draftFor(site.id);
        apply(await api.saveSiteLogin(site.id, username, password));
        onNotice(t.saved(site.name));
      } else if (what === 'remove') {
        apply(await api.deleteSiteLogin(site.id));
        onNotice(t.removed(site.name));
      } else {
        const result = await api.testSiteLogin(site.id);
        if (result.ok) onNotice(result.state === 'already' ? t.already(site.name) : t.signedIn(site.name));
        else onError(loginFailureText(result, lang));
      }
    } catch (error) {
      onError(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const available = list?.available ?? false;
  return (
    <div className="card site-logins">
      <h3>{t.title}</h3>
      <p className="hint">{t.hint}</p>
      {list && !available && <p className="hint warn">{t.unavailable}</p>}
      <div className="login-rows" role="table" aria-label={t.title}>
        <div className="login-row head" role="row">
          <span role="columnheader">{t.site}</span><span role="columnheader">{t.username}</span><span role="columnheader">{t.password}</span><span />
        </div>
        {sites.map((site) => {
          const saved = savedFor(site.id);
          const draft = draftFor(site.id);
          const changed = saved?.urlChanged === true;
          const canSave =
            available && busy === null && draft.username.trim() !== '' && (draft.password !== '' || (saved !== undefined && !changed && draft.username.trim() !== saved.username));
          return (
            <div className="login-row" role="row" key={site.id}>
              <span className="login-site" role="cell" title={site.url}>{site.name || site.id}</span>
              <input
                role="cell"
                aria-label={`${t.username} ${site.name}`}
                autoComplete="off"
                disabled={!available}
                value={draft.username}
                onChange={(e) => setDraft(site.id, { username: e.target.value })}
              />
              <input
                role="cell"
                aria-label={`${t.password} ${site.name}`}
                type="password"
                autoComplete="new-password"
                disabled={!available}
                placeholder={changed ? t.againPh : saved ? t.savedPh : t.newPh}
                value={draft.password}
                onChange={(e) => setDraft(site.id, { password: e.target.value })}
              />
              <span className="login-actions" role="cell">
                <button className="btn small primary" disabled={!canSave} onClick={() => void act(site, 'save')}>{t.save}</button>
                <button className="btn small" disabled={!saved || changed || !available || busy !== null} onClick={() => void act(site, 'test')}>
                  {busy === `test:${site.id}` ? t.testing : t.test}
                </button>
                <button
                  className="icon-btn danger"
                  disabled={!saved || busy !== null}
                  title={t.remove}
                  aria-label={t.removeLabel(site.name || site.id)}
                  onClick={() => void act(site, 'remove')}
                >
                  <Icon name="trash" size={15} />
                </button>
              </span>
              {changed && <p className="hint warn login-changed" role="note">{t.urlChanged(site.name || site.id, site.url)}</p>}
            </div>
          );
        })}
      </div>
      <p className="hint">{t.setup}</p>
      <p className="hint">{t.stored}</p>
    </div>
  );
}
