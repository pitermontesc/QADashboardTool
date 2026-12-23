import { useState, type FormEvent } from 'react';
import type { SlackState } from '../../shared/types';
import { api } from '../api';
import { useText } from '../i18n';
import { Icon } from './icons';

const TEXT = {
  es: {
    title: 'Avisos de bugs en Slack',
    hint: 'Cada bug de PASSED W/F que creas desde un reporte se avisa con una línea en Slack: [AVM-XXXX] [título] [asignado] - bug found on [ticket]. Usa un Incoming Webhook que apunte a tu propio DM o a un canal privado tuyo.',
    how: 'Cómo crearlo: en api.slack.com/apps, Create New App → From scratch, elige el workspace; en Incoming Webhooks actívalo, Add New Webhook to Workspace y elige tu DM o un canal privado; copia la URL (https://hooks.slack.com/services/…).',
    label: 'URL del webhook', saved: (hint: string) => `•••••••• guardado (${hint}) — escribe para cambiarlo`, placeholder: 'https://hooks.slack.com/services/…',
    save: 'Guardar', saving: 'Guardando…', test: 'Enviar prueba', testing: 'Enviando…', remove: 'Quitar', confirmRemove: '¿Quitar el webhook?',
    savedOk: 'Webhook de Slack guardado', removed: 'Webhook de Slack quitado', tested: 'Prueba enviada: revisa tu Slack',
    invalid: 'Tiene que ser https://hooks.slack.com/services/…',
    secret: 'Se guarda solo en esta Mac, como el token de Jira: no vuelve a la app, ni va en las exportaciones ni en la carpeta del equipo.',
  },
  en: {
    title: 'Bug notices in Slack',
    hint: 'Each PASSED W/F bug you create from a report is announced with one line in Slack: [AVM-XXXX] [title] [assignee] - bug found on [ticket]. Use an Incoming Webhook that points to your own DM or a private channel of yours.',
    how: 'How to create it: at api.slack.com/apps, Create New App → From scratch, pick the workspace; under Incoming Webhooks turn it on, Add New Webhook to Workspace and pick your DM or a private channel; copy the URL (https://hooks.slack.com/services/…).',
    label: 'Webhook URL', saved: (hint: string) => `•••••••• saved (${hint}) — type to change it`, placeholder: 'https://hooks.slack.com/services/…',
    save: 'Save', saving: 'Saving…', test: 'Send test', testing: 'Sending…', remove: 'Remove', confirmRemove: 'Remove the webhook?',
    savedOk: 'Slack webhook saved', removed: 'Slack webhook removed', tested: 'Test sent: check your Slack',
    invalid: 'It must be https://hooks.slack.com/services/…',
    secret: 'Stored only on this Mac, like the Jira token: it never comes back to the app, and is not in exports or the team folder.',
  },
};

/** Same rule as the server. */
const WEBHOOK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/;

interface SlackCardProps {
  slack: SlackState | undefined;
  onChange: (slack: SlackState) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

/** Settings card: the Slack Incoming Webhook for the one-line bug notices. Its URL goes in, never out. */
export function SlackCard({ slack, onChange, onNotice, onError }: SlackCardProps) {
  const t = useText(TEXT);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'remove'>('');
  const [armed, setArmed] = useState(false);
  const value = url.trim();
  const valid = WEBHOOK.test(value);
  const run = async (what: 'save' | 'test' | 'remove', action: () => Promise<void>): Promise<void> => {
    setBusy(what);
    try {
      await action();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy('');
    }
  };
  const save = (event: FormEvent): void => {
    event.preventDefault();
    if (!valid) return;
    void run('save', async () => {
      onChange(await api.saveSlackWebhook(value));
      setUrl('');
      onNotice(t.savedOk);
    });
  };
  const remove = (): void => {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    void run('remove', async () => {
      onChange(await api.saveSlackWebhook(''));
      onNotice(t.removed);
    });
  };
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <h3>{t.title}</h3>
      <p className="hint">{t.hint}</p>
      <p className="hint">{t.how}</p>
      <form onSubmit={save}>
        <label className="f">
          {t.label}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={url}
            placeholder={slack?.configured ? t.saved(slack.hint) : t.placeholder}
            onChange={(e) => setUrl(e.target.value)}
            aria-invalid={value !== '' && !valid}
          />
        </label>
        {value !== '' && !valid && <p className="hint text-bad">{t.invalid}</p>}
        <div className="actions" style={{ marginTop: 10 }}>
          {slack?.configured && (
            <>
              <button type="button" className="btn small" disabled={busy !== ''} onClick={() => void run('test', async () => {
                await api.testSlack();
                onNotice(t.tested);
              })}>
                <Icon name="play" size={13} /> {busy === 'test' ? t.testing : t.test}
              </button>
              <button type="button" className="btn small" disabled={busy !== ''} onClick={remove}>{armed ? t.confirmRemove : t.remove}</button>
            </>
          )}
          <div className="spacer" />
          <button type="submit" className="btn primary" disabled={!valid || busy !== ''}>{busy === 'save' ? t.saving : t.save}</button>
        </div>
      </form>
      <p className="hint">{t.secret}</p>
    </div>
  );
}
