import type { QaSite } from '../../shared/types';
import { NO_GO_PRIORITIES, SMOKE_AREAS, SMOKE_ENVIRONMENTS, SMOKE_NOT_COVERED, SMOKE_PRIORITY_LABEL, type SmokePriority } from '../../shared/smokeCoverage';
import { useLang, useText } from '../i18n';
import { Icon, useModalDialog } from './ui';

const TEXT = {
  es: {
    title: 'Qué cubre el smoke',
    hint: (n: number) => `${n} áreas · solo camino feliz · no crea datos · unos 15 min`,
    close: 'Cerrar',
    areas: 'Áreas',
    noGo: 'Si falla: NO-GO',
    caveat: 'Si falla: GO W/C',
    fast: 'Fast',
    fastHint: 'Las marcadas con Fast forman el modo rápido (5 min) cuando corres el skill a mano; desde la app siempre corre completo.',
    notCovered: 'Lo que no cubre',
    notCoveredHint: 'Eso queda para la validación de tickets, la regresión o los chequeos de rendimiento.',
    envs: 'QA y STG',
    envsHint: 'El mismo checklist en los dos sitios; cada uno tiene su propio veredicto.',
    site: 'Sitio',
    verdicts: 'Veredictos: GO (todo pasa) · GO W/C (nada falla en las áreas 1-11, pero hay avisos, áreas saltadas o fallos en las 12-22) · NO-GO (falla un área de las 1-11) · BLOCKED (no se pudo probar, por ejemplo sesión vencida).',
  },
  en: {
    title: 'What the smoke covers',
    hint: (n: number) => `${n} areas · happy path only · creates no data · about 15 min`,
    close: 'Close',
    areas: 'Areas',
    noGo: 'If it fails: NO-GO',
    caveat: 'If it fails: GO W/C',
    fast: 'Fast',
    fastHint: 'The ones marked Fast make up the quick mode (5 min) when you run the skill by hand; from the app it always runs in full.',
    notCovered: 'What it does not cover',
    notCoveredHint: 'That belongs to ticket validation, the regression or the performance checks.',
    envs: 'QA and STG',
    envsHint: 'The same checklist on both sites; each gets its own verdict.',
    site: 'Site',
    verdicts: 'Verdicts: GO (everything passes) · GO W/C (nothing fails in areas 1-11, but there are warnings, skipped areas or failures in 12-22) · NO-GO (an area in 1-11 fails) · BLOCKED (it could not be tested, for example an expired session).',
  },
};

const PRIORITIES: readonly SmokePriority[] = ['core', 'critical', 'high', 'medium'];

/** The site for an environment column: by id, else by name. */
const siteFor = (sites: readonly QaSite[], id: 'qa' | 'stg'): QaSite | undefined =>
  sites.find((s) => s.id.toLowerCase() === id) ?? sites.find((s) => s.name.toLowerCase() === id);

/** The Smoke card's "What it covers": the 22 areas by priority, what is left out and QA vs STG. */
export function SmokeCoverageDialog({ sites, onClose }: { sites: readonly QaSite[]; onClose: () => void }) {
  const t = useText(TEXT);
  const lang = useLang();
  const dialog = useModalDialog();
  const qa = siteFor(sites, 'qa');
  const stg = siteFor(sites, 'stg');
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="smoke-coverage-title" className="report-dialog smoke-coverage">
      <div className="report">
        <div className="dialog-head">
          <div>
            <h2 id="smoke-coverage-title">{t.title}</h2>
            <p className="hint">{t.hint(SMOKE_AREAS.length)}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <h3>{t.areas}</h3>
        {PRIORITIES.map((priority) => (
          <section key={priority} className="smoke-group">
            <h4>
              {SMOKE_PRIORITY_LABEL[priority][lang]}
              <span className={`smoke-rule ${NO_GO_PRIORITIES.includes(priority) ? 'tone-bad' : 'tone-warn'}`}>
                {NO_GO_PRIORITIES.includes(priority) ? t.noGo : t.caveat}
              </span>
            </h4>
            <ul className="smoke-areas">
              {SMOKE_AREAS.filter((a) => a.priority === priority).map((area) => (
                <li key={area.n}>
                  <b>{area.n}. {area.name}</b>
                  {area.fast && <span className="smoke-fast">{t.fast}</span>}
                  <span className="hint">{area.checks.map((c) => c[lang]).join(' · ')}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="hint">{t.fastHint}</p>
        <p className="hint">{t.verdicts}</p>

        <h3>{t.notCovered}</h3>
        <ul className="smoke-out">
          {SMOKE_NOT_COVERED.map((item) => <li key={item.en}>{item[lang]}</li>)}
        </ul>
        <p className="hint">{t.notCoveredHint}</p>

        <h3>{t.envs}</h3>
        <p className="hint">{t.envsHint}</p>
        <div className="table-wrap">
          <table className="smoke-envs">
            <thead>
              <tr><th /><th>QA</th><th>STG</th></tr>
            </thead>
            <tbody>
              <tr><th>{t.site}</th><td>{qa?.url ?? '—'}</td><td>{stg?.url ?? '—'}</td></tr>
              {SMOKE_ENVIRONMENTS.map((row) => (
                <tr key={row.label.en}><th>{row.label[lang]}</th><td>{row.qa[lang]}</td><td>{row.stg[lang]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </dialog>
  );
}
