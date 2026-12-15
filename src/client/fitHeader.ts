/**
 * What the header gives up, in order, when its content does not fit (styles.css, `header[data-fit~=…]`):
 * 1 the labels of the assistant and the shortcut · 2 the words before the run ("Running · Orchestrator") ·
 * 3 the tab icons · 4 the logo · 5 the labels of "New run" and the new version · 6 padding ·
 * 7 the title · 8 how many are queued · 9 the minutes and more padding ·
 * 10 the language switch, which is also in Types & settings.
 */
export const FIT_STEPS = 10;

const fits = (el: Element): boolean => el.scrollWidth <= el.clientWidth;

/** Gives up as little as the header's content needs at its current width. */
export function fitHeader(header: HTMLElement): void {
  const given: number[] = [];
  header.dataset.fit = '';
  while (given.length < FIT_STEPS) {
    const run = header.querySelector('.running-indicator');
    if (fits(header) && (!run || fits(run))) return;
    given.push(given.length + 1);
    header.dataset.fit = given.join(' ');
  }
}

/**
 * Ref for the header: fits it before each paint in which its width or its content changes (a run starts,
 * the language changes…). Widths alone cannot tell: the same window may hold "1 queued" or a whole run.
 */
export function headerRef(header: HTMLElement | null): (() => void) | undefined {
  if (!header) return undefined;
  const fit = (): void => fitHeader(header);
  fit();
  const content = new MutationObserver(fit);
  content.observe(header, { childList: true, characterData: true, subtree: true });
  const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
  size?.observe(header);
  return () => {
    content.disconnect();
    size?.disconnect();
  };
}
