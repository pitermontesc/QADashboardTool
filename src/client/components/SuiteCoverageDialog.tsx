import { REGRESSION_SECTIONS, SUITE_COVERAGE, type SuiteKind } from '../../shared/suiteCoverage';
import { useLang, useText } from '../i18n';
import { Icon, useModalDialog } from './ui';

const TEXT = {
  es: {
    close: 'Cerrar',
    sections: 'Las 18 secciones',
    scenarios: 'Los escenarios',
    count: (read: number, write: number) =>
      `${read + write} escenarios críticos: ${read} solo leen y Comprobar todos los corre uno tras otro; ${write} escriben datos (crear o cerrar una orden de trabajo, recibir una orden de compra, mass upload) y se comprueban uno por uno, en Escenarios, después de que confirmas.`,
  },
  en: {
    close: 'Close',
    sections: 'The 18 sections',
    scenarios: 'The scenarios',
    count: (read: number, write: number) =>
      `${read + write} critical scenarios: ${read} only read, and Check all runs them one after another; ${write} write data (create or close a work order, receive a purchase order, mass upload) and are checked one at a time, in Scenarios, after you confirm.`,
  },
};

interface Props {
  kind: SuiteKind;
  /** Performance: how many scenarios only read and how many write. */
  scenarios?: { read: number; write: number };
  onClose: () => void;
}

/** "What it covers" of the Regression, Functional and Performance cards (v1.50.0); the smoke has its own. */
export function SuiteCoverageDialog({ kind, scenarios, onClose }: Props) {
  const t = useText(TEXT);
  const lang = useLang();
  const dialog = useModalDialog();
  const coverage = SUITE_COVERAGE[kind];
  const [first, ...rest] = coverage.sections;
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="suite-coverage-title" className="report-dialog smoke-coverage">
      <div className="report">
        <div className="dialog-head">
          <div>
            <h2 id="suite-coverage-title">{coverage.title[lang]}</h2>
            <p className="hint">{kind === 'performance' && scenarios ? `${scenarios.read + scenarios.write} ` : ''}{coverage.about[lang]}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {first && <Section section={first} lang={lang} />}
        {kind === 'regression' && (
          <>
            <h3>{t.sections}</h3>
            <p className="suite-chips">{REGRESSION_SECTIONS.map((s) => <span key={s}>{s}</span>)}</p>
          </>
        )}
        {kind === 'performance' && scenarios && (
          <>
            <h3>{t.scenarios}</h3>
            <p>{t.count(scenarios.read, scenarios.write)}</p>
          </>
        )}
        {rest.map((section) => <Section key={section.title.en} section={section} lang={lang} />)}
      </div>
    </dialog>
  );
}

function Section({ section, lang }: { section: (typeof SUITE_COVERAGE)[SuiteKind]['sections'][number]; lang: 'es' | 'en' }) {
  return (
    <section>
      <h3>{section.title[lang]}</h3>
      {section.items && (
        <ul className="smoke-out">
          {section.items.map((item) => <li key={item.en}>{item[lang]}</li>)}
        </ul>
      )}
      {section.rows && (
        <div className="table-wrap">
          <table className="smoke-envs">
            {section.head && (
              <thead>
                <tr><th>{section.head[0][lang]}</th><th>{section.head[1][lang]}</th></tr>
              </thead>
            )}
            <tbody>
              {section.rows.map(([label, text]) => (
                <tr key={label.en}><th>{label[lang]}</th><td>{text[lang]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {section.hint && <p className="hint">{section.hint[lang]}</p>}
    </section>
  );
}
