import { useSyncExternalStore } from 'react';
import { PERF_SITES, type PerfSite } from '../shared/types';

/** Where the next 1-user checks run: Test or Stage. Kept on this Mac, the same for every screen. */
const SITE_KEY = 'qa-dashboard-perf-site';

const read = (): PerfSite => {
  try {
    const value = localStorage.getItem(SITE_KEY);
    return PERF_SITES.find((s) => s === value) ?? 'test';
  } catch {
    // No local storage: Test.
    return 'test';
  }
};

let site: PerfSite = read();
const listeners = new Set<() => void>();

export const perfSite = (): PerfSite => site;

export function setPerfSite(next: PerfSite): void {
  site = next;
  try {
    localStorage.setItem(SITE_KEY, next);
  } catch {
    // It still applies until the app closes.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePerfSite = (): PerfSite => useSyncExternalStore(subscribe, perfSite);
