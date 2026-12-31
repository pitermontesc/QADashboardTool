import { useState, type FormEvent } from 'react';
import type { QaPerson } from '../../shared/types';
import { api } from '../api';
import { useText } from '../i18n';

const TEXT = {
  es: {
    change: 'Cambiar', cancel: 'Cancelar', search: 'Buscar en Jira por nombre', searchBtn: 'Buscar', searching: 'Buscando…',
    noResults: 'Nadie en Jira con ese nombre', pick: (name: string) => `Elegir a ${name}`, nobody: 'Sin elegir',
  },
  en: {
    change: 'Change', cancel: 'Cancel', search: 'Search Jira by name', searchBtn: 'Search', searching: 'Searching…',
    noResults: 'Nobody in Jira with that name', pick: (name: string) => `Choose ${name}`, nobody: 'Not chosen',
  },
};

interface PersonPickerProps {
  /** What the person is for ("Return the ticket to"): the label of the field. */
  label: string;
  person: QaPerson | null;
  onChange: (person: QaPerson) => void;
  /** Without Jira there is nobody to search: the person is only shown. */
  canSearch: boolean;
  onError: (error: unknown) => void;
  /** Shown under the name (where it came from). */
  hint?: string;
}

/** A person from Jira, shown with **Change**, which searches Jira's people as My QA profile does. */
export function PersonPicker({ label, person, onChange, canSearch, onError, hint }: PersonPickerProps) {
  const t = useText(TEXT);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<QaPerson[] | null>(null);
  const [busy, setBusy] = useState(false);
  const search = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    event.stopPropagation();
    if (query.trim().length < 2) return;
    setBusy(true);
    try {
      setResults(await api.searchJiraUsers(query.trim()));
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  };
  const close = (): void => {
    setOpen(false);
    setResults(null);
    setQuery('');
  };
  return (
    <div className="person-picker" role="group" aria-label={label}>
      <div className="person-picker-row">
        <span className="person-picker-label">{label}</span>
        {/* The accountId is for Jira, not for reading: it stays in the tooltip. */}
        <b title={person?.accountId}>{person ? person.name : t.nobody}</b>
        {canSearch && (
          <button type="button" className="btn small" onClick={() => (open ? close() : setOpen(true))} aria-expanded={open}>
            {open ? t.cancel : t.change}
          </button>
        )}
      </div>
      {hint && <p className="hint">{hint}</p>}
      {open && (
        // A div, not a form: the picker also lives inside other forms.
        <div className="inline-add" role="search">
          <input
            placeholder={t.search}
            aria-label={`${label}: ${t.search}`}
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void search(e);
            }}
          />
          <button type="button" className="btn small" disabled={query.trim().length < 2 || busy} onClick={(e) => void search(e)}>
            {busy ? t.searching : t.searchBtn}
          </button>
        </div>
      )}
      {open && results && (
        <ul className="profile-results">
          {results.length === 0 && <li className="hint">{t.noResults}</li>}
          {results.map((p) => (
            <li key={p.accountId}>
              <button
                type="button"
                className="link-btn"
                aria-label={t.pick(p.name)}
                onClick={() => {
                  onChange(p);
                  close();
                }}
              >
                <b>{p.name}</b> <span className="hint">{p.accountId}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
